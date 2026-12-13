import {contextRules} from './context.ts';
import {publicationRules} from './publication-rules.ts';
import {pathRules} from './path-rules.ts';
import {behaviorRules} from './deep-rules.ts';
import {exploreRules} from './explore-rules.ts';
import type {Group} from './model.ts';
import {buildEngine} from './engine.ts';
import {gateRules} from './gate-rules.ts';
import {codeRules} from './code-rules.ts';
import {browserRules} from './browser-rules.ts';
import {domRules} from './dom-rules.ts';
import {graphicsDefinitions} from './graphics-rules.ts';

export const summaries:Record<Group,[string,string,string]>={
  zip:['Имена, объём распаковки и входная страница','ZIP','Проверьте корневой index.html, размер и имена файлов в сборке.'],
  resources:['HTTP-ответы и ошибки соединения','Запросы страницы','Проверьте адреса ресурсов и доступность зависимостей.'],
  js:['Исключения и необработанные отклонения Promise','Консоль браузера','Сверьте стек с кодом и повторите то же действие.'],
  sdk:['Подключение, инициализация и Game Ready','/sdk.js','Проверьте порядок загрузки SDK, init и LoadingAPI.ready().']
};

export const engine=buildEngine([...gateRules,...browserRules,...codeRules,...domRules,...graphicsDefinitions,...exploreRules,...behaviorRules,...pathRules,...publicationRules,...contextRules]);
export const registry=engine.registry;
