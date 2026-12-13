import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {registry} from '../src/registry.ts';

const file=name=>new URL('../'+name,import.meta.url);
const load=async name=>JSON.parse(await readFile(file(name),'utf8'));
const checkedAt='2026-12-13';
const root='https://yandex.ru/dev/games/doc/ru/';
const sources={requirements:'concepts/requirements',draft:'console/add-new-game/draft',sdk:'sdk/sdk-about',moderation:'concepts/moderation'};

// Only direct matches. Do not propagate a child's coverage to its parent or vice versa.
// A link to a rule is evidence of a measurement, never evidence that a game passed.
const links={
  '1.1':'sdk.ready sdk.init_order html.sdk_url',
  '1.2':'js.external_auth behavior.signin context.login',
  '1.2.2':'behavior.signin behavior.storage',
  '1.3':'behavior.audio context.audio',
  '1.6':'publication.platforms behavior.rotation',
  '1.7':'html.external_resource audit.network',
  '1.8':'layout.covered vision.ocr vision.missing vision.contrast scene.hit_area explore.response',
  '1.9':'js.storage_reset behavior.storage context.storage',
  '1.10':'behavior.rotation canvas.aspect',
  '1.10.1':'layout.clipped canvas.clipped canvas.text_clipped behavior.rotation',
  '1.10.2':'layout.scroll',
  '1.10.3':'layout.covered canvas.overlay',
  '1.14':'resource.http resource.transport js.uncaught js.unhandled_rejection canvas.hidden canvas.blank webgl.init webgl.context_lost audit.webgl_guard context.webgl explore.response path.discovery path.replay path.visual',
  '1.19':'sdk.init_order sdk.ready html.sdk_url',
  '1.19.1':'sdk.init_order sdk.ready html.sdk_url',
  '1.19.2':'sdk.ready',
  '1.19.3':'behavior.pause behavior.ads',
  '1.21':'archive.size',
  '1.22':'archive.name archive.root_index',
  '2.2':'publication.howto',
  '2.7':'publication.rating',
  '2.14':'behavior.language',
  '4.7':'behavior.ads context.ads',
  '5.1':'publication.similarity publication.quality',
  '5.1.1':'publication.similarity',
  '5.1.1.2':'publication.similarity publication.duplicates',
  '5.1.1.3':'publication.similarity publication.motion',
  '5.2':'publication.title publication.about publication.howto publication.locales publication.catalog publication.platforms publication.files archive.root_index',
  '5.3':'publication.title publication.about publication.howto publication.seo publication.short publication.case publication.catalog publication.decode publication.icon publication.cover publication.showcase publication.screens publication.video',
  '5.9':'publication.quality',
  '5.11':'publication.wording',
  '6.4':'js.uncaught js.unhandled_rejection resource.http',
  '8.2':'publication.language publication.wording',
  '8.2.2':'publication.wording',
  '8.2.3':'publication.locales publication.language behavior.language',
  '8.3':'publication.quality publication.motion',
  '8.3.1':'publication.quality publication.motion publication.decode',
  '8.3.2':'publication.similarity',
  '8.4':'code.external_link audit.network publication.wording publication.ocr',
  '8.4.2':'code.external_link publication.wording publication.ocr',
  '8.4.4':'code.external_link audit.network context.redirect',
  D02:'archive.root_index archive.name archive.size archive.invalid',
  D04:'publication.platforms',D05:'publication.platforms publication.screens',D06:'publication.locales publication.language',
  D08:'publication.rating',D09:'publication.catalog',D10:'publication.catalog',D11:'publication.catalog',
  D15:'publication.title publication.case publication.wording',D16:'publication.locales publication.title',
  D18:'publication.seo',D19:'publication.about',D20:'publication.short',D21:'publication.howto',
  D22:'publication.icon publication.files publication.decode',
  D24:'publication.cover publication.files publication.decode',
  D25:'publication.showcase publication.files publication.decode',
  D26:'publication.video publication.decode',D27:'publication.video publication.files publication.decode',
  D29:'publication.platforms publication.screens publication.files publication.decode',D30:'publication.screens',
  D33:'publication.locales publication.language',
  S01:'sdk.ready html.sdk_url',S02:'html.sdk_url',S04:'sdk.init_order sdk.ready',S07:'sdk.init_order'
};
const full=new Set(['1.21','1.22','D22','D24','D25']);
const pilots={'3.7':'Пилот T-Decision на размеченных фразах и изображениях. В проверку загружаемых игр этот опыт не входит.'};
const separate={
  'security.clamav':'Проверка перед запуском игры',
  'html.duplicate_id':'Качество HTML',
  'js.dynamic_code':'Динамическое выполнение кода',
  'audit.semgrep':'Ручной разбор потенциально опасного кода',
  'audit.retire':'Оценка зависимостей',
  'publication.manifest':'Формат второго ZIP, принятый в GameCheck'
};

