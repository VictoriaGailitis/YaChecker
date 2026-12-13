import {defineRule,type Finding} from './engine.ts';
import {distance,isVideo,object,type Manifest,type Media,type Publication} from './publication.ts';
type Check=(key:string,ok:boolean,detail:string,location?:string)=>void;
type Test=(p:Publication,m:Manifest,test:Check)=>void;
function limitation(id:string,p:Publication){
  const reasons=new Set<string>();
  for(const a of p.media){
    const video=isVideo(a.role),screen=a.role==='desktop'||a.role==='mobile';
    if(!(id==='decode'||id==='ocr'||id===a.role||id==='quality'&&!video||
      (id==='motion'&&video)||(['screens','duplicates'].includes(id)&&screen)||
      (id==='similarity'&&(screen||video))||(id==='video'&&video)))continue;
    const reason=a.unavailable||(id!=='decode'&&a.error)||
      (['motion','ocr','similarity'].includes(id)&&a.video?.sampleError)||
      (id==='ocr'&&a.ocrError)||(id==='similarity'&&a.visual&&a.visual.distance===undefined&&'Нет сопоставимого кадра игры');
    if(reason)reasons.add(a.slot+' · '+reason);
  }
  return [...reasons].join(', ')||undefined;
}
function rule(id:string,title:string,method:string,fix:string,run:Test,review=false){
  return defineRule<'publication'>({id:'publication.'+id,group:'publication',source:'publication',version:1,review,
    title,method,fix,verify:'Проверьте комплект той же локализации и повторно приложите его к билду.',
    evaluate:p=>{
      if(!p.manifest&&id!=='manifest')return {state:'skipped',reason:p.reason||'Не прочитан metadata.json'};
      const hits:Finding[]=[],tested:string[]=[];
      run(p,p.manifest||{},(key,ok,detail,location)=>{
        tested.push(key);
        if(!ok)hits.push({target:key,location:location||'metadata.json · '+key,evidence:detail.slice(0,650)});
      });
      const reason=limitation(id,p);
      if(reason)return {tested,hits,reason,state:'interrupted'};
      if(!tested.length)return {state:'skipped',reason:p.reason||'Нет применимых данных'};
      return {tested,hits};
    }});
}
const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(x=>typeof x==='string'&&!!x.trim());
const langs=(m:Manifest)=>strings(m.languages)?[...new Set(m.languages)].filter(x=>/^[a-z]{2,3}(-[a-zA-Z]{2,4})?$/.test(x)).slice(0,12):[];
function texts(m:Manifest,fn:(key:string,data:Record<string,unknown>,lang:string)=>void){
  for(const lang of langs(m)){
    const text=object(m.texts)?m.texts[lang]:undefined;
    if(object(text))fn('texts.'+lang+'.',text,lang);
  }
}
const fields=[
  ['title','Название',1,50,true],['about','Об игре',100,1000,true],['howTo','Как играть',100,1000,true],
  ['seo','Описание для SEO',50,160,false],['short','Короткое описание',1,70,false]
] as const;
const link=/(?:https?:\/\/|www\.|t\.me\/|vk\.com\/|[\w.+-]+@[\w.-]+\.[a-z]{2,})[^\s]{0,90}/i;
const location=(m:Media)=>m.file?m.file.slice(0,230)+' · '+m.slot:'metadata.json · assets.'+m.slot;
const screens=(p:Publication)=>p.media.filter(m=>m.role==='mobile'||m.role==='desktop');
const images=(p:Publication)=>p.media.filter(m=>!isVideo(m.role)&&m.visual);
export const publicationRules=[
  rule('manifest','Не удалось прочитать комплект','Разбор ZIP и объекта metadata.json.','Положите корректный metadata.json в корень второго архива.',(p,m,test)=>{
    if(p.manifest||p.error)test('metadata.json',!!p.manifest,p.error||'');
  }),
  rule('rating','Возрастная маркировка','Проверка выбранного значения без оценки содержания.','Выберите 0+, 6+, 12+, 16+ или 18+ по содержанию игры.',(p,m,test)=>
    test('rating',typeof m.rating==='string'&&['0+','6+','12+','16+','18+'].includes(m.rating),'Получено '+JSON.stringify(m.rating??null)+' · допустимы 0+, 6+, 12+, 16+, 18+')),
  rule('catalog','Категории, теги и ключевые слова','Число категорий и тегов, регистр и длина ключевых слов.','Укажите 1–2 категории, до 20 тегов и до 100 символов ключевых слов строчными буквами через запятую.',(p,m,test)=>{
    test('categories',strings(m.categories)&&m.categories.length>=1&&m.categories.length<=2,'Категорий · '+(Array.isArray(m.categories)?m.categories.length:'нет списка')+' · требуется 1–2');
    test('tags',m.tags===undefined||strings(m.tags)&&m.tags.length<=20,'Нужен список до 20 тегов · '+(Array.isArray(m.tags)?m.tags.length:'неверный формат'));
    const k=m.keywords;
    test('keywords',k===undefined||typeof k==='string'&&Array.from(k).length<=100&&k===k.toLowerCase()&&!/[;|]/.test(k),'Ключевые слова · '+JSON.stringify(k??null));
  }),
  rule('locales','Языки и локализации','Сопоставление languages и texts.','Задайте список кодов языков без повторов и добавьте блок текста для каждого.',(p,m,test)=>{
    const languages=langs(m);
    test('languages',!!languages.length&&strings(m.languages)&&languages.length===m.languages.length,'Нужны коды языков, например ["ru","en"]. Лимит прототипа — 12.');
    for(const lang of languages)test('texts.'+lang,object(m.texts)&&object(m.texts[lang]),'Нет локализации '+lang);
  }),
  ...fields.map(([key,label,min,max,required])=>rule(key.toLowerCase(),'Длина поля «'+label+'»',
    'Считаем символы с пробелами · '+min+'–'+max+'.','Заполните поле «'+label+'» в пределах '+min+'–'+max+' символов.'+(required?'':' Необязательное поле можно убрать.'),(p,m,test)=>{
      texts(m,(prefix,data)=>{
        const value=data[key],len=typeof value==='string'?[...value].length:0;
        test(prefix+key,!required&&(value===undefined||value==='')||typeof value==='string'&&!!value.trim()&&len>=min&&len<=max,
          label+' · '+len+' символов, требуется '+min+'–'+max+(required?'':' при заполнении'));
      });
    })),
  rule('case','Регистр названия','Проверяем первую букву и сплошные прописные.','Начните с прописной буквы и уберите сплошной верхний регистр.',(p,m,test)=>{
    texts(m,(prefix,data)=>{
      if(typeof data.title!=='string'||!data.title)return;
      const letters=data.title.match(/[\p{Lu}\p{Ll}]/gu)||[];
      test(prefix+'title',!letters.length||!/\p{Ll}/u.test(letters[0]!)&&(letters.length<2||/\p{Ll}/u.test(data.title)),'Название · '+data.title);
    });
  }),
  rule('wording','Ссылки и формулировки в описании','Ищем ссылки, контакты, повторы и рекламные обещания в названии.','Сверьте найденный фрагмент с требованиями к описанию.',(p,m,test)=>{
    texts(m,(prefix,data)=>{for(const [key] of fields){
      const t=data[key];if(typeof t!=='string')continue;
      const hit=t.match(link)||t.match(/([\p{L}]{3,})(?:[\s,]+\1){2}/iu)||(key==='title'?t.match(/(?:^|\s)(free|top|best|бесплатн[а-я]*)(?=\s|$)/i):null);
      test(prefix+key,!hit,'Фрагмент · '+hit?.[0]);
    }});
  },true),
  rule('language','Язык описания','Сравнение доли кириллицы и латиницы в ru и en.','Проверьте перевод блока и код языка.',(p,m,test)=>{
    texts(m,(prefix,data,lang)=>{
      if(!['ru','en'].includes(lang))return;
      const t=[data.about,data.howTo].filter(t=>typeof t==='string').join(' ');
      const ru=t.match(/[а-яё]/gi)?.length||0,en=t.match(/[a-z]/gi)?.length||0;
      if(ru+en>=60)test(prefix+'language',(lang==='ru'?ru:en)>=(ru+en)*.2,'Объявлен '+lang+' · кириллица '+ru+', латиница '+en);
    });
  },true),
  rule('platforms','Платформы и скриншоты','Проверяем тип устройства, ориентацию и число снимков.','Для каждой заявленной платформы приложите минимум два снимка. Для мобильной задайте portrait или landscape.',(p,m,test)=>{
    const a=object(m.assets)?m.assets:{};
    const platforms=strings(m.platforms)?m.platforms:[];
    test('platforms',!!platforms.length&&platforms.every(x=>['desktop','mobile'].includes(x)),'Выберите desktop и/или mobile');
    for(const platform of ['desktop','mobile'])if(platforms.includes(platform)){
      const list=a[platform];
      test('assets.'+platform,strings(list)&&list.length>=2,'Снимков · '+(Array.isArray(list)?list.length:0)+' · минимум 2');
      if(platform==='mobile')test('orientation',m.orientation==='landscape'||m.orientation==='portrait','Нет мобильной ориентации portrait или landscape');
    }
  }),
  rule('files','Материал не найден','Точное сопоставление путей из assets с содержимым ZIP.','Приложите иконку, обложку и горизонтальное видео. Сверьте регистр имён и пути.',(p,m,test)=>{
    test('assets',object(m.assets),'Не найден объект assets');
    for(const a of p.media)test(a.slot,!a.missing,'Нет файла '+(a.file||'для '+a.slot),location(a));
  }),
  rule('decode','Файл не читается','Проверка структуры и декодирования изображения или MP4.','Повторно экспортируйте материал из исходника в нужном формате.',(p,m,test)=>{
    for(const a of p.media)if(!a.missing&&!a.unavailable)test(a.slot,!a.error,a.error||'',location(a));
  }),
  ...(['icon','cover','showcase'] as const).map((role,i)=>{
    const [w,h]=[[512,512],[800,470],[1560,520]][i];
    const expected=(i===2?'PNG/JPEG':'PNG')+' '+w+' × '+h;
    return rule(role,['Иконка','Обложка','Обложка для витрины'][i]+' · формат и размер','Проверка пикселей и формата по содержимому.','Экспортируйте '+expected+'.',(p,m,test)=>{
      for(const a of images(p))if(a.role===role)test(a.slot,a.width===w&&a.height===h&&(a.format==='png'||i===2&&a.format==='jpeg'),
        a.format+' '+a.width+' × '+a.height+' · требуется '+expected,location(a));
    });
  }),
  rule('screens','Параметры скриншота','Формат, ориентация, пропорции и разрешение.','Нужен JPEG или 24-битный PNG, длинная сторона 1280–2560 пикселей, точная пропорция 16:9 или 9:16.',(p,m,test)=>{
    for(const a of screens(p))if(a.visual){
      const portrait=a.role==='mobile'&&m.orientation==='portrait';
      const w=a.width!,h=a.height!,size=Math.max(w,h);
      test(a.slot,size>=1280&&size<=2560&&(portrait?w*16===h*9:w*9===h*16)&&(a.format==='jpeg'||!!a.rgb),
        a.format+(a.format==='png'&&!a.rgb?' не RGB24':'')+' '+w+' × '+h+' · ожидается '+(portrait?'9:16':'16:9'),location(a));
    }
  }),
  rule('duplicates','Похожие скриншоты','SHA-256 и расстояние между 64-битными dHash одной платформы.','Проверьте, показывают ли снимки разные моменты игры.',(p,m,test)=>{
    const list=screens(p).filter(a=>a.visual);
    for(const [i,a] of list.entries()){
      const prev=list.slice(0,i).filter(b=>a.role===b.role);
      if(!prev.length)continue;
      const b=prev.find(b=>a.hash===b.hash||distance(a.visual!.bits,b.visual!.bits)<=3);
      test(a.slot,!b,b?(a.hash===b.hash?'Совпадает SHA-256':'Похожий кадр, dHash ≤ 3')+' · '+b.file:'',location(a));
    }
  },true),
  rule('quality','Резкость и чёрные полосы','Перепад яркости и тёмные края на уменьшенном изображении.','Проверьте резкость и отсутствие пустых рамок в оригинале.',(p,m,test)=>{
    for(const a of images(p))test(a.slot,!a.visual!.bars&&a.visual!.edges>=1.2,'Градиент '+a.visual!.edges+', тёмные края · '+(a.visual!.bars?'да':'нет'),location(a));
  },true),
  rule('video','Видео геймплея','FFprobe проверяет реальный контейнер, разрешение, длительность и размер.','Для MP4 нужна высота от 400 px, до 28 с и 100 МБ, пропорции по назначению.',(p,m,test)=>{
    for(const a of p.media)if(a.video){
      const vertical=a.role==='verticalVideo';
      test(a.slot,a.format==='mp4'&&a.height!>=400&&a.bytes!<=1e8&&a.video.duration<=28&&
        (vertical?a.width!*16===a.height!*9:a.width!*9===a.height!*16),
        a.width+' × '+a.height+' · '+a.video.duration+' с · '+a.bytes+' байт · требуется '+(vertical?'9:16':'16:9'),location(a));
    }
  }),
  rule('motion','Тёмные и неподвижные кадры','FFmpeg анализирует одну выборку в секунду.','Проверьте ролик на паузы и чёрный экран. Статичное меню допустимо.',(p,m,test)=>{
    for(const a of p.media)if(a.video&&!a.video.sampleError)test(a.slot,!a.video.black&&!a.video.frozen,
      [a.video.black?'Два тёмных кадра подряд':'',a.video.frozen?'Три почти одинаковых кадра подряд':''].filter(Boolean).join(', '),location(a));
  },true),
  rule('ocr','Контакты на изображении','Tesseract распознаёт текст на изображениях и первом кадре выборки видео.','Проверьте распознанную ссылку на оригинале.',(p,m,test)=>{
    for(const a of p.media)if(a.ocr!==undefined)test(a.slot,!link.test(a.ocr),'OCR · '+a.ocr,location(a));
  },true),
  rule('similarity','Сходство с кадром игры','Сравнение dHash с наблюдаемым кадром того же устройства.','Сравните с реальным игровым экраном вручную. В меню и во время игры кадры могут сильно отличаться.',(p,m,test)=>{
    for(const a of p.media)if(a.visual?.distance!==undefined)test(a.slot,a.visual.distance<32,
      'Отличаются '+a.visual.distance+' из 64 бит dHash. Другие экраны могли не попасть в наблюдение.',location(a));
  },true)
];
