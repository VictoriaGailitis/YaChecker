// Rebuild the standalone Russian deck from repository artwork. Run with Node.js 24.
import {execFileSync} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import '../src/env.ts';
import {chromium} from 'playwright-core';
import {browserOptions} from '../src/browser.ts';
import JSZip from 'jszip';
import sharp from 'sharp';

const file = path => new URL('../'+path, import.meta.url);
const asset = async path => 'data:image/svg+xml;base64,'+(await readFile(file('qa/game/assets/'+path))).toString('base64');
const media = await JSZip.loadAsync(await readFile(file('qa/publication/builds/media-3.zip')));
const image = async path => 'data:image/'+(path.endsWith('.jpg')?'jpeg':'png')+';base64,'+await media.file(path).async('base64');
const hero = await asset('Hero.svg'), meadow = await asset('meadow.svg'), cover = await image('cover.png'), phone = await image('phone.jpg'), play = await image('play.jpg');

const pages = [];
const add = (section,title,body,source='',theme='') => pages.push({section,title,body,source,theme});
const list = rows => '<dl>'+rows.map(([title,body])=>'<div><dt>'+title+'</dt><dd>'+body+'</dd></div>').join('')+'</dl>';
const table = (columns,rows) => '<table><thead><tr>'+columns.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
const line = copy => '<p class="lead">'+copy+'</p>';
const two = (left,right,cls='') => '<div class="two '+cls+'"><div>'+left+'</div><div>'+right+'</div></div>';
const heroArt = '<div class="art"><img class="land" alt="" src="'+meadow+'"><img class="hero" alt="Герой игры «Медоеды!»" src="'+hero+'"></div>';

add('','',`<div class="intro"><h1>YaChecker</h1>
<p>Проверка HTML5-игр перед<br>модерацией в Яндекс Играх</p></div>${heroArt}`,'','first');

add('Путь разработчика','Что изменилось после исправления?',
  line('В двух версиях «Медоедов!» по две ошибки. Счётчик одинаковый, хотя автор уже исправил одну проблему и добавил другую.')+
  two(`<img class="play" src="${play}" alt="Игровое поле Медоедов">`,list([
    ['01 &nbsp; Загрузить ZIP','У каждого запуска свой журнал этапов и отчёт в истории проекта.'],
    ['02 &nbsp; Найти причину','В карточке есть место в коде, событие из браузера и способ проверки.'],
    ['03 &nbsp; Загрузить новую версию','Сравнение покажет, какие ошибки остались, исчезли или появились.']
  ]),'scene'),'Серия «Медоеды!»  /  qa/builds/v1.zip и v2.zip');

add('Основные проверки','Какие факты попадают в отчёт',
  table(['Группа','Что проверяем','Доказательство'],[
    ['Архив','В корне есть index.html. В путях нет пробелов и кириллицы. Объём после распаковки до 100 МБ.','Путь к файлу, причина отказа или измеренный объём.'],
    ['Ресурсы','Браузер фиксирует ответы с ошибкой и запросы, которые не удалось завершить.','URL и HTTP-статус или причина сетевого сбоя.'],
    ['JavaScript','Перехватываем необработанные исключения и отклонённые Promise.','Время и сообщение. Если есть стек, сохраняем и его.'],
    ['SDK','Проверяем подключение, успешный вызов YaGames.init() и сигнал LoadingAPI.ready().','Последняя наблюдаемая фаза и ограничение проверки.']
  ])+line('Неуспешный запрос сам по себе не доказывает нарушение правил платформы.'),
  'Обязательная часть  /  src/model.ts, src/gate-rules.ts, src/browser-rules.ts','core');

add('Версия 1','В имени файла отличается одна буква',
  two(`<div class="code"><div>index.html &nbsp;·&nbsp; строка 45</div><pre>&lt;img id="hero"
     src="assets/<mark>h</mark>ero.svg"&gt;</pre><div>Внутри ZIP</div><pre>assets/<mark>H</mark>ero.svg</pre></div>`,
  list([
    ['<span class="red">HTTP 404</span> &nbsp; resource.http','Через 78 мс браузер запросил <b>/assets/hero.svg</b> для элемента img#hero. Сервер не нашёл файл.'],
    ['Что исправить','В ZIP имя начинается с заглавной H. В ссылке на картинку укажите <b>assets/Hero.svg</b>.'],
    ['Как подтвердить','Загрузите исправленную сборку. Тот же элемент должен получить ответ HTTP 2xx.']
  ]),'case')+line('Отчёт JSON можно открыть в VS Code и перейти к позиции 45:24 через панель Problems.'),
  'Доказательство  /  reports/v1.json  ·  img#hero[src]');

