import {defineRule,type Rule,type Finding} from './engine.ts';
import {position,type Hint} from './deep.ts';

function rule(id:string,title:string,method:string,fix:string,evaluate:Rule<'behavior'>['evaluate']){
  return defineRule<'behavior'>({id,source:'behavior',group:'behavior',review:true,version:1,title,method,fix,
    verify:'Повторите «Поведение и код» с тем же профилем. Сверьте событие и состояние игры.',evaluate});
}
const skip=(reason:string)=>({state:'skipped' as const,reason});
const chain=(h:Hint)=>h.chain?' · возможная цепочка '+h.chain:'';
const scanners=(['semgrep','retire'] as const).map(name=>rule('audit.'+name,
  name==='semgrep'?'Подозрительная передача данных':'Библиотека с известными уязвимостями',
  name==='semgrep'?'Semgrep Core проверяет запись внешних данных в HTML и отправку сообщений с адресатом *.':
  'Retire.js сопоставляет версию библиотеки по содержимому и имени файла с локальной базой. Совпадение требует подтверждения.',
  name==='semgrep'?'Проверьте источник данных. Для текста используйте textContent. Ограничьте адресата postMessage точным origin.':
  'Сверьте версию с lock-файлом игры и обновите зависимость. Повторно соберите ZIP.',
  ({code})=>{
    const scan=code[name];
    if(!scan.scanned.length&&!scan.reason)return skip('Нет подходящих JS-файлов');
    return {hits:scan.matches.map(m=>({file:m.file,location:name==='semgrep'?position(m):m.file,
      target:m.file+'|'+m.id,evidence:m.label})),tested:scan.scanned,
      reason:scan.reason,state:scan.reason?'interrupted':undefined};
  }));
