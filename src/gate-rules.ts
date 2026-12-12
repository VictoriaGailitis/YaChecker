import {defineRule,type Rule} from './engine.ts';

function archive(id:string,title:string,method:string,fix:string,evaluate:Rule<'archive'>['evaluate'],rule?:string,version=1){
  return defineRule<'archive'>({
    id:'archive.'+id,group:'zip',source:'archive',title,method,fix,rule,version,review:false,
    verify:'Пересоберите ZIP и повторите проверку структуры.',evaluate
  });
}
export const gateRules=[
  archive('invalid','Распаковка остановлена','yauzl проверяет пути, формат, типы и лимиты.',
    'Создайте обычный ZIP без шифрования, ссылок и совпадающих путей. Проверьте целостность и число файлов.',
    ({archive:a,failure})=>failure==='invalid'?{hits:[{location:'ZIP',fingerprint:'zip|invalid|ZIP',evidence:a.reason!}]}:{}),
  archive('name','Недопустимое имя в архиве','Проверяем пробелы и кириллицу в путях.',
    'Замените пробелы на дефисы, используйте латиницу и обновите ссылки на файл в игре.',
    ({names})=>{
      const hits=[];
      for(const name of names){
        const reason=[/\s/u.test(name)?'пробел':'',/\p{Script=Cyrillic}/u.test(name)?'кириллица':''].filter(Boolean).join(', ');
        if(reason)hits.push({fingerprint:'zip|name|'+name,location:name,evidence:name+' — '+reason});
        if(hits.length===100)return {hits,reason:'Лимит 100 имён'};
      }
      return {hits};
    },'1.22'),
  archive('size','Превышены 100 МБ','Считаем байты при распаковке до 100 МБ.',
    'Сожмите тяжёлые ассеты или удалите лишние файлы. Лимит после извлечения — 100 000 000 байт.',
    ({archive:a,failure})=>failure==='size'?{hits:[{location:'ZIP',fingerprint:'zip|size|ZIP',evidence:a.reason!}]}:{} ,'1.21'),
  archive('root_index','В корне нет index.html','Ищем index.html в корне ZIP.',
    'Назовите стартовую страницу index.html. Упакуйте содержимое папки игры, чтобы index.html лежал в корне ZIP.',
    ({archive:a,failure})=>{
      if(failure||a.executionState!=='completed')return {reason:a.reason,state:'skipped'};
      if(a.hasIndex)return;
      const candidate=a.paths.find(p=>/(^|\/)index\.html$/i.test(p));
      return {hits:[{fingerprint:'zip|root_index|index.html',location:'index.html',
        evidence:'Корневой index.html отсутствует.'+(candidate?' Найден '+candidate+'.':'')}]};
    },'1.22'),
  defineRule<'scan'>({
    id:'security.clamav',version:1,group:'security',source:'scan',review:false,title:'ClamAV заблокировал запуск',
    method:'ClamAV сверяет файлы с базой сигнатур в режиме с антивирусом.',
    fix:'Не запускайте сборку. Проверьте происхождение файла и замените его проверенной копией. При подозрении на ложное срабатывание проверьте сигнатуру.',
    verify:'Пересоберите ZIP и повторите проверку с ClamAV. Убедитесь, что все файлы просканированы без срабатываний.',
    evaluate(av){
      if(av.status==='skipped'||av.status==='error')return {reason:av.reason,state:av.status==='error'?'interrupted':'skipped'};
      if(av.status==='detected')return {hits:[{fingerprint:'clamav|'+av.file+'|'+av.signature,location:av.file||'ZIP',
        description:'В файле найдено совпадение с сигнатурой. Браузерные проверки пропущены.',
        evidence:[av.version,av.reason,'Код завершения '+av.exitCode].join('\n')}]};
    }
  })
];