add('Версия 2','Одна ошибка ушла, другая появилась',
  table(['Состояние','До исправления','После исправления'],[
    ['<span class="green">Исправлена</span>','hero.svg<br>HTTP 404','Hero.svg<br>HTTP 200 для той же картинки'],
    ['Осталась','renderScore<br>game.js, строка 130','То же исключение renderScore<br>game.js, строка 135'],
    ['<span class="red">Новая</span>','Сбоя в loadHints не было','Необработанное отклонение Promise<br>в loadHints, game.js, строка 138'],
    ['<span class="amber">Не удалось проверить</span>','Игра сообщила о готовности','До конца наблюдения сигнал Game Ready не поступил']
  ])+line('Перенос функции на пять строк не создал дубль. Для сравнения важны файл, функция, тип ошибки и сообщение.'),
  'Сравнение  /  reports/v1.json и reports/v2.json','compare');

add('История проекта','Сбой запуска не закрывает старые ошибки',
  `<div class="timeline">${[
    ['1','Две ошибки','Картинка не загрузилась. В renderScore произошло исключение.','red'],
    ['2','Новая ошибка','Картинка на месте. К ошибке renderScore добавился сбой loadHints.','red'],
    ['3','Нет index.html','Браузер не запустился. Обе ошибки JS остались без повторной проверки.','amber'],
    ['4','Всё пройдено','Страница снова открывается. Пройдены все четыре группы проверок.','green'],
    ['5','Ошибка вернулась','Браузер снова получает HTTP 404 при загрузке изображения медоеда.','red']
  ].map(([n,t,p,c])=>`<div class="${c}"><strong>v${n}</strong><i></i><h3>${t}</h3><p>${p}</p></div>`).join('')}</div>`+
  line('У каждой группы есть результат и статус выполнения. Отчёт различает завершение, пропуск, таймаут и прерывание.'),
  'Пять версий одной игры  /  reports/v1.json … reports/v5.json  ·  тестовый адаптер SDK');

add('Архитектура','Как ZIP превращается в отчёт',
  `<div class="flow">${[
    ['Приложение','Автор выбирает проект и режим. Сервер принимает ZIP и ставит задание в очередь.','Node.js 24'],
    ['Рабочий процесс','Извлекает файлы в отдельный каталог. До запуска игры проверяет архив и код.','yauzl, parse5, Acorn'],
    ['Браузер','Открывает игру через локальный HTTP-сервер. Сохраняет события и снимки.','Playwright, Chromium'],
    ['Движок правил','Сопоставляет факты с правилами. Формирует карточки и сравнивает версии.','Реестр, история']
  ].map(([t,p,tech],i)=>`<section><b>0${i+1}</b><h3>${t}</h3><p>${p}</p><small>${tech}</small></section>`).join('')}</div>`+
  line('Результат одного запуска доступен в браузере, в JSON и в расширении VS Code. Локальная очередь выполняет задания последовательно.'),
  'Локальный режим  /  src/server.ts, src/browser.ts, src/engine.ts, src/report.ts','dark');

add('Изоляция и ограничения','Что происходит до запуска игры',
  two(`<div class="limits"><b>100 МБ</b>распакованных данных<b>2 500</b>записей в архиве<b>12 секунд</b>на распаковку</div>`,
    list([
      ['Распаковка','Проверяем пути до записи на диск. Отклоняем выход за пределы каталога и символические ссылки.'],
      ['Проверка файлов','В профиле с ClamAV сканирование идёт до открытия игры. Для собственных примеров предусмотрен явный пропуск.'],
      ['Сетевые ограничения','Chromium работает в чистом контексте без личных cookies. В обычном локальном режиме доступны запросы GET и HEAD к серверу игры.']
    ]),'guard')+line('Для запуска используйте только свои доверенные сборки.'),
  'Ограничения локального запуска  /  src/model.ts и src/browser.ts');

add('Движок правил','Один реестр для всех анализаторов',
  two(`<div class="big">79</div><h3>технических правил</h3><p>В одном месте хранятся идентификаторы, версии, описания и подсказки по исправлению.</p>`,
  list([
    ['01 &nbsp; Анализатор собирает факты','Например, parse5 находит ссылку в HTML, а Playwright фиксирует HTTP 404 в браузере.'],
    ['02 &nbsp; Правило оценивает факт','Исполнитель регистрирует результат каждого правила отдельно. Если данных мало, фиксирует ограничение.'],
    ['03 &nbsp; История сравнивает объекты','Ключ ресурса указывает на элемент страницы. При сравнении учитываем проект, профиль и сценарий.']
  ]),'guard')+line('Для новой проверки на готовых данных достаточно описать правило, подключить его к источнику фактов и добавить тест.'),
  'Расширение движка  /  src/facts.ts, src/registry.ts, src/engine.ts и docs/rule-engine.md');


