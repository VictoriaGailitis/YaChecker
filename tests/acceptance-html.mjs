const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const sec=v=>(v/1000).toFixed(2).replace('.',',');
export function render(s){
  const t=s.totals,b=s.baseline;
  const tiles=[['Запуски',t.runs],['Совпадения',t.TP],['Лишние',t.FP],['Пропуски ошибок',t.FN],['Ручная проверка',t.manual],['Не удалось проверить',t.statuses.inconclusive]];
  const head=labels=>'<thead><tr>'+labels.split('|').map(l=>'<th>'+l+'</th>').join('')+'</tr></thead>';
  const row=(cells,attrs='')=>'<tr '+attrs+'>'+cells.map(v=>'<td>'+v+'</td>').join('')+'</tr>';
  const suites=s.suites.map(({key,label,metrics:m,totals:u})=>row([
    '<a href="'+key+'.json">'+label+'</a>',u.runs,u.TP,u.FP,u.FN,u.manual,u.statuses.inconclusive,
    sec(u.p50Ms),sec(u.p95Ms),sec(m.elapsedMs),m.peakRssMiB,m.meanCores
  ])).join('');
  const details=s.suites.flatMap(({key,rows})=>rows.map(r=>{
    const h=r.history;
    const issues=[...r.live.map(esc),...r.manual.map(id=>'◇ '+esc(id)),
      ...r.prior.map(c=>(c.change==='resolved'?'Исправлено · ':'Не перепроверено · ')+esc(c.id)),
      ...r.unexpected.map(id=>'Лишнее · '+esc(id)),...r.missing.map(id=>'Пропуск · '+esc(id))];
    const index={live:r.live,manual:r.manual,returned:r.returnedIds,fail:[...r.unexpected,...r.missing],
      resolved:r.prior.filter(c=>c.change==='resolved').map(c=>c.id),
      unknown:r.prior.filter(c=>c.change==='unknown').map(c=>c.id)};
    const flags=[r.live.length?'live':'',r.manual.length?'manual':'',h.unknown?'unknown':'',h.resolved?'resolved':'',
      h.returned?'returned':'',r.statuses.inconclusive?'limited':'',r.FP+r.FN?'fail':''].join(' ');
    return row(['<a href="../'+r.folder+r.name+'.json">'+r.name+'</a>',r.pattern,r.TP+'/'+r.FP+'/'+r.FN,
      issues.join('<br>')||'—',h.resolved,h.returned,h.unknown,sec(r.durationMs)],
      'data-key="'+key+'" data-flags="'+flags+'" data-index="'+esc(JSON.stringify(index))+'"');
  })).join('');
  const path=s.suites.find(x=>x.key==='paths').rows.map(r=>row(['<a href="../'+r.name+'.json">'+r.name+'</a>',
    ...['desktop','mobile'].map(v=>r.replays.filter(p=>p.view===v).map(p=>esc(p.reason||({reached:'Повторён',changed:'Другой экран',blocked:'Недоступен'}[p.state]||p.state))).join('<br>')||'—'),
    r.history.resolved,r.history.returned,r.history.unknown])).join('');
  return `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>YaChecker · Приёмка</title><style>
*{box-sizing:border-box}body{margin:0;background:#f1f4f6;color:#162838;font:15px/1.45 system-ui;font-variant-numeric:tabular-nums}
main{max-width:1240px;margin:auto;padding:28px 26px 60px}header,nav,.tiles{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header{justify-content:space-between}header b{font-size:21px;letter-spacing:-1px}a{color:#006b65;text-underline-offset:3px}
h1{font-size:clamp(28px,4vw,43px);letter-spacing:-1.6px;line-height:1.15;margin:32px 0 12px}h2,summary{font-size:22px;font-weight:650;letter-spacing:-.6px;margin:30px 0 10px}
p{color:#45586b;max-width:100ch;margin:10px 0 16px}strong{color:#153b52}.tiles{display:grid;grid-template-columns:repeat(6,1fr);gap:9px}
article,.wrap{border:1px solid #dce4e8;border-radius:12px;background:white;overflow:auto}
article{padding:15px;font-size:13px;min-height:104px}article b{display:block;font-size:30px;color:#006b65}article:last-child b{color:#995002}
table{width:100%;border-collapse:collapse;text-align:right;font-size:14px}th,td{padding:10px;border-bottom:1px solid #e5ebef}th{background:#e3ebed;color:#364b5b;font-size:12px}
tr:last-child td{border:0}td:first-child,th:first-child,.text td:nth-child(4),.text th:nth-child(4){text-align:left}td:first-child{white-space:nowrap}tr:hover{background:#effbf7}
select,input{font:inherit;padding:9px;border:1px solid #bacbd4;border-radius:8px;background:white;max-width:100%}nav{margin:16px 0}
summary{cursor:pointer}details[open]{padding-bottom:8px}output{color:#45586b}
@media(max-width:940px){.tiles{grid-template-columns:repeat(3,1fr)}}@media(max-width:580px){main{padding:16px}.tiles{grid-template-columns:repeat(2,1fr)}article{padding:10px}}
</style><main><header><b>YaChecker / QA</b><nav><a href="summary.json">Сводка JSON</a><a href="../README.md">Основная серия</a></nav></header>
<h1>Приёмка YaChecker</h1>
<p>${s.ok?'Ожидаемые карточки совпали во всех сериях.':'Есть расхождения с ожиданиями.'} Сравнение по ID правила в каждом запуске. Одна ошибка может встретиться в нескольких версиях. Сигналы для человека учитываются отдельно.</p>
<div class="tiles">${tiles.map(([label,n])=>'<article><b>'+n+'</b>'+label+'</article>').join('')}</div>
<p>В основной серии жюри из ${b.runs} запусков проверены также доказательства и история изменений. Найдено ${b.TP}, ложных срабатываний ${b.FP}, пропусков ${b.FN}. Не удалось проверить ${b.inconclusive} групп.</p>
<h2>Результаты и нагрузка</h2>
<div class="wrap"><table>${head('Серия|Запуски|TP|FP|FN|Вручную|Неясно|p50, с|p95, с|Серия, с|Пик, МиБ|CPU, ядер')}<tbody>${suites}</tbody></table></div>
<p>Сумма времени серий <strong>${sec(s.suiteMs)} с</strong>. Пик суммы RSS <strong>${s.peakRssMiB} МиБ</strong>. Медиана и 95-й процентиль берутся по времени работы без очереди. Время серии включает запуск сервера. CPU показан в среднем за серию. Общие страницы памяти могут учитываться несколько раз.</p>
<p>Из ${t.runs*4} результатов обязательных групп неопределённых ${t.statuses.inconclusive}. По состоянию выполнения завершено ${t.execution.completed}, пропущено ${t.execution.skipped}, таймаутов ${t.execution.timed_out}, прервано ${t.execution.interrupted}. Завершённая проверка тоже может дать неопределённый результат.</p>
<h2>Удалось ли повторить путь к ошибке</h2>
<div class="wrap"><table>${head('Версия|Компьютер|Телефон|Исправлено|Вернулось|Не перепроверено')}<tbody>${path}</tbody></table></div>
<p>В версии 3 запрос того же файла из другого меню получил HTTP 200. Старую ошибку удалось закрыть в версии 4 после повтора исходного маршрута.</p>
<h2>Все запуски</h2>
<p>Четыре буквы показывают результат проверки архива, ресурсов, JavaScript и SDK. P — пройдено, F — проблема, U — не удалось проверить. ◇ обозначает сигнал для ручного разбора. История дана для технических ошибок.</p>
<nav><select aria-label="Серия" id="suite"><option value="">Все серии</option>${s.suites.map(x=>'<option value="'+x.key+'">'+x.label+'</option>').join('')}</select>
<select id="flag" aria-label="Тип результата"><option value="">Любой результат</option><option value="live">Есть ошибки</option><option value="manual">Вручную</option><option value="resolved">Исправлено</option><option value="returned">Вернулось</option><option value="unknown">Не перепроверено</option><option value="limited">Не удалось проверить</option><option value="fail">Расхождения</option></select>
<input type="search" placeholder="Сборка или ID правила" aria-label="Поиск"><output></output></nav>
<div class="wrap"><table class="text">${head('JSON|Группы|TP/FP/FN|Карточки|Исправлено|Вернулось|Не перепроверено|Секунд')}<tbody id="list">${details}</tbody></table></div>
<details><summary>Выполнение ${s.rules.length} правил</summary><p>Пропуски включают правила вне выбранного сценария. Последний столбец показывает число запусков с находками, включая сигналы ручной проверки.</p>
<div class="wrap"><table>${head('ID|Завершено|Пропущено|Таймаут|Прервано|С находками')}${s.rules.map(r=>row([esc(r.id),r.completed,r.skipped,r.timed_out,r.interrupted,r.withFindings])).join('')}</table></div></details>
<p>Сверено по SHA-256 файлов ZIP — ${s.representedByHash} из ${s.fixtures}. Два граничных размера проверяются отдельно модульными тестами. Результаты двух собственных тестовых игр не характеризуют весь каталог и не гарантируют прохождение модерации.</p>
<script>
const get=s=>document.querySelector(s);
function filter(){
  let count=0;
  for(const row of document.querySelectorAll('#list tr')){
    const matches=JSON.parse(row.dataset.index)[get('#flag').value];
    const ids=matches?matches.join(' '):row.cells[3].textContent;
    row.hidden=!!((get('#suite').value&&row.dataset.key!==get('#suite').value)||
      (get('#flag').value&&!row.dataset.flags.split(' ').includes(get('#flag').value))||
      !(row.cells[0].textContent+' '+ids).toLowerCase().includes(get('input').value.trim().toLowerCase()));
    if(!row.hidden)count++;
  }
  get('output').textContent='Показано '+count+' из ${t.runs}';
}
document.addEventListener('input',filter);filter();
</script></main></html>`;
}