export const behaviorRules=[
  ...scanners,
  rule('audit.webgl_guard','WebGL используется без проверки результата','Acorn ищет обращение к контексту сразу после getContext.',
    'Проверьте контекст перед первым вызовом и покажите сообщение или запасной режим при его отсутствии.',({code})=>({
      hits:code.hints.filter(h=>h.kind==='context').map(h=>({location:position(h),file:h.file,target:h.file+'|'+h.key,evidence:h.key+chain(h)})),
      reason:code.limited
    })),
  rule('audit.network','Внешний адрес в коде игры','Сопоставляем прямые вызовы fetch и переходы с журналом заблокированных запросов. Стенд не проверяет ответ внешнего сервера.',
    'Проверьте необходимость внешнего сервиса и запуск при его недоступности.',({code,requests})=>({
      hits:code.hints.filter(h=>h.kind==='network').map(h=>({location:position(h),file:h.file,target:h.file+'|'+h.key,
        evidence:h.key+chain(h)+(requests.includes(h.key)?' · запрос зафиксирован и заблокирован стендом':' · выполнение не подтверждено')})),
      reason:code.limited
    })),
  rule('behavior.signin','Возможен обязательный сторонний вход','Ищем видимый вход, переход к авторизации и доступность старта без учётной записи.',
    'Предоставьте гостевой путь. Проверьте запуск в чистом профиле.',({activity:a,code,requests})=>{
      const h=code.hints.find(h=>h.kind==='login'&&requests.includes(h.key));
      if(a.started)return {tested:['guest']};
      if(!h&&!a.login)return skip('Ни гостевой старт, ни требование входа не подтверждены');
      return {hits:[{location:h?position(h):'Меню',file:h?.file,target:'guest',
        evidence:[a.login,h?h.key+chain(h)+' · заблокировано стендом':'','Гостевой старт не подтверждён. Обязательность входа проверьте вручную.'].filter(Boolean).join(' · ')}]};
    }),
  rule('behavior.storage','Изменение сохранения при запуске','Сравниваем наблюдаемые ключи localStorage, IndexedDB и тестового SDK до и после перезагрузки. Значения в отчёт не попадают.',
    'Загружайте существующий прогресс до записи начального значения. Проверьте тот же ключ после повторного входа.',({activity:a,code})=>{
      const tested:string[]=[],hits:Finding[]=[];
      for(const s of a.storage){
        const target=s.kind+' · '+s.key;
        const h=code.hints.find(h=>h.kind==='reset'&&s.kind==='localStorage'&&h.key===s.key);
        if(s.result==='same'&&!h)tested.push(target);
        if(['missing','reset','different'].includes(s.result)||h){
          const message=s.result==='missing'?'запись исчезла':s.result==='reset'?'положительное значение стало нулём':
            s.result==='different'?'данные изменились, проверьте смысл изменения':'обнаружена запись начального значения, потеря данных не подтверждена';
          hits.push({target,file:h?.file,location:h?position(h):target,evidence:target+' · '+message+(h?' · setItem'+chain(h):'')});
        }
      }
      for(const h of code.hints.filter(h=>h.kind==='reset')){
        const target='localStorage · '+h.key;
        if(!hits.some(x=>x.target===target))hits.push({target,file:h.file,location:position(h),
          evidence:target+' · запись начального значения вне видимого условия'+chain(h)+' · потеря данных не подтверждена'});
      }
      if(!hits.length&&!tested.length)return skip(a.error||'Нет сопоставимых сохранений');
      return {hits,tested,reason:a.storage.some(s=>s.result==='unavailable')?'Часть сохранений недоступна':undefined};
    }),
  rule('behavior.pause','Пауза в фоне не подтверждена','Имитируем blur и visibilitychange. Сравниваем GameplayAPI, подпись паузы и вызовы requestAnimationFrame.',
    'Проверьте остановку игрового времени и GameplayAPI при скрытии вкладки. Учитывайте уже поставленную паузу.',({activity:a})=>{
      if(!a.pause)return skip('Не удалось подтвердить запуск игры');
      const {before,hidden}=a.pause,n=hidden.ticks-before.ticks;
      if(hidden.paused||hidden.state==='stop')return {tested:['hide']};
      if(before.state!=='start'&&n<5)return skip('Состояние игрового цикла не установлено');
      return {hits:[{location:'Скрытие вкладки',target:'hide',evidence:'GameplayAPI · '+(hidden.state||'нет данных')+' · кадровых вызовов '+n+
        '. Анимация сама по себе не доказывает продолжение геймплея.'}]};
    }),
  rule('behavior.audio','Аудио остаётся активным в фоне','Измеряем активные HTMLMediaElement и AudioContext до и во время имитации скрытия.',
    'Приостанавливайте воспроизведение или отключайте звук. Проверьте громкость после возврата.',({activity:a})=>{
      if(!a.pause||!(a.pause.before.audio+a.pause.before.contexts))return skip('Активный источник звука не наблюдался');
      const {before,hidden}=a.pause;
      if(!hidden.audio&&!hidden.contexts)return {tested:['audio']};
      return {hits:[{location:'Скрытие вкладки',target:'audio',evidence:'Медиа · '+before.audio+' → '+hidden.audio+
        ' · AudioContext · '+before.contexts+' → '+hidden.contexts+'. Активный контекст может быть бесшумным.'}]};
    }),
  rule('behavior.rotation','Элемент ушёл за край после поворота','После изменения размера с 375 × 720 на 720 × 375 дважды измеряем видимые DOM-элементы.',
    'Пересчитайте положение элементов при resize и проверьте доступность прокрутки.',({activity:a})=>{
      const r=a.rotation;
      if(!r||r.partial||!r.before.length)return skip('Не удалось сопоставить DOM до и после поворота');
      const tested=r.before.filter(t=>r.after.includes(t));
      if(!tested.length)return skip('После поворота меню изменилось');
      return {tested,hits:r.outside.map(target=>({target,location:target+' · 720 × 375',evidence:'В портретном режиме элемент был виден. В двух замерах после поворота он полностью за пределами экрана.'}))};
    }),
  rule('behavior.language','Язык меню отличается от языка SDK','Сопоставляем i18n.lang, атрибут html lang и преобладающий алфавит видимого DOM-текста.',
    'Проверьте выбор языка по SDK, перевод меню и атрибут lang.',({activity:a})=>{
      if(!a.language||!a.html||!a.words)return skip('Недостаточно данных о языке SDK или меню');
      const target='lang|'+a.language;
      if(a.language===a.html&&!(a.language==='ru'&&a.words==='latin'||a.language==='en'&&a.words==='ru'))return {tested:[target]};
      return {hits:[{target,location:'Начальное меню',evidence:'SDK · '+a.language+' · HTML · '+a.html+' · алфавит · '+(a.words==='ru'?'кириллица':'латиница')}]};
    }),
  rule('behavior.ads','GameplayAPI активен во время рекламы','Наблюдаем вызовы рекламы, колбэки и GameplayAPI в тестовом окружении.',
    'Останавливайте геймплей на время рекламы. Возобновляйте после закрытия с учётом прежнего состояния.',({activity:a})=>{
      const s=a.ads,open=s.indexOf('onOpen'),close=s.indexOf('onClose',open+1);
      if(open<0||close<0)return skip('Не наблюдался полный цикл рекламы');
      const prior=s.slice(0,open).filter(t=>t.startsWith('game.')).at(-1);
      if(!prior)return skip('GameplayAPI не наблюдался');
      if(s.slice(open,close).includes('game.start')||prior==='game.start'&&!s.slice(open,close).includes('game.stop'))
        return {hits:[{location:'Реклама',target:'ad',evidence:s.join(' → ')}]};
      return {tested:['ad']};
    })
];