add('Анализ сборки','Как связать ошибку с исходным кодом',
  table(['Этап','Что делает YaChecker','Как использовать результат'],[
    ['HTML и JS','parse5 разбирает страницу, Acorn строит дерево кода. Встроенные скрипты сохраняют позиции в HTML.','Откройте конкретный атрибут, вызов API или строку с ошибкой.'],
    ['Граф вызовов','Анализатор связывает функции и импорты из разных файлов, отмечает условия переходов.','Проследите, как старт игры может привести к записи в localStorage.'],
    ['Проверка кода','Semgrep ищет заданные шаблоны. Retire.js отмечает известные проблемы библиотек.','Сверьте версию зависимости и проверьте доступность участка кода.'],
    ['Карты исходников','При наличии подходящей source map можно сопоставить позицию в сборке с исходником.','Найдите место для правки в проекте до повторной сборки.']
  ])+line('Граф показывает возможный путь. Подтвердить выполнение помогают события из Chromium.'),
  'Анализаторы  /  src/static.ts, src/call-graph.ts, docs/analysis-v2.md','matrix');

add('Проверки в браузере','Что проверяем после загрузки страницы',
  table(['Режим','Наблюдение','Предел проверки'],[
    ['Старт игры','После открытия меню ищем кнопку запуска. Записываем события до и после нажатия.','Игра может использовать неизвестный способ управления.'],
    ['Вёрстка','Сравниваем настольное и узкое окна. Проверяем перекрытия, выход за край и получателя клика.','Мобильный размер окна не воспроизводит все свойства телефона.'],
    ['Canvas 2D','Проверяем размеры и пропорции поля, обрезку текста, перекрытие слоем HTML и изменения кадров.','Одноцветный кадр бывает частью задумки автора.'],
    ['WebGL','Отслеживаем создание и потерю графического контекста. Сохраняем измерения и снимок.','По одному запуску нельзя установить, виноват ли драйвер.']
  ])+line('Для воспроизведения нужны тот же сценарий и размер окна. Отчёт сохраняет оба параметра.'),
  'Снимки и события  /  src/layout.ts, src/graphics-probe.ts, src/graphics-rules.ts','matrix');

add('Поведение и SDK','Как игра реагирует на внешние события',
  table(['Сценарий','Что наблюдаем','Что требует проверки вручную'],[
    ['Смена вкладки','После скрытия страницы отслеживаем активность игры, звук и паузу.','Должен ли конкретный процесс продолжаться в фоне.'],
    ['Поворот и перезапуск','Меняем ориентацию окна. После перезагрузки ищем признаки сохранения данных.','Соответствуют ли данные настоящему прогрессу игрока.'],
    ['Реклама и вход','Проверяем реакцию на тестовую рекламу. Ищем признаки стороннего входа, переходов и выбора языка.','Обязательна ли авторизация на всех ветках прохождения.'],
    ['SDK Dev','Для локальной разработки есть dev-адаптер Яндекса и команда pnpm sdk:dev. В примерах работает тестовый SDK.','Реальную интеграцию нужно проверить на платформе.']
  ])+line('Тег script подтверждает только намерение подключить SDK. В отчёте отдельно видны инициализация и Game Ready.'),
  'Дополнительный сценарий  /  docs/behavior.md  ·  sdk-dev-proxy с режимом разработки','matrix');

// The release includes the screenshot in the HTML itself.
const ide=await readFile(file('docs/film/ide-before.png'),'base64');
add('Редактор','Исправление сборки в VS Code',
  two(`<img class="editor" src="data:image/png;base64,${ide}" alt="YaChecker в VS Code. Строка 45 и панель Problems">`,
    list([
      ['Запуск или импорт','Отправьте папку игры локальному серверу или откройте готовый JSON.'],
      ['Переход к коду','Выберите карточку в редакторе. Задачу с доказательствами можно скопировать для ИИ-агента.'],
      ['Обновление диагностики','Замените JSON новым отчётом. Отметки на исправленных строках исчезнут.']
    ]),'ide')+
  line('При импорте внешнего JSON проверьте, что отчёт относится к открытой версии исходников.'),
  'Редактор  /  YaChecker-0.2.0.vsix, editor/README.md');

