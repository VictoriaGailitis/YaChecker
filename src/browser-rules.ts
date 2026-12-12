import type {Observation} from './model.ts';
import type {BrowserFacts} from './facts.ts';
import {defineRule,type Finding,type Rule} from './engine.ts';

const sdkPath=(url='')=>/^\/sdk\.js(?:[?#]|$)/.test(url);
const pathOf=(url:string)=>{try{return decodeURIComponent(url.split(/[?#]/)[0])}catch{return url}};
export const success=(e:Observation)=>e.type==='http' && e.status!>=200 && e.status!<300;

function resource(e:Observation, paths:string[]):Finding{
  const url=e.url!, path=pathOf(url).replace(/^\//,'');
  const candidates=paths.filter(p=>p!==path&&p.toLowerCase()===path.toLowerCase());
  const match=e.status===404 && candidates.length===1 ? candidates[0]:undefined;
  const label=e.status?'HTTP '+e.status:e.reason||'Сбой соединения';
  return {
    fingerprint:'resource|'+(e.target||url),target:e.target||url,atMs:e.atMs,
    title:label+' · '+(path.split('/').pop()||url),
    location:e.location||url,evidence:'GET '+url+' → '+label+(e.target?'\nЭлемент '+e.target:''),
    description:'Браузер не смог загрузить ресурс. Влияние на игру нужно проверить отдельно.',
    cause:match?'В ZIP есть '+match+'. Вероятно, различается регистр букв.':undefined,
    fix:match?'Сверьте файлы. Если нужен этот ресурс, замените '+path+' на '+match+' в ссылке.':
      e.status===404?'Проверьте путь относительно страницы и наличие '+path+' в собранном ZIP. Исправьте ссылку или добавьте файл.':
      e.status?'Сверьте статус с журналом сервера и проверьте доступ к этому ресурсу.':
        'Проверьте доступность адреса и причину отказа в журнале сетевых запросов.',
    verify:'Повторите загрузку. Запрос того же элемента должен получить успешный ответ HTTP 2xx.'
  };
}

function exception(e:Observation,early:boolean):Finding {
  const rejection=e.type==='rejection', message=e.message||'Без текста';
  const frame=e.stack?.match(/(?:at\s+(?:async )?([^\n(]+?)\s+\()?((?:\/|[a-zA-Z0-9_.-]+\.js)[^()\s]*?):(\d+):(\d+)/);
  const fn=frame?.[1]?.trim(), file=frame?.[2]||'';
  const location=frame?(file==='/'?'index.html':file)+':'+frame[3]+':'+frame[4]:'Страница игры';
  const checkId=early?'sdk.init_order':rejection?'js.unhandled_rejection':'js.uncaught';
  const signature=[checkId,file,fn||'',message].join('|');
  const scope=fn?' в '+fn:'';
  return {
    related:early?['js']:[],
    fingerprint:signature,location,stack:e.stack,atMs:e.atMs,
    title:early?'Обращение к SDK до загрузки':(rejection?'Отклонённый Promise':'Исключение')+scope,
    description:early?'Код обратился к YaGames до появления SDK. Последующая инициализация не отменяет ошибку.':
      rejection?'Асинхронная операция завершилась ошибкой без обработчика.':'Браузер зарегистрировал необработанную ошибку JavaScript.',
    evidence:(e.stack?.includes(message)?e.stack:message+(e.stack?'\n'+e.stack:''))+(early?'\nПозже зафиксирована загрузка SDK.':''),
    fix:early?'Перенесите YaGames.init() после загрузки /sdk.js. Дождитесь завершения init перед вызовом API.':
      rejection?'Проверьте место отказа'+scope+'. Добавьте обработку через try/catch с await или .catch() и предусмотрите восстановление.':
      /is not defined/.test(message)?'Проверьте объявление переменной и порядок загрузки скриптов до обращения'+scope+'.':
      /Cannot read propert/.test(message)?'Проверьте, когда появляются входные данные'+scope+'. Обработайте отсутствие объекта до чтения свойства.':
      'Откройте '+location+'. Проверьте входные данные и условие, при котором возникает ошибка'+scope+'. Обработайте этот случай.',
    verify:early?'При повторном запуске загрузка SDK предшествует init. Исключение не повторяется.':
      'Повторите то же действие и убедитесь, что нужный экран доступен и эта ошибка больше не возникает.'
  };
}


export function browserFacts(events:Observation[],paths:string[]):BrowserFacts{
  const phases=events.filter(e=>e.type==='sdk').map(e=>e.phase);
  const loaded=events.findIndex(e=>e.phase==='loaded');
  const sdkRequest=events.find(e=>sdkPath(e.url)&&e.type==='http');
  const sdkUnavailable=!!sdkRequest&&!success(sdkRequest);
  const exceptions:BrowserFacts['exceptions']=[];
  // One unhandled rejection can arrive through both Chromium and the page listener.
  const unmatched=events.filter(e=>e.type==='rejection');
  for(const [idx,e] of events.entries()){
    if(e.type==='exception'){
      const twin=unmatched.findIndex(x=>x.message===e.message && (!x.stack||!e.stack||x.stack===e.stack));
      if(twin>=0){unmatched.splice(twin,1);continue}
    }
    if(e.type==='exception'||e.type==='rejection'){
      const missing=/\bYaGames is not defined\b/.test(e.message||'');
      exceptions.push({event:e,early:missing&&loaded>idx,unavailable:missing&&loaded<0&&sdkUnavailable});
    }
  }
  return {events,paths,phases,sdkRequest,sdkUnavailable,exceptions,blocked:events.filter(e=>e.type==='blocked')};
}

function browser(id:string,group:'resources'|'js'|'sdk',title:string,method:string,evaluate:Rule<'browser'>['evaluate'],version=1){
  const sdk=group==='sdk';
  return defineRule<'browser'>({source:'browser',group,id,title,method,version,rule:sdk?'1.19':'1.14',review:false,evaluate,
    fix:sdk?'Проверьте порядок загрузки SDK, init и LoadingAPI.ready().':
      group==='js'?'Сверьте стек с кодом и повторите то же действие.':'Проверьте адреса ресурсов и доступность зависимостей.',
    verify:'Повторите проверку с тем же сценарием.'});
}
function requests(type:'http'|'transport'){
  return ({events,paths,blocked,sdkUnavailable}:BrowserFacts)=>({
    hits:events.filter(e=>e.type===type&&(type==='transport'||e.status!>=400)&&!sdkPath(e.url)).map(e=>resource(e,paths)),
    reason:blocked.length?'Часть запросов запрещена настройками стенда.':sdkUnavailable?'Запрос SDK недоступен локально.':undefined
  });
}
function errors(type:'exception'|'rejection'){
  return ({exceptions}:BrowserFacts)=>({
    hits:exceptions.filter(x=>!x.early&&!x.unavailable&&x.event.type===type).map(x=>exception(x.event,false)),
    reason:exceptions.some(x=>x.unavailable)?'Исключение связано с недоступностью SDK на стенде.':undefined
  });
}
export const browserRules=[
  browser('resource.http','resources','Ошибки HTTP','Собираем ответы Chromium со статусом от 400.',requests('http')),
  browser('resource.transport','resources','Сбой запроса','Фиксируем причину отказа, отдельно учитываем блокировки стенда.',requests('transport')),
  browser('js.uncaught','js','Исключение','Playwright сохраняет ошибку страницы и стек.',errors('exception')),
  browser('js.unhandled_rejection','js','Отклонённый Promise','Слушаем unhandledrejection и убираем дубли.',errors('rejection')),
  browser('sdk.init_order','sdk','Порядок вызова SDK','Сопоставляем ошибку YaGames с последующей загрузкой SDK.',
    ({exceptions})=>({hits:exceptions.filter(x=>x.early).map(x=>exception(x.event,true))})),
  browser('sdk.ready','sdk','Game Ready','Смотрим загрузку, init, завершение init и ready. Таймаут ограничивает проверку.',
    ({phases,sdkRequest,sdkUnavailable})=>{
      if(!sdkRequest)return {reason:'Локальную загрузку /sdk.js подтвердить не удалось.'};
      if(sdkUnavailable)return {reason:'SDK недоступен в локальном окружении.'};
      const ready=phases.indexOf('loaded')>=0 && phases.indexOf('init')>phases.indexOf('loaded') &&
        phases.indexOf('resolved')>phases.indexOf('init') && phases.indexOf('ready')>phases.indexOf('resolved');
      if(!ready)return {reason:'За время наблюдения не подтверждена цепочка загрузки, init и Game Ready.',state:'timed_out'};
    })
];