const guidance={
  '1.1':'Убедитесь, что игра действительно работает с SDK в черновике. Одного тега script недостаточно.',
  '1.2':'Попробуйте начать и продолжить игру без стороннего входа. Проверьте недоступные автоматике ветки.',
  '1.2.1':'Убедитесь, что диалог открывается по осознанному действию, а преимущества входа понятны.',
  '1.2.2':'Начните гостем, заработайте прогресс и повторите вход. Сравните результат и доступность игры.',
  '1.3':'Послушайте звук после сворачивания. Активный аудиоконтекст может быть беззвучным.',
  '1.4':'Сверьте путь оплаты и способ получения товара во всех магазинах игры.',
  '1.6':'Сверьте каждую выбранную платформу с реальным устройством. Стенд даёт два размера окна Chromium.',
  '1.6.1.1':'Убедитесь, что поле занимает доступный экран в оболочке платформы.',
  '1.6.1.2':'Откройте ввод на телефоне и проверьте появление и закрытие клавиатуры.',
  '1.6.1.5':'Пройдите основные действия жестами на сенсорном экране.',
  '1.6.1.6':'Проверьте отображение системного медиаплеера на телефоне.',
  '1.6.1.7':'Проверьте, появляется ли сообщение о WebGL при открытии на телефоне. Ошибка создания контекста сама по себе этого не показывает.',
  '1.6.1.8':'Проверьте выделение текста и контекстное меню при удержании пальца.',
  '1.6.2.1':'Проверьте, доходит ли активное поле до края по одной из осей с учётом баннеров.',
  '1.6.2.2':'Измерьте активное поле без фона. Длинная сторона должна быть не больше двух коротких.',
  '1.6.2.4':'Пройдите игру мышью и клавиатурой, проверьте разные раскладки.',
  '1.6.2.5':'Проверьте поведение системного медиаплеера в браузерах.',
  '1.6.2.6':'Сверьте управление с системными сочетаниями клавиш.',
  '1.6.2.7':'Попробуйте выделить текст или вызвать меню на поле игры.',
  '1.6.3.1':'Проверьте полноэкранный режим на Android TV.',
  '1.6.3.2':'Пройдите основные действия стрелками пульта.',
  '1.6.3.3':'Проверьте навигацию кнопками Back и OK.',
  '1.6.3.4':'Проверьте доступность покупок на всех экранах телевизора.',
  '1.6.3.5':'Просмотрите меню и предложения других игр на телевизоре.',
  '1.7':'Сверьте адреса с games.s3.yandex.net и способом размещения. Проверьте также динамические адреса.',
  '1.8':'Проверьте доступность действий на разных устройствах. Распознанная надпись может оказаться декором.',
  '1.9':'Заработайте прогресс, проверьте сохранённое состояние после поворота и обновления. Изменение значения ключа не всегда означает потерю достижения.',
  '1.10':'Оцените игру в других состояниях и на устройствах с иной геометрией.',
  '1.10.1':'Проверьте недоступные автоматике состояния Canvas и WebGL.',
  '1.10.2':'Отличайте прокрутку страницы от прокрутки внутри игры. Проверьте жест обновления на телефоне.',
  '1.10.3':'Проверьте каждый слой интерфейса. Намеренные перекрытия допустимы.',
  '1.11':'Сопоставьте флаг в консоли с фактическим способом сохранения.',
  '1.12':'Сверьте способ монетизации и комментарии разработчика в форме.',
  '1.13.1':'Проверьте повторную обработку и потребление тестовой покупки.',
  '1.13.2':'Проверьте валюты и их отображение в разных регионах.',
  '1.13.3':'Сравните покупки в двух сессиях одного тестового аккаунта.',
  '1.13.4':'Сверьте цену в игре и каталоге SDK.',
  '1.13.5':'Сопоставьте обещания в описании и выданный товар.',
  '1.13.6':'Сверьте доступные товары с перечнем в консоли.',
  '1.14':'Повторите действия из отчёта и проверьте другие ветки. Сетевой сбой не устанавливает причину сам по себе.',
  '1.15':'Проверьте меню, переходы, заглушки и достижимость финальных состояний.',
  '1.18':'Воспроизведите запуск на разных разрешённых адресах.',
  '1.19':'Сравните журнал событий с настоящим черновиком. Адаптер покрывает ограниченный сценарий.',
  '1.19.1':'Сверьте способ инициализации в черновике и успешное разрешение Promise.',
  '1.19.2':'Сопоставьте момент ready с доступностью игры. Таймаут оставляет вопрос открытым.',
  '1.19.3':'Сверьте начало и конец каждого игрового отрезка с GameplayAPI.',
  '1.19.4':'Проверьте обработку game_api_pause и game_api_resume в оболочке платформы. Имитация скрытия вкладки охватывает другой случай.',
  '1.20':'Локальный запуск использует один Chromium. Проверьте все заявленные окружения.',
  '1.20.1':'Запустите игру в каждом целевом браузере и приложении.',
  '1.20.2':'Проверьте заявленные настольные ОС.',
  '1.20.3':'Проверьте реальные Android и iOS.',
  '1.20.4':'Проверьте устройство Android TV.',
  '1.21':'Предел стенда — 100 000 000 байт. Для неполной распаковки смотрите статус в отчёте.',
  '1.22':'В поддерживаемом ZIP проверяются корневой index.html и имена всех записей. Стенд дополнительно ограничивает кириллицу и пробельные символы шире русских букв и пробела.',
  '1.23':'Определите, генерируется ли контент в самой игре во время взаимодействия с игроком.',
  '1.24':'Сопоставьте прошлую и новую концепции игры. Разница файлов этого не устанавливает.',
  '2.1':'Оцените общее качество прохождения и удобство.',
  '2.2':'Проверьте, объясняет ли инструкция все действия. Она может быть в самой игре.',
  '2.3':'Сравните реальную механику и заявленный жанр.',
  '2.4':'Подтвердите, какой критерий игровой механики выполняется.',
  '2.7':'Проверяется лишь допустимость значения в карточке. Возрастной категории должно соответствовать всё содержание.',
  '2.8':'Оцените нарастание сложности и понятность сюжета или сеттинга.',
  '2.9':'Замерьте время прохождения и оцените мотивацию играть повторно.',
  '2.13':'Посмотрите динамику рейтинга в каталоге и применимые исключения.',
  '2.14':'Смените язык платформы и сравните несколько экранов без ручного переключения.',
  '3.4.2':'Оцените контекст эзотерических тем и их роль в игре.',
  '3.4.3':'Просмотрите сцены с участием детей, пожилых людей и животных.',
  '3.4.4':'Оцените контекст политических высказываний и образов.',
  '3.4.5':'Проверьте религиозные мотивы, символику и высказывания.',
  '3.4.6':'Проверьте, присутствуют ли прогнозы состояния здоровья.',
  '3.5':'Проверьте права на каждый материал и условия лицензий.',
  '3.6':'Сравните игру с каталогом и предыдущими публикациями.',
  '3.7':'Отличайте внутриигровые бонусы от материальных ценностей. Подтвердите обещания в контексте.',
  '3.9':'Проверьте источник видео и переходы из интерфейса плеера.',
  '4.1':'Проверьте источник каждого рекламного размещения, в том числе статичного.',
  '4.2':'Сравните состояние до и после перехода по рекламе.',
  '4.3':'Проверьте ориентацию реального рекламного блока.',
  '4.4':'Сверьте каждый показ рекламы с моментом логической паузы.',
  '4.5':'Проверьте, есть ли выбор, и выдаётся ли награда после просмотра.',
  '4.5.1':'Убедитесь, что игрок заранее понимает условия просмотра и награду.',
  '4.5.2':'Попробуйте пройти основной цикл без просмотра рекламы.',
  '4.6.1':'Проверьте типы дополнительных рекламных блоков.',
  '4.6.2':'Проверьте, есть ли в проекте собственные RTB-баннеры.',
  '4.6.3':'Оцените, изменяются ли блоки и есть ли их имитации.',
  '4.7':'Проверьте звук и реальную остановку игрового времени во время показа. События GameplayAPI дают лишь косвенный признак.',
  '5.1':'Сверьте весь комплект с черновиком и фактическим игровым процессом.',
  '5.1.1':'Сравните материалы с реальными игровыми сценами на обеих платформах.',
  '5.1.1.1':'Проверьте происхождение промо и повторное использование в других играх.',
  '5.1.1.2':'Проверьте долю геймплея на снимке и допустимые исключения. dHash измеряет сходство, а не площадь.',
  '5.1.1.3':'Измерьте долю времени геймплея в полном ролике. Сравнение первого кадра и поиск пауз её не определяют.',
  '5.1.2':'Сравните обещания в промо с механикой игры.',
  '5.1.3':'Сверьте название в игре и на каждом материале для всех локализаций.',
  '5.2':'Проверьте в консоли остальные поля, включая версию. Для изображений используется один набор на все языки.',
  '5.3':'Сверьте стандарты каждого заполненного поля с актуальной формой в консоли.',
  '5.4':'Сопоставьте смысл тегов с игрой. Длина списка проверяется отдельно.',
  '5.6':'Проверьте, не взята ли иконка или обложка из снимка игры.',
  '5.9':'Установите происхождение тёмных полей на всех материалах. Чёрный фон может быть элементом игры.',
  '5.11':'Проверьте повторяющиеся символы и одинаковые тексты в разных полях. Поиск повторов слов ограничен.',
  '5.12':'Проверьте название в каталоге для каждого выбранного языка.',
  '6.4':'Проверьте и сообщения консоли, включая ошибки без исключений.',
  '8.1':'Проверьте все типы объектов, включая магазин, рекламные материалы и игру.',
  '8.2':'Проверьте все языковые версии и тексты в игре.',
  '8.2.1':'Проверьте язык текстов, в том числе орфографию и пунктуацию.',
  '8.2.2':'Сопоставьте описания с игровым процессом, оцените найденные обещания в контексте.',
  '8.2.3':'Проверьте переводы на разных этапах игры и текст внутри графики.',
  '8.2.4':'Проверьте лексику во всех локализациях.',
  '8.2.5':'Просмотрите текстовые отсылки к материалам, ограниченным платформой.',
  '8.3':'Вручную проверьте содержание медиа, права и остальные визуальные требования.',
  '8.3.1':'Просмотрите материалы в полном разрешении. Выборочная проверка может пропустить краткий дефект.',
  '8.3.2':'Сверьте изображения, ролики и иллюстрации товаров с реальным содержанием.',
  '8.3.3':'Проверьте рамки и скругления на исходных файлах.',
  '8.3.4':'Просмотрите системные элементы интерфейса на всех материалах и проверьте исключения.',
  '8.3.5':'Оцените уместность изображений и соблюдение ограничений платформы.',
  '8.3.6':'Проверьте пригодность публичного промо для всех возрастов.',
  '8.3.7':'Сверьте остальные ограничения на медиаматериалы.',
  '8.4':'Проверьте назначение ссылок, условия переходов и исключения.',
  '8.4.1':'Проверьте момент перехода в другие игры автора и понятность кнопки.',
  '8.4.2':'Оцените назначение внешнего адреса и исключения. Запрос к серверу не всегда означает переход игрока.',
  '8.4.3':'Проверьте доступность сообщества и соответствие всем подпунктам.',
  '8.4.3.1':'Сверьте тему сообщества с опубликованными играми автора.',
  '8.4.3.2':'Сверьте полное название сообщества с требованием платформы.',
  '8.4.3.3':'Просмотрите публикации в сообществе и внешние ссылки.',
  '8.4.4':'Различайте автоматическую навигацию, осознанный переход и текстовую рекомендацию.',
  D02:'Размер и имена проверяются для одного локального архива. Операции в консоли остаются автору.',
  D04:'Проверьте все заявленные устройства. В локальной карточке поддержаны desktop и mobile.',
  D05:'Стенд поддерживает portrait и landscape. Остальные варианты сверьте в черновике.',
  D15:'Сверьте уникальность и смысл названия в каталоге.',
  D19:'Проверьте, насколько полно и точно описание передаёт содержание игры.',
  D21:'Сверьте описание управления с реальными действиями.',
  D22:'Для этого поля охвачены формат и разрешение. Содержание иконки проверьте отдельно.',
  D24:'Для этого поля охвачены формат и разрешение. Содержание обложки проверьте отдельно.',
  D25:'Для этого необязательного поля охвачены формат и разрешение, если файл приложен.',
  S03:'Для локального запуска доступен профиль SDK Dev. Реальную интеграцию проверьте в черновике.',
  S07:'Установите причину ReferenceError. Стенд различает только наблюдаемые случаи порядка загрузки.'
};

