import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
const result=execFileSync(process.execPath,['qa/score.mjs','reports'],{encoding:'utf8'});
const s=JSON.parse(result);
const spec=JSON.parse(await readFile('qa/expected.json','utf8'));
const rows=[];
for(const [name,[expected]] of Object.entries(spec.tests)){
  const r=JSON.parse(await readFile('reports/'+name+'.json','utf8'));
  const pattern=r.checks.map(c=>({passed:'P',problem:'F',inconclusive:'U'})[c.status]).join('');
  const count=kind=>r.changes.filter(c=>c.change===kind).length;
  rows.push('| ['+name+']('+name+'.json) | '+[expected,pattern,r.active,count('resolved'),count('unknown'),r.durationMs,r.queueMs].join(' | ')+' |');
}
const lines=[
 '# Приёмка YaChecker','','[Комплексная приёмка девяти серий](acceptance/index.html) · [Сводка JSON](acceptance/summary.json) · [Методика](../docs/acceptance.md)','','## Основная серия','',
 'Проверено '+s.runs+' сборок в режиме fixture-adapter, сценарий открытия игры. Время работы '+(s.durationMs/1000).toLocaleString('ru-RU')+' с суммарно без ожидания в очереди.','',
 '| Метрика | Количество |','| --- | ---: |',
 '| Обнаруженные внесённые проблемы | '+s.TP+' |','| Ложные срабатывания | '+s.FP+' |','| Пропущенные ошибки | '+s.FN+' |',
 '| Не удалось проверить | '+s.inconclusive+' |','| В том числе пропущенные этапы | '+s.skipped+' |',
 '| Таймауты | '+s.timed_out+' |','| Прерванные этапы | '+s.interrupted+' |','',
 'Порядок групп — архив, ресурсы, JS, SDK. P означает успешную проверку, F — проблему, U — неопределённый результат. Время и ожидание указаны в миллисекундах.','',
 '| Экспорт | Ожидание | Факт | Активно | Исправлено | Не перепроверено | Работа | Очередь |',
 '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |',...rows,'',
 'В 02 и v3 отсутствует корневой index.html, поэтому пропущены по три браузерных этапа. В 07 и v2 отсутствует сигнал Game Ready за время наблюдения. Эти случаи не считаются доказанными ошибками SDK.','',
 'За пределами основной серии проверены [клик](click.json), [заблокированная сеть](blocked.json), [недоступный сканер](no-av.json), [недоступный SDK](no-sdk.json), [повтор](v5-repeat.json), [другой проект](v5-independent.json), [восстановление очереди](recovered.json) и [новая мутация](mutation-a.json) с [частичным](mutation-b.json) и [полным](mutation-c.json) исправлением. Границы размера ZIP проверяются отдельно модульными тестами.','',
 'Это контролируемые изменения одной игры. Результаты не характеризуют весь каталог, работу реального SDK или качество антивирусной базы.',''
];
await writeFile('reports/README.md',lines.join('\n'));
await writeFile('reports/summary.json',result);
console.log(result);