add('Дополнительный сценарий','Как повторить путь до ошибки в меню',
  two(list([
    ['Найти доступные действия','Для DOM проверяем границы кнопки и получателя клика. В Canvas и WebGL ищем подписи и области на кадре через OCR и OpenCV.'],
    ['Пройти несколько веток','Браузер проверяет знакомые действия в двух размерах окна. Неоднозначные кнопки пропускает.'],
    ['Вернуться на прежний экран','В новой версии сначала повторяем маршрут до сбоя. HTTP 200 в другом меню не подтверждает исправление.']
  ]),`<img class="phone" src="${phone}" alt="Портретная версия игры"><div class="side"><b>5</b>шагов вглубь<b>10</b>маршрутов<b>25 с</b>на обход одного размера окна</div>`,'mobile')+
  line('В отчёте видны пройденные и пропущенные действия в пределах обхода.'),
  'Предельный бюджет для каждого окна  /  960 × 660 и 375 × 720  /  docs/exploration-v2.md');

add('Материалы публикации','Карточку игры можно проверить вместе с ZIP',
  two(`<img class="play" src="${cover}" alt="Обложка Медоедов"><p>Во втором архиве лежат metadata.json, иконка, обложка, скриншоты и видео.</p>`,list([
    ['Описание и языки','Проверяем заполнение полей и допустимые значения. Формат возрастной отметки можно проверить автоматически.'],
    ['Изображения','Sharp читает размеры и пиксели. Например, ожидаем иконку 512 × 512 и обложку 800 × 470.'],
    ['Видеоролик','FFprobe читает параметры файла. FFmpeg извлекает кадры для поиска тёмных и застывших фрагментов.']
  ]),'media')+line('Возрастной рейтинг по содержанию и соответствие промоматериалов игре оценивает человек.'),
  'Собственный формат YaChecker  /  qa/publication/builds/media-3.zip');

// Основная серия. Validate exact causes and all statuses before publishing a new measurement.
const qa=JSON.parse(await readFile(file('qa/expected.json'),'utf8'));
const folder=process.argv.includes('--baseline')?'reports':'reports/core';
const score=JSON.parse(execFileSync(process.execPath,[fileURLToPath(file('qa/score.mjs')),fileURLToPath(file(folder))],{encoding:'utf8'}));
const runs=await Promise.all(Object.keys(qa.tests).map(async key=>JSON.parse(await readFile(file(folder+'/'+key+'.json'),'utf8'))));
const titles=['Архив','Ресурсы','JavaScript','SDK'];
const expectedCauses={zip:['root','space','cyrillic'],resources:['case','missing'],js:['score','hints'],sdk:['order']};
const detail=qa.groups.map((group,index)=>{
  let hits=0, missed=0, extra=0;
  runs.forEach((run,i)=>{
    // The scorer above verifies individual causes, locations and history before aggregation.
    const actual=run.changes.filter(c=>c.issue.group===group&&['new','first','persistent','returned'].includes(c.change)).length;
    const expected=Object.values(qa.tests)[i][1].filter(key=>expectedCauses[group].includes(key)).length;
    hits+=Math.min(actual,expected);
    missed+=Math.max(0,expected-actual);
    extra+=Math.max(0,actual-expected);
  });
  const unknown=runs.filter(run=>run.checks.find(c=>c.group===group).status==='inconclusive');
  return [titles[index],hits,missed,extra,unknown.length];
});
for(const [i,metric] of ['TP','FN','FP','inconclusive'].entries()){
  if(score[metric]!==detail.reduce((s,row)=>s+row[i+1],0))throw Error('Check per-group score before updating slides');
}
add('Основная серия','17 запусков по четырём обязательным группам',
  table(['Группа','Найдено (TP)','Пропущено (FN)','Ложные (FP)','Не удалось проверить'],[
    ...detail, ['Итого',score.TP,score.FN,score.FP,score.inconclusive]
  ])+
  line('Сверили причины с эталоном и проверили историю версий. Без index.html пропущено шесть браузерных проверок. Ещё два раза Game Ready не поступил до таймаута.')+
  '<p><b>'+(score.durationMs/1000).toLocaleString('ru-RU')+' с</b> без очереди. Windows 10 Pro 22H2 x64, Ryzen 5 5500U, Radeon, 8 ГБ, Chromium '+runs[0].runtime.browser+'.</p>',
  '«Медоеды!»  /  '+folder+'  ·  qa/expected.json  ·  тестовый SDK  ·  одну причину в двух группах учитываем один раз','baseline');


