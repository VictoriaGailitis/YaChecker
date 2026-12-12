import {defineRule} from './engine.ts';
import type {CodeFact} from './facts.ts';

function externalSDK(f:CodeFact){
  return f.kind==='html'&&f.tag==='script'&&f.name==='src'&&f.url?.hostname==='sdk.games.s3.yandex.net'&&f.url.pathname==='/sdk.js';
}
function attribute(f:CodeFact){
  if(f.kind==='html'&&f.url)return f.tag+'['+f.name+'] → '+f.url.origin+f.url.pathname;
}
function code(id:string,test:(f:CodeFact)=>string|undefined,title:string,method:string,fix:string,verify:string,rule?:string,review=true,version=1){
  return defineRule<'code'>({id,version,source:'code',group:'code',title,method,fix,verify,rule,review,
    evaluate(f){
      const evidence=test(f)?.slice(0,240);
      if(!evidence)return;
      const file=f.file;
      return {hits:[{file,target:JSON.stringify([file,evidence]),location:file+':'+f.line+':'+f.col,evidence}]};
    }
  });
}
export const codeRules=[
  code('html.duplicate_id',f=>f.kind==='html'&&f.name==='id'&&f.firstLine?'#'+f.value+' · первое объявление в этом документе':undefined,
    'Повторяется id','parse5 находит одинаковые id в одном документе.',
    'Задайте уникальный id и обновите ссылки на него в JS, CSS и HTML.','Проверьте оба элемента и повторите разбор файла.',undefined,false),
  code('html.sdk_url',f=>externalSDK(f)?attribute(f):undefined,
    'Внешний адрес SDK в ZIP','parse5 проверяет адрес SDK в script[src].',
    'Для ZIP подключите SDK по пути /sdk.js.','Проверьте адрес и отдельно подтвердите init и Game Ready.','1.19',false),
  code('html.external_resource',f=>f.kind==='html'&&!externalSDK(f)&&(['src','poster'].includes(f.name)||
      (f.tag==='link'&&f.name==='href'&&/^(stylesheet|icon|preload)$/i.test(f.rel||'')))?attribute(f):undefined,
    'Внешний ресурс','parse5 проверяет прямые HTTP(S)-адреса ресурсов в разметке.',
    'Проверьте назначение ресурса. Если он часть игры, добавьте его в ZIP и задайте относительный путь.','Повторите загрузку и сверьте сетевой журнал.','1.7'),
  code('code.external_link',f=>{
      if(!f.url)return;
      if(f.kind==='html')return (f.tag==='a'&&f.name==='href')||(f.tag==='form'&&f.name==='action')?attribute(f):undefined;
      const names=f.assignment?['location','location.href','document.location','document.location.href']:
        ['open','location.assign','location.replace','document.location.assign','document.location.replace'];
      if(names.includes(f.api))return f.name+' → '+f.url.origin+f.url.pathname;
    },
    'Переход на внешний сайт','parse5 и Acorn ищут внешние ссылки и прямые переходы с явным URL.',
    'Проверьте назначение ссылки, условия перехода и применимые исключения.','Откройте соответствующий экран и проверьте действие вручную.','8.4'),
  code('js.external_auth',f=>f.kind==='js'&&!f.assignment&&['google.accounts.id.prompt','google.accounts.oauth2.initTokenClient','FB.login','VK.Auth.login'].includes(f.api)
      ?f.name+'(…)':undefined,
    'Признак сторонней авторизации','Acorn находит вызовы входа Google, VK и Facebook.',
    'Убедитесь, что без стороннего аккаунта можно начать и продолжить игру.','Повторите путь нового игрока без входа.','1.2'),
  code('js.storage_reset',f=>f.kind==='js'&&!f.assignment&&['localStorage.clear','localStorage.removeItem','indexedDB.deleteDatabase'].includes(f.api)
      ?f.name+'('+(f.argument!==undefined?JSON.stringify(f.argument):f.hasArgument?'…':'')+')':undefined,
    'Возможен сброс прогресса','Acorn ищет очистку localStorage, удаление ключа или базы IndexedDB.',
    'Проверьте, какие данные удаляются и при каком действии. Сохраняйте прогресс между запусками.','Заработайте рекорд, повторите действие и перезагрузите игру.','1.9'),
  code('js.dynamic_code',f=>f.kind==='js'&&!f.assignment&&(['eval','Function'].includes(f.api)||
      (['setTimeout','setInterval'].includes(f.api)&&f.argument!==undefined))?f.name+'(…)':undefined,
    'Выполнение кода из строки','Acorn находит eval, конструктор Function и строковые таймеры.',
    'Проверьте источник строки. По возможности используйте обычную функцию.','Проверьте код вручную. Сам вызов не доказывает наличие вируса.'),
];