const compare=(a,b)=>a.localeCompare(b,'en',{numeric:true});
export async function build(){
  const input=await load('docs/requirements-matrix.json');
  const ref=await load('docs/requirements-coverage.json');
  const all=input.rows.map(r=>r.id);
  if(new Set(all).size!==all.length)throw Error('Повторяются номера пунктов');
  const numbered=input.rows.filter(r=>r.section==='requirements'&&r.kind!=='obsolete-section').map(r=>r.id);
  if(numbered.sort(compare).join()!==[...ref.sourceNumberedIds].sort(compare).join())throw Error('Нужно сверить номера требований');
  for(const id of [...Object.keys(links),...full,...Object.keys(pilots),...Object.keys(guidance)])
    if(!all.includes(id))throw Error('Нет пункта '+id);
  const mapped=new Set();
  const rows=input.rows.map(({id,topic,kind,source,section,limit})=>{
    if(source!==root+sources[section])throw Error('Источник '+id);
    const rules=links[id]?.split(' ')||[];
    for(const key of rules){
      if(!registry[key])throw Error('Нет правила '+key+' в '+id);
      mapped.add(key);
    }
    const category=kind.startsWith('obsolete')?'obsolete':kind==='group'?'group':kind==='recommendation'?'tip':
      section==='moderation'?'process':pilots[id]?'lab':full.has(id)?'full':rules.length?'partial':'manual';
    const note=guidance[id]||(category==='group'?'Смотрите подпункты группы.':
      category==='obsolete'?'Историческая запись. В статистику действующих требований не входит.':limit.replace(/; /g,'. ').replace(/: /g,' — '));
    return {id,topic,kind,section,source,rules,category,note,pilot:pilots[id]};
  });
  rows.sort((a,b)=>Object.keys(sources).indexOf(a.section)-Object.keys(sources).indexOf(b.section)||compare(a.id,b.id));
  const rules=Object.values(registry).map(({id,version,title,source,method,review,rule})=>{
    if(rule&&!rows.some(row=>row.id===rule&&row.rules.includes(id)))throw Error('Проверьте привязку '+id+' → '+rule);
    if(!mapped.has(id)&&!separate[id])throw Error('Для нового правила '+id+' укажите пункт или обоснование в scripts/coverage.mjs');
    return {id,version,title,source,method,review,standalone:separate[id]};
  });
  for(const id in separate)if(!registry[id]||mapped.has(id))throw Error('Пересмотрите отдельную проверку '+id);
  const count=key=>rows.filter(r=>r.kind==='requirement'&&(!key||r.category===key)).length;
  const stats={rows:rows.length,numbered:numbered.length,active:count(),full:count('full'),partial:count('partial'),
    lab:count('lab'),manual:count('manual'),rules:rules.length,mapped:mapped.size};
  return {checkedAt,revision:ref.sourceRevision,stats,rules,rows};
}
export function embed(html,data){
  // Inert JSON makes the page portable without fetch(), including file:// and the server CSP.
  const marker=/(<script type="application\/json" id="snapshot">)[\s\S]*?(<\/script>)/;
  if(!marker.test(html))throw Error('Нет места для снимка в coverage.html');
  return html.replace(marker,(_,start,end)=>start+JSON.stringify(data).replaceAll('<','\\u003c')+end);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const data=await build();
  const html=file('public/coverage.html');
  await writeFile(html,embed(await readFile(html,'utf8'),data));
  await writeFile(file('public/coverage.json'),JSON.stringify(data,null,2)+'\n');
  console.log(data.stats);
}