const stability=JSON.parse(await readFile(file('reports/stability/summary.json'),'utf8')).totals;
add('Проверка устойчивости','10 дополнительных сборок с изменениями',
  table(['Ситуация','Что проверяли','Результат'],[
    ['Запрос fetch','Сначала успешный ответ пришёл из другой строки. Затем запрос повторился из исходной точки.','Только во втором случае подтвердили исправление.'],
    ['Мобильное окно','Ошибки ресурса и JavaScript возникают лишь при узком окне.','Нашли обе ошибки.'],
    ['Похожие исключения','Два throw в одной функции, два отклонённых Promise и отказ SDK без catch.','Разные места сбоя сохранились отдельными карточками.'],
    ['Отложенный сбой','Исключение возникает через 4 с. Наблюдали игру сначала 5 с, затем 3 с.','Короткий повтор оставил ошибку без подтверждения исправления.']
  ])+line(stability.found+' из '+stability.expected+' ожидаемых карточек за '+(stability.durationMs/1000).toLocaleString('ru-RU')+' с. Пропущено '+stability.missed+', ложных срабатываний '+stability.falsePositives+', неопределённых групп '+stability.inconclusive+'. В истории '+stability.unknown+' исправления остались без подтверждения.'),
  'Отдельная серия  /  reports/stability/summary.json  ·  сверяли ID карточек с учётом повторов','matrix');
add('Архив испытаний','Предыдущий замер на двух играх',
  table(['Серия','Запуски','Найдено (TP)','Лишние (FP)','Пропуски (FN)','Не удалось проверить¹'],[
    ['Основная','17','15 из 15','0','0','8'],
    ['Все 9 серий','94','58 из 58','0','0','32']
  ])+
  `<div class="bands"><div style="flex:309"></div><div style="flex:35"></div><div style="flex:32"></div></div>
  <div class="key"><span class="green">309 пройдено</span><span class="red">35 с проблемой</span><span class="amber">32 без вывода</span></div>`+
  line('Сравнивали ID ожидаемых и фактических карточек в каждой версии. Повторы одной ошибки учитывались снова. Ещё 84 сигнала для ручной проверки оценивали отдельно.')+
  `<p class="note">¹ Считали результаты четырёх обязательных групп на запуск. Всего 376 результатов. Основная серия входит в общую.</p>`,
  'Отдельный исторический замер  /  reports/acceptance/summary.json  ·  «Медоеды!» и «Числовая тропа»','stats');

add('Время и ресурсы','Сколько длится проверка на ноутбуке',
  `<div class="metrics"><div><b>7,11 с</b>медиана запуска</div><div><b>41,10 с</b>95-й процентиль</div><div><b>1 859 МиБ</b>пик измеренной суммы RSS</div></div>`+
  two(`<h3>Как измеряли</h3><p>Брали время от старта задания до отчёта без ожидания в очереди. В ходе серии суммировали память тестового процесса и его потомков.</p>`,
    `<h3>Почему есть неопределённость</h3><p>Из 376 групп завершились 358, ещё 15 пропущены и 3 остановлены по таймауту. Даже завершённой проверке иногда не хватает данных для вывода.</p>`)+
  line('Две собственные игры позволяют повторить замер. На других играх время и точность могут отличаться.'),
  'Сохранённый замер  /  reports/acceptance/summary.json  ·  94 запуска','dark');

add('Отдельный эксперимент с ИИ','Что даёт анализ контекста JavaScript',
  line('Разметили 60 своих функций поровну на три класса. В 20 есть риск, в 20 его нет, ещё в 20 для решения недостаточно данных.')+
  table(['Метод','Верный класс','Найдено рисков','Ложные тревоги¹'],[
    ['Статический анализ','24 из 60','11 из 20','6 из 20'],
    ['T-Decision на CPU','38 из 60','11 из 20','5 из 20'],
    ['Модель и статический анализ²','36 из 60','11 из 20','5 из 20'],
    ['Оба метода и тесты в Node.js','45 из 60','20 из 20','5 из 20']
  ])+
  line('Модель точнее определяла класс, но не нашла дополнительных рисков. Девять рисков обнаружили при запуске специально написанных тестовых функций.')+
  `<p class="note">¹ На безопасных примерах. &nbsp; ² При воздержании модели учитывали положительный статический сигнал.</p>`,
  'Сохранённый эксперимент  /  experiments/context-v2/result.json  ·  независимой разметки пока нет','ai');


add('Пилот по пункту 3.7','Можно ли распознать обещание приза?',
  line('Проверили одни и те же 18 фраз тремя способами и сравнили со словарём. В шести фразах есть реальный приз, в шести виртуальная награда, в шести не хватает контекста.')+
  table(['Способ','Верный класс','Реальный приз найден','Ложная тревога на бонусе'],[
    ['Словарь','10 из 18','3 из 6','3 из 6'],
    ['Текст и T-Decision','13 из 18','6 из 6','0 из 6'],
    ['OCR и T-Decision','13 из 18','6 из 6','1 из 6'],
    ['Модель получает PNG','6 из 18','0 из 6','0 из 6']
  ])+
  line('На подготовленных кадрах с текстом распознавание через OCR оказалось полезнее прямого анализа PNG. Решение о нарушении остаётся за человеком.'),
  'Отдельный эксперимент  /  experiments/rewards/README.md  ·  собственные фразы и кадры «Медоедов!»','ai');
add('Границы автоматизации','Где нужен человек',
  two(`<div class="big">113</div><h3>строк требований</h3><p>Так мы сгруппировали действующие требования. На один пункт может приходиться несколько технических правил.</p>`,
  list([
    ['2 формальные проверки','Структура и объём архива.'],
    ['30 частичных проверок','Например, тестовый SDK подтверждает сбор событий. Реальную интеграцию проверяют в поддерживаемом окружении.'],
    ['1 эксперимент','Для пункта 3.7 есть отдельный тестовый сценарий.'],
    ['80 ручных проверок','В том числе оценка содержания и игрового опыта.']
  ]),'guard')+line('Отчёт помогает подготовиться к проверке. Решение о публикации остаётся за платформой.'),
  'Методика проекта  /  docs/coverage.md и public/coverage.html');


add('Инфраструктура','Как устроена очередь проверок',
  table(['Компонент','Как работает','Что проверили'],[
    ['Локальный запуск','SQLite хранит очередь. Один исполнитель берёт задания по порядку или чередует проекты.','После перезапуска сервера ожидающие задания восстанавливаются.'],
    ['Локальный API','POST /runs ставит ZIP в очередь. По ID доступны статус, JSON и снимки. История привязана к проекту.','Интерфейс и расширение обращаются к одному серверу.'],
    ['Temporal','На отдельном стенде два слота. Действуют квоты на владельца и проект. При сбое процесса возможен повтор.','После искусственного сбоя на первой попытке задания завершились.'],
    ['PostgreSQL и S3','Отдельный тест использует эмулятор S3. Проверены конкурирующие заявки и откат при сбое записи.','Конфигурация Compose проверена. Полный запуск с MinIO пока не проверен.']
  ])+line('Для проверки на ноутбуке достаточно локальной очереди. Дополнительный стенд запускают отдельно.'),
  'Два режима  /  src/queue.ts, infra/README.md и infra/measurement.json','matrix');

add('Запуск проекта','Как повторить проверку локально',
  `<div class="cmd">.\\scripts\\setup.ps1 -Install -Start</div>`+
  two(`<h3>Базовый запуск</h3><p>Выполните команду в PowerShell 7 из корня проекта. Откройте <b>127.0.0.1:4173</b> и запустите проверку v1.zip с тестовым SDK.</p><p>Скачайте JSON. В том же проекте последовательно проверьте v2.zip, v3.zip, v4.zip и v5.zip.</p>`,
  `<h3>По желанию</h3><p><b>-Variant Full</b> подключает расширенные инструменты и ClamAV. <b>-WithModel</b> добавляет T-Decision.</p><p>Temporal, PostgreSQL и S3 вынесены в отдельный стенд. Для воспроизведения серии на ноутбуке они не нужны.</p>`),
  'Windows  /  Node.js 24, pnpm 11  /  docs/setup.md, qa/builds, infra/README.md','last');

const css=`
* {box-sizing:border-box}
body{margin:0;background:#27282d;font:25px/1.32 Arial,sans-serif;color:#191a1f}
article{width:1440px;height:810px;padding:48px 70px;background:white;position:relative;overflow:hidden;--muted:#57616e;--line:#dce0e5;--accent:#0863c8}
header,footer{display:flex;align-items:center;gap:15px;font-size:20px;color:var(--muted)}
header b{font-size:25px;letter-spacing:-1px;color:#191a1f}
header svg{width:36px}
header span{padding-left:14px;border-left:2px solid var(--line)}
footer{position:absolute;bottom:29px;left:70px;right:70px;font-size:18px;justify-content:space-between}
footer b{font-size:19px;letter-spacing:1px}
h1,h2,h3,p,dl,dd,pre{margin:0}
h1{font-size:109px;letter-spacing:-7px}
h2{margin:40px 0 31px;font-size:57px;line-height:1.08;letter-spacing:-2.4px}
h3{font-size:31px;letter-spacing:-.9px;line-height:1.13;margin-bottom:15px}
p+p{margin-top:19px}
.lead{font-size:28px;line-height:1.26;letter-spacing:-.35px;max-width:1250px}
.lead:not(:first-child){margin-top:30px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:68px}
.two>div{position:relative}
.ide{grid-template-columns:1.65fr 1fr;gap:36px;align-items:center}.editor{width:100%;display:block}.ide dd{font-size:23px}
dl>div+div{border-top:1px solid var(--line);padding-top:16px;margin-top:16px}
dt{font-weight:bold;font-size:28px;letter-spacing:-.7px;margin-bottom:6px}
dd,.two p{color:var(--muted)}
.scene{margin-top:36px;align-items:center}
.play{display:block;width:100%;height:355px;object-fit:contain;object-position:left center}
.media{grid-template-columns:.9fr 1.1fr}
.media .play{height:312px;margin-bottom:16px}
.first,.last{background:#ffcc00;--muted:#302b15}
.first header{display:none}
.first footer{display:none}
.art{position:absolute;inset:0 0 0 57%;overflow:hidden}
.art img{position:absolute}
.land{height:100%;width:100%;object-fit:cover}
.hero{width:90%;left:5%;top:22%;transform:rotate(8deg)}
.intro{position:absolute;top:252px;left:62px}
.intro p{font-size:39px;line-height:1.17;letter-spacing:-.9px;margin-top:12px}
table{width:100%;border-collapse:collapse;text-align:left;font-size:24px;line-height:1.25}
tr{border-bottom:1px solid var(--line)}
th,td{padding:16px 23px 16px 0;vertical-align:top}
th{font-size:20px;color:var(--muted)}
td:first-child{font-weight:bold}
.matrix td{font-size:23px;padding:11px 18px 11px 0}.matrix td:first-child{width:19%}.matrix td:nth-child(2){width:45%}.matrix th{padding:11px 18px 11px 0}.matrix .lead{font-size:26px}.matrix h2{margin-bottom:26px}.core td:first-child{width:17%}
.core td:nth-child(2){width:47%}
.compare td{padding:12px 18px 12px 0}
.compare td:first-child{width:26%}
.compare td:nth-child(2){width:32%}
.red{color:#c03018}.green{color:#047448}.amber{color:#9f5a00}
.code,.cmd{background:#191a1f;color:white;padding:48px}
.code{height:100%;font-size:24px;color:#bac1cd}
pre,.cmd{font:34px/1.45 Consolas,monospace;color:white}
pre{margin:22px 0 42px}
mark{background:#ffcc00}
.timeline,.flow,.metrics{display:flex;gap:32px;margin-top:75px;margin-bottom:58px}
.timeline>div,.flow>section{flex:1}
.timeline strong{font-size:54px;letter-spacing:-2px}
.timeline p,.timeline h3{color:#191a1f}
.timeline h3{font-size:25px;white-space:nowrap}
.timeline p{font-size:23px}
.timeline i{display:block;position:relative;height:5px;background:#dde0e6;margin:23px -32px 37px 0}
.timeline i:before{position:absolute;content:"";background:currentColor;border:5px solid white;width:24px;height:24px;border-radius:50%;margin-top:-14px}
.timeline div:last-child i{background:none}
.dark{background:#191a1f;color:white;--muted:#bdc2ce;--line:#494b56}
.dark header b{color:white}
.flow{gap:36px;margin-top:65px;margin-bottom:62px}
.flow section{border-top:3px solid #ffcc00;padding-top:21px}
.flow b{font-size:44px;color:#ffcc00}
.flow h3{margin-top:26px;font-size:28px}
.flow p{font-size:23px;color:var(--muted);min-height:156px}
.flow small{font-size:21px}
.guard{grid-template-columns:.75fr 1.25fr}
.big,.limits b,.side b,.metrics b{display:block;font-size:66px;letter-spacing:-3px;line-height:1.16;color:#0863c8}
.limits b:not(:first-child),.side b:not(:first-child){margin-top:28px}
.big{font-size:150px;letter-spacing:-8px}
.mobile{grid-template-columns:1.24fr 1fr}
.phone{height:416px}
.side{position:absolute;left:54%;top:0}
.metrics{gap:70px;justify-content:space-between}
.metrics b{font-size:77px;color:#ffcc00;margin-bottom:9px}
.bands,.key{display:flex;margin-top:45px;gap:4px}
.bands div{height:36px;background:#047448}
.bands div+div{background:#c03018}
.bands div+div+div{background:#ffa710}
.key{gap:70px;margin:15px 0 45px;font-weight:bold}
.note{font-size:19px;color:var(--muted);margin-top:23px}
.baseline h2{font-size:53px}.baseline td{padding:12px 0}.baseline tr:last-child td{font-weight:bold;background:#fff4c7}.ai table{margin-top:19px}
.ai td,.ai th{padding:13px 0}
.ai td:nth-child(2){font-weight:bold;color:#0863c8}
.cmd{font-size:42px;margin:55px 0;padding:37px}
nav{position:fixed;bottom:0;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:18px;color:white;background:#191a1f;font-size:17px;padding:0 12px}
button{background:transparent;border:none;color:white;font-size:23px;padding:5px 13px;cursor:pointer}
button:hover{color:#ffcc00}
@media screen{main{position:absolute;top:calc(50% - 20px);left:50%;transform:translate(-50%,-50%) scale(var(--scale));width:1440px;height:810px}article:not(.on){display:none}body{overflow:hidden}}
@page{size:1440px 810px;margin:0}
@media print{nav{display:none}body{print-color-adjust:exact;-webkit-print-color-adjust:exact;background:white}article:not(:last-child){break-after:page}}
`;
const logo=(await readFile(file('public/index.html'),'utf8')).match(/<svg[^>]+viewBox="0 0 40 34"[\s\S]*?<\/svg>/)?.[0]??'';
const slides=pages.map(({section,title,body,source,theme},i)=>`<article class="${theme}">
<header>${logo}<b>YaChecker</b><span>${section}</span></header>
${title?'<h2>'+title+'</h2>':''}<section class="body">${body}</section>
<footer>${source}<b>${String(i+1).padStart(2,'0')} / ${pages.length}</b></footer></article>`).join('\n');
const html=`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>YaChecker | Проверка HTML5-игр</title><style>${css}</style>
<main>${slides}</main><nav aria-label="Навигация"><button aria-label="Назад">←</button><span aria-live="polite"></span><button aria-label="Вперёд">→</button><button title="Печать или PDF" aria-label="Печать">⎙</button></nav>
<script>
const slides=[...document.querySelectorAll('article')], buttons=document.querySelectorAll('button');
let page=0, start=0;
function show(n){
 page=Math.max(0,Math.min(slides.length-1,n|0));
 slides.forEach((s,i)=>s.classList.toggle('on',i===page));
 document.querySelector('nav span').textContent=(page+1)+' / '+slides.length;
 history.replaceState(null,'','#'+(page+1));
}
function fit(){document.documentElement.style.setProperty('--scale',Math.min(innerWidth/1440,(innerHeight-44)/810))}
buttons[0].onclick=()=>show(page-1);buttons[1].onclick=()=>show(page+1);buttons[2].onclick=()=>window.print();
onresize=fit;onhashchange=()=>show(Number(location.hash.slice(1))-1);
onkeydown=e=>{if(e.altKey||e.metaKey||e.ctrlKey)return;const next={ArrowLeft:page-1,ArrowRight:page+1,PageDown:page+1,PageUp:page-1,Home:0,End:slides.length-1,' ':page+1};if(Object.hasOwn(next,e.key)&&!(e.key===' '&&e.target.tagName==='BUTTON')){e.preventDefault();show(next[e.key])}};
ontouchstart=e=>start=e.changedTouches[0].clientX;
ontouchend=e=>{const dx=e.changedTouches[0].clientX-start;if(Math.abs(dx)>55)show(page-Math.sign(dx))};
fit();onhashchange();
</script></html>`;
await writeFile(file('docs/pitch.html'),html);
const browser=await chromium.launch(browserOptions());
try{
  const page=await browser.newPage({viewport:{width:1440,height:854},offline:true});
  await page.goto(file('docs/pitch.html').href);
  const thumbs=[];
  if(process.argv.includes('--preview'))await mkdir(file('.test-data/'),{recursive:true});
  for(let i=0;i<pages.length;i++){
    if(i)await page.keyboard.press('ArrowRight');
    const details=await page.locator('article.on').evaluate(a=>{
      const r=e=>e.getBoundingClientRect();
      const h=a.querySelector('h2');
      const b=a.querySelector('.body');
      const overflow=[...b.querySelectorAll('*')].filter(e=>r(e).right>1441||r(e).bottom>754&& !e.closest('.art')).map(e=>e.tagName+' '+e.textContent.slice(0,40));
      return [Math.round(r(b).bottom),h?.offsetHeight,overflow,a.querySelector('footer b').textContent,a.querySelector('h1,h2').textContent,a.querySelector('header b').textContent];
    });
    console.log(i+1,...details);
    if(details[3]!==String(i+1).padStart(2,'0')+' / '+pages.length||details[4]!== (pages[i].title||'YaChecker')||details[5]!=='YaChecker')throw Error('Check slide numbering or title '+(i+1));
    if(details[2].length||details[1]>70)throw Error('Check slide layout '+(i+1));
    if(process.argv.includes('--preview')) thumbs.push({input:await sharp(await page.locator('article.on').screenshot()).resize(420).png().toBuffer(),left:i%4*424,top:Math.floor(i/4)*241});
  }
  if(thumbs.length)await sharp({create:{width:1696,height:241*Math.ceil(pages.length/4),channels:3,background:'#aaa'}}).composite(thumbs).png().toFile(fileURLToPath(file('.test-data/pitchv2.png')));
  const pdf=await page.pdf({path:fileURLToPath(file('docs/pitch.pdf')),preferCSSPageSize:true,printBackground:true});
  const count=pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length;
  if(count!==pages.length)throw Error('Unexpected PDF page count '+count);
}finally{await browser.close()}
