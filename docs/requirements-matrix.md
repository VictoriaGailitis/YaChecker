# Матрица требований Яндекс Игр и реализация локального валидатора

Текущая приоритизация: [что проверять частично в MVP и что оставлять на потом](requirements-partial-mvp.md).

Дополнительное представление всех 215 строк: [технологии, что легко, что сложно и решение по MVP](requirements-feasibility.md).

Проверено 11 декабря 2026 года. На основной странице указана редакция от 27 октября 2026 года. Условия проекта: ноутбук с 8 ГБ RAM и встроенной AMD Radeon, без дообучения. Это техническая карта предлагаемых проверок, не результат запуска.

Реестр охватывает все **157 нумерованных пунктов** основной страницы, включая 15 родительских групп и 20 упраздненных пунктов, плюс упраздненный раздел 7. Дополнительно выделены 33 строки по черновику, 7 по SDK и 17 по процессу модерации: **215 строк**. Число строк не равно числу независимых обязательных тестов. Подпункты без собственного номера объединены в соответствующей строке; описательные элементы интерфейса не превращены в требования.

Формулировки в колонке «Тема» — короткий указатель, а не нормативная цитата. Технологии и этапы — наши проектные решения. Официальный текст, исключения и область применимости открываются по ссылке в каждой строке. Матрица относится к четырем указанным страницам; связанные пояснения использованы для уточнений, но не заявляется исчерпывающий охват всей документации/законодательства.

| Этап | Значение |
|---|---|
| M0 | Обязательный двухдневный MVP: структура, ресурсы, JS, наблюдения SDK |
| M+ | Недорогой дополнительный модуль после M0; не обещается целиком в те же два дня |
| P1 | Следующая итерация: детерминированные сценарии, метаданные, UI, аудио |
| P2 | Следующая итерация: эвристики и локальная T-Decision; результаты для проверки человеком |
| H | Ручная оценка, внешний источник или реальное устройство; ноутбук не покрывает полностью |
| X | Упразднено; не выполнять как действующее правило |

M+/P1/P2 не означают автоматический полный вердикт по пункту. Тип покрытия уточняется в последней колонке. Раздел 6 — рекомендации, они не должны давать блокирующее нарушение правил. «Неприменимо» сохраняется как applicability/reason, не добавляется четвертым публичным статусом: публичные статусы остаются passed/problem/inconclusive, а неприменимые случаи исключаются из знаменателя. Пропущенная проверка — inconclusive с причиной, а не passed.

Для любого запуска храним checkId, ruleId, evidence, scope, executionState и environment. Отсутствие наблюдения до таймаута не доказывает нарушение. ML-кандидаты не меняют детерминированный verdict без подтверждения. Сетевой запрос с ошибкой и пользовательская ссылка на внешнюю страницу — разные признаки.

По ZIP невозможно восстановить всю карточку. Для M+ нужен дополнительный локальный пакет: metadata.json (платформы, ориентации, локали, тексты, рейтинг, флаги, товары), promo/ (изображения/ролики), scenarios/ (шаги и контрольные состояния). Source maps и реестр лицензий опциональны. Эти данные декларируются автором и не считаются доказанными только из-за наличия файла.


## Пункты требований

| ID / источник | Тема | Тип | Этап | Предлагаемый механизм | Покрытие / ограничения |
|---|---|---|---|---|---|
| [1.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | SDK | requirement | M0 | Playwright: запрос скрипта, объект YaGames, наблюдатель вызовов | Частично: найденный script не доказывает интеграцию |
| [1.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/2) | Авторизация | requirement | P1 | Сценарий гостевого запуска; журнал auth-запросов и переходов | Только пройденные ветки; сторонний вход недопустим |
| [1.2.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/2) | Осознанный вход | requirement | P1 | Связать клик по кнопке с auth.openAuthDialog; DOM/OCR текста предложения | Смысл преимуществ проверяет человек |
| [1.2.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/2) | Гостевой прогресс | requirement | P1 | Новый BrowserContext, игра без входа, reload и сравнение состояния | Нужен сценарий и наблюдаемый прогресс |
| [1.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/3) | Звук вне игры | requirement | P1 | Реальный перевод вкладки в фон; HTMLMediaElement/WebAudio probes; при необходимости loopback-запись | Состояние AudioContext не доказывает тишину; учитывать допуск 2 с и исключения методики |
| [1.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Платежи | requirement | P1 | AST/DOM/сеть: поиск платежных путей; сценарии SDK getPayments/purchase | Сторонние покупки выявлять по подтвержденному действию |
| [1.5](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 4.1 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [1.6](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Заявленные устройства | group | P1 | Матрица manifest.platforms и выполненных сценариев | Родительская группа; покрытие устройств явно |
| [1.6.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Мобильные | group | P1 | Набор подпроверок mobile-профиля Playwright | Эмуляция не заменяет устройство |
| [1.6.1.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Полноэкранность | requirement | P1 | Скриншот и измерение игровой области; проверка в оболочке платформы | На ноутбуке только приближение |
| [1.6.1.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Клавиатура | requirement | H | Appium/ручная проверка физического Android/iOS после tap в input | Открытие системной клавиатуры не подтверждается desktop Chromium |
| [1.6.1.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 1.10 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [1.6.1.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [1.6.1.5](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Жесты | requirement | P1 | Touch-сценарий Playwright; список действий до завершения уровня | Полноту управления подтверждает прохождение |
| [1.6.1.6](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/6) | Системный плеер | requirement | P1 | DOM video/audio controls, media session; скриншоты и OS-проверка | Нативный UI мобильного браузера требует устройства |
| [1.6.1.7](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | WebGL-уведомление | requirement | M+ | Собирать dialog и DOM-текст на запуске; сохранять скриншот | Сообщение может зависеть от GPU и окружения |
| [1.6.1.8](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Лонгтап | requirement | P1 | Touch down/up, selectionchange/contextmenu; видео взаимодействия | Проверять в игровой области, затем на устройстве |
| [1.6.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Десктоп | group | P1 | Матрица desktop-сценариев | Родительская группа |
| [1.6.2.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/6/2/1) | Размер поля | requirement | P1 | boundingClientRect игровой поверхности и доступного viewport без sticky-области | Нужен селектор поля; декоративный фон не считать полем |
| [1.6.2.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Пропорции | requirement | P1 | Вычислить max(width,height)/min(width,height) для активного поля; сравнить с 2 | Сначала корректно выделить игровое поле |
| [1.6.2.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 1.10 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [1.6.2.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Мышь/клавиатура | requirement | P1 | Playwright mouse/keyboard; сценарий с разными раскладками | Наличие обработчика не доказывает играбельность |
| [1.6.2.5](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/6) | Системный плеер | requirement | P1 | DOM media + OS/UI-проверка в заявленных браузерах | Часть системных интерфейсов вне DOM |
| [1.6.2.6](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Сочетания клавиш | requirement | P1 | Acorn AST: key/code/modifiers; сопоставление со списком сочетаний ОС | Не нажимать опасные комбинации на пользовательском хосте |
| [1.6.2.7](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Выделение/меню | requirement | P1 | Правая кнопка и drag; getSelection/contextmenu + снимок | Проверяется игровая область |
| [1.6.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/6/3) | ТВ | group | H | Профиль Android TV, ADB/Appium и ручной сценарий | На одном ноутбуке полная проверка невозможна |
| [1.6.3.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/6/3) | Экран ТВ | requirement | H | Измерение поверхности и fullscreen на Android TV | Физическое устройство |
| [1.6.3.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/6/3) | Стрелки пульта | requirement | H | ADB input keyevent / Appium, прохождение стрелками | Ноутбучная эмуляция только подготовительная |
| [1.6.3.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/6/3) | Back/OK | requirement | H | Проверить действия Android TV Back/DPAD_CENTER | Сценарий реального ТВ |
| [1.6.3.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/6/3) | Покупки на ТВ | requirement | P1 | TV-профиль адаптера SDK; инспекция UI/вызовов purchase | Отсутствие покупки в одном сценарии не доказывает отсутствие во всей игре |
| [1.6.3.5](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/6/3) | Другие игры на ТВ | requirement | P1 | DOM/AST и перехват SDK-навигации в TV-профиле | Для Canvas нужен сценарий |
| [1.7](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Абсолютные URL | requirement | M+ | parse5 + Acorn + URL: inventory games.s3.yandex.net и подпути | Учитывать режим размещения; комментарий в коде не считать активным вызовом |
| [1.8](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Удобство элементов | requirement | P1 | Размеры, hit testing, целевые клики; скриншоты | Не вводить выдуманный официальный минимум в пикселях |
| [1.9](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/9) | Сохранения | requirement | P1 | Изменить счет/уровень, reload/rotation, сравнить состояние; журнал storage/SDK | Наличие localStorage не доказывает корректное сохранение |
| [1.10](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/10) | Адаптация экрана | group | P1 | Последовательный resize/orientation matrix | Родительская группа |
| [1.10.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/10) | Обрезание | requirement | P1 | DOM geometry, overflow/clip, скриншоты, селектор поверхности | Canvas-внутренности требуют адаптера/ручного просмотра |
| [1.10.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/10) | Прокрутка | requirement | M+ | scrollWidth/Height против clientWidth/Height; wheel/touch probes | Отличать собственный скролл игры; swipe-to-refresh требует устройства |
| [1.10.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/10) | Перекрытия | requirement | P1 | elementFromPoint, clipping, кликабельность и снимок | Пересечение bounding boxes само по себе не нарушение |
| [1.11](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Облачный флаг | requirement | P1 | Сопоставить вызовы Player.setData/setStats с metadata.json | Без карточки не удалось проверить |
| [1.12](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/12) | Монетизация | requirement | P1 | Сценарии рекламы/покупки + поле комментария разработчика | Официальное пояснение разрешает отказ от монетизации с явным комментарием |
| [1.13](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/13) | Инап-покупки | group | P1 | Набор подпроверок purchase-профиля | Без товаров неприменимость подтверждается метаданными |
| [1.13.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/13) | Консумирование | requirement | P1 | Мок purchase/consumePurchase и повторный запуск; журнал идентификаторов | Реальную серверную обработку проверять отдельно |
| [1.13.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/13) | Валюта SDK | requirement | P1 | Подставить разные mock-каталоги; проверить название и иконку валюты | Статическая строка в bundle не дает полного вывода |
| [1.13.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/13) | Синхронизация | requirement | H | Две независимые сессии одного тестового аккаунта; server state | Нужны backend/платформа, не только ZIP |
| [1.13.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/13) | Стоимость | requirement | P1 | Каталог товаров + DOM/OCR цены и валюты | Canvas/OCR — неполное наблюдение |
| [1.13.5](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/13) | Описание покупки | requirement | H | Сверка карточки товара с фактически выданным предметом | Ручная оценка характеристик и игрового эффекта |
| [1.13.6](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/13) | Каталог покупок | requirement | P1 | Diff product IDs/active status между экспортом Консоли и игровым UI | Нужен экспорт, доступ к Консоли не предполагается |
| [1.14](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/14) | Работоспособность | requirement | M0 | pageerror, error/unhandledrejection, response/requestfailed; таймлайн, crash/timeout | Частично: только выполненные действия; сетевой сбой не равен отказу модерации |
| [1.15](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/1/15) | Завершенность | requirement | P2 | DOM/OCR placeholder-текстов + сценарии основных кнопок | Эвристика; финальная оценка человеком |
| [1.16](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 4.6.3 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [1.17](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [1.18](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Независимость от URL | requirement | P1 | Два разрешенных локальных origin; AST location.host; сравнительный запуск | Не доказывает работу на всех доменах; SDK-ограничения отделять |
| [1.19](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Использование SDK | group | M0 | Агрегация наблюдений SDK-подпроверок | Частично, профиль адаптера подписан |
| [1.19.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Инициализация | requirement | M0 | Ранний наблюдатель YaGames.init: вызов, resolve/reject, время | При невозможности наблюдения — inconclusive |
| [1.19.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Game Ready | requirement | M0 | Наблюдать LoadingAPI.ready; в P1 сопоставить с готовностью известного UI | Отсутствие до таймаута не доказывает нарушение |
| [1.19.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Геймплейные события | requirement | P1 | Timeline GameplayAPI.start/stop и контрольных точек сценария | Требование условно: когда разметка используется |
| [1.19.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Пауза/возобновление | requirement | P1 | Отправить события адаптера; проверить состояние игры и звук | Требование условно; мок не доказывает интеграцию с платформой |
| [1.20](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Совместимость | group | P1 | Матрица заявленных браузеров/ОС и отчет покрытия | Родительская группа; MVP покрывает один Chromium |
| [1.20.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Браузеры | requirement | P1 | Последовательно Chromium/Firefox/WebKit; реальные Chrome/Яндекс/Opera/Safari отдельно | В списке Яндекс: Яндекс Браузер, Chrome, Firefox, Opera, Safari, мобильное приложение Яндекс; Playwright WebKit не равно Safari |
| [1.20.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Десктопные ОС | requirement | H | Ручной/CI device matrix по актуальным заявленным окружениям | В исходном списке Windows 8/10 и macOS 10.6+; матрица реальных ОС не эмулируется одной вкладкой |
| [1.20.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Мобильные ОС | requirement | H | Appium + реальные Android/iOS | В исходном списке Android 5.0+ и iOS 9.0+; desktop device descriptors недостаточно |
| [1.20.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Android TV | requirement | H | ADB/Appium и ТВ-профиль | Нужно внешнее устройство |
| [1.21](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Объем | requirement | M0 | Потоковый подсчет фактических байтов при распаковке | 100 МБ; явно зафиксировать единицы лимита в профиле |
| [1.22](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Архив | requirement | M0 | Проверить корневой index.html и все имена на пробелы/кириллицу | Отдельно проверять безопасность путей |
| [1.23](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Интерактивный AI | requirement | P2 | AST/сеть + сценарии свободного ввода; ручная классификация механики | Предварительно созданные AI-ассеты отделять от runtime AI |
| [1.24](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Концепция обновления | requirement | H | Сравнить предыдущий и новый билд: manifest, кадры, сценарии | Хеши подтверждают изменения, но не смену концепции |
| [2.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Качество | requirement | H | Ручной UX-чеклист и запись прохождения | Автоматический вердикт не обоснован |
| [2.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Инструкция | requirement | P1 | Проверить поле howToPlay и экран помощи; сверить действия сценария | Наличие текста не доказывает полноту |
| [2.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Жанр | requirement | P2 | Сравнить metadata.categories и наблюдения с помощью T-Decision; ручной просмотр | Нет гарантии по короткому запуску |
| [2.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/2/4) | Игровая механика | requirement | H | Ручной сценарий по официальным критериям; логи состояния | Клики и анимация не доказывают механику |
| [2.5](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 6 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [2.6](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 1.9 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [2.7](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/2/7) | Возраст | requirement | P2 | Признаки из DOM/OCR/кадров → T-Decision → policy JSON → список вопросов человеку | Не назначать окончательный рейтинг; отдельно профиль промо |
| [2.8](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Сложность/сеттинг | requirement | H | Ручное прохождение нескольких этапов | Одного smoke-сценария недостаточно |
| [2.9](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/2/9) | Длительность | requirement | H | Сценарий более 10 минут или оценка мотивации повторного прохождения | Не укладывается в короткий MVP-прогон |
| [2.10](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 8.2.3 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [2.11](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 1.8 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [2.12](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [2.13](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Рейтинг каталога | requirement | H | Внешние данные каталога и история по дням | Порог 30, окно 3 недели и льгота новым играм; ZIP этого не содержит |
| [2.14](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/2/14) | Автоязык | requirement | P1 | Моки environment.i18n.lang, сравнение DOM/OCR после запуска | navigator.language не заменяет язык SDK |
| [3.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 8 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [3.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 8 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [3.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 8 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [3.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Темы содержания | group | P2 | Агрегация найденных контентных сигналов | Отрицательный сигнал не доказывает отсутствие контента |
| [3.4.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 8 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [3.4.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Гадания/магия | requirement | P2 | T-Decision по тексту и промо + manifest покупок; ручная оценка | Нужны контекст и различение эзотерического сеттинга |
| [3.4.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Жестокость к детям, пожилым, животным | requirement | P2 | Отбор кадров; ограниченный visual decision эксперимент | Учет запрещенных объектов насилия; ручная оценка обязательна |
| [3.4.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Политика | requirement | P2 | Словарь имен/терминов + T-Decision по контексту | Сигнал для человека; словарное совпадение не вердикт |
| [3.4.5](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Религия | requirement | P2 | DOM/OCR + классификация контекста; галерея ассетов | Невидимые сцены не покрыты |
| [3.4.6](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Предсказания здоровья | requirement | P2 | Выделение высказываний и T-Decision по узкой рубрике | Сохранять цитируемый фрагмент как evidence |
| [3.5](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Права | requirement | H | Реестр ассетов и лицензий, декларация автора | Ни модель, ни хеш не устанавливают права; документы показывать внутри игры |
| [3.6](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/3/6) | Дубликаты | requirement | P2 | SHA-256/pHash и AST-сходство с локальным корпусом | Нет полного каталога; сходство не доказывает копирование |
| [3.7](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Реальные ценности | requirement | P2 | Текстовые признаки, формы вывода, сетевые переходы; ручная оценка | Не путать виртуальную валюту с реальными призами |
| [3.8](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 1.13.2 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [3.9](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Видеохостинг | requirement | P1 | DOM iframe/video, URL-парсер, переходы плеера | YouTube и внешняя навигация требуют отдельной находки |
| [4.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Рекламный источник | requirement | P1 | Сеть/AST, SDK adv hooks и инвентарь промо-ассетов | Статичная сторонняя реклама может не делать запросов |
| [4.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Возврат из рекламы | requirement | P1 | Снимок прогресса → mock ad open/close → сравнение | Мок покрывает логику; реальная реклама — отдельный профиль |
| [4.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Ориентация рекламы | requirement | P1 | Viewport matrix + кадры рекламного состояния | Реальные блоки проверяются на платформе |
| [4.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/4/4) | Рекламные паузы | requirement | P1 | Сопоставить вызов рекламы с именованным состоянием сценария | Логичность паузы для неизвестной игры оценивает человек |
| [4.5](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Добровольная награда | requirement | P1 | Клик → rewarded callbacks → наблюдение начисления | Нужен сценарий выдачи/отказа от просмотра |
| [4.5.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Понятность RV | requirement | P2 | DOM/OCR текста кнопки; T-Decision: ясность рекламы и награды | Эвристика с доказательством текста |
| [4.5.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Необязательность RV | requirement | H | Пройти основной цикл без rewarded; сравнить доступность действий | Нельзя доказать по одному экрану |
| [4.6](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Рекламные блоки | group | P1 | Агрегация SDK/DOM-наблюдений | См. подпункты |
| [4.6.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Sticky | requirement | P1 | SDK banner calls + кадры и размещение элементов | Ручная проверка допустимых дополнительных блоков |
| [4.6.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | RTB | requirement | P1 | Инвентарь загрузок/AST рекламных библиотек | Положительная находка требует проверки активного использования |
| [4.6.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Подмена рекламы | requirement | P2 | Сравнить ad callbacks и UI overlay; просмотр скриншота | Автоматическое визуальное сходство — только сигнал |
| [4.7](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Пауза при рекламе | requirement | P1 | Mock ad lifecycle + probes состояния симуляции/аудио | Учитывать WebAudio; вызов pause сам по себе недостаточен |
| [5.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Промо | group | P2 | Агрегация качества и соответствия материалов | Нужен отдельный вход promo/ |
| [5.1.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Связь с игрой | group | P2 | Сопоставление ассетов/кадров и промо; ручной просмотр | Сходство изображения не равно соответствию механике |
| [5.1.1.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Чужое/повторное промо | requirement | P2 | pHash по доступному корпусу и собственным предыдущим играм | Полнота зависит от корпуса |
| [5.1.1.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/5/1/1/2) | Скриншоты | requirement | H | Редактор разметки области gameplay; вычислить долю площади | Порог 70%; исключение для качественной демонстрации механики учитывать вручную |
| [5.1.1.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Геймплейное видео | requirement | H | FFmpeg кадры + ручные интервалы gameplay; вычислить долю времени | Порог 70%; не применять автоматически к рекламным роликам |
| [5.1.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Суть промо | requirement | P2 | Сопоставить описание и наблюдаемые сцены через T-Decision | Субъективная привлекательность — человек |
| [5.1.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/5/1/3) | Единое название | requirement | P1 | Нормализация Unicode, DOM/OCR; сверка по каждому языку | OCR-ошибки и стилизация требуют подтверждения |
| [5.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Комплектность | requirement | M+ | Ajv JSON Schema для metadata.json + список файлов promo | По одному ZIP проверить нельзя |
| [5.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Форматы полей | requirement | M+ | Ajv, Sharp metadata, ffprobe JSON; версионированный набор ограничений | Актуальная форма Консоли имеет приоритет при расхождении |
| [5.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Тематичность тегов | requirement | P2 | T-Decision: тег и наблюдаемый контекст | Не подтверждать весь геймплей |
| [5.5](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 8 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [5.6](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Иконка/обложка | requirement | P2 | Сравнение с кадрами игры через pHash + ручной просмотр | Не объявлять любое сходство нарушением |
| [5.7](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 8 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [5.8](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 8 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [5.9](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Черные поля | requirement | P1 | Sharp/OpenCV: края изображения; сравнить с реальным игровым кадром | Отличать оформление игры от letterboxing |
| [5.10](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Упразднен | obsolete | X | Не исполнять; сопоставить с 8 | Не считать нарушением и не включать в знаменатель покрытия активных правил |
| [5.11](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Повторы текста | requirement | M+ | Unicode-нормализация, повторы символов, межполевой exact/near diff | Эвристики на near-duplicate подтверждать вручную |
| [5.12](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Уникальность названия | requirement | H | Поиск точного/нормализованного названия во внешнем каталоге | Локальная коллекция неполна |
| [6.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Обратная связь | recommendation | M+ | Проверка metadata.contact и наличия email | Рекомендация, не причина отказа |
| [6.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Выключение звука | recommendation | P1 | Сценарий mute и проверка аудио-состояния | Рекомендация |
| [6.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Пауза | recommendation | P1 | Сценарий pause/resume и состояние таймера/симуляции | Рекомендация |
| [6.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Консоль | recommendation | M0 | console/pageerror + фильтр окружения и дедупликация | Рекомендация; console.error не равно необработанному исключению |
| [6.5](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Слова названия | recommendation | M+ | Лексический lint названия | Рекомендация о словах игра/game с исключением для неотъемлемой части названия; не блокировать |
| [6.6](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Лаконичность | recommendation | P2 | Счетчик длины + редакторская оценка | Рекомендация; не изобретать официальный порог |
| [6.7](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Лишние элементы | recommendation | P2 | Инвентарь кнопок, сценарии действий, ручной просмотр | Рекомендация |
| [6.8](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Обучение | recommendation | H | Проверка первого запуска новой игры | Рекомендация, зависит от сложности |
| [6.9](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Выбор языка | recommendation | P1 | Сценарий смены языка, DOM/OCR, ручная проверка понятности иконок | Рекомендация: универсальные иконки до выбора языка; флаги или названия языков на них самих |
| [7](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Раздел упразднен | obsolete-section | X | Не исполнять | Сохранить для трассировки старых отчетов |
| [8.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Область контента | requirement | P1 | manifest: game/promo/shop/description; отдельные профили проверки | Обрабатывать все виды материалов, не только скриншоты |
| [8.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Тексты | group | P2 | Агрегация текстовых проверок | Текстовая выборка не равна всему содержимому |
| [8.2.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Грамотность | requirement | P1 | Локальные словари Hunspell; пунктуация — опциональный LanguageTool по запросу | Игровые имена и сленг требуют исключений |
| [8.2.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Достоверность | requirement | P2 | T-Decision: утверждение в карточке против наблюдений; словарные предупреждения | Заявления о всех уровнях требуют полного покрытия |
| [8.2.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/8/2/3) | Локализация | requirement | P1 | Матрица SDK-языков, сравнение localization keys, DOM/OCR | Не весь текст извлекается статически; названия допускают исключения |
| [8.2.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Ненормативная лексика | requirement | P2 | Словари с нормализацией + T-Decision по контексту | Обфускация и новые языки дают пропуски |
| [8.2.5](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Запрещенные тексты | requirement | H | Версионированный policy checklist, ручная оценка | Отсылку к запрещенным материалам нельзя заменить одним NSFW-порогом |
| [8.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Медиа | group | P2 | Технические свойства + галерея + отдельные контентные сигналы | Агрегат; техническое качество не доказывает приемлемость |
| [8.3.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Артефакты | requirement | P1 | Sharp/OpenCV: entropy, blur, яркость, OCR clipping | Пороговые эвристики; одноцветность может быть художественным решением |
| [8.3.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Релевантность | requirement | P2 | Сравнение промо/товара с игровым состоянием; человек | Смысл не устанавливается хешами |
| [8.3.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Рамки/углы | requirement | P1 | Alpha mask, контуры и анализ краев Sharp/OpenCV | Декоративные элементы требуют оценки |
| [8.3.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/8/3/4) | Системный UI | requirement | P2 | OCR + шаблоны status bar/бейджей, галерея evidence | Отличать интерфейс игры; исключения и область материала |
| [8.3.5](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/8/3/5) | Сексуальный/дискриминационный контент | requirement | P2 | Текстовый decision-анализ; ограниченная классификация отдельных кадров | Включая запрет CSAM и синтетического CSAM; без автоматического окончательного вердикта |
| [8.3.6](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/8/3/6) | Шокирующие материалы | requirement | P2 | Профиль promo/game, признаки и ручной просмотр | Возраст игры не дает автоматического разрешения на промо |
| [8.3.7](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Иные запреты | requirement | H | Ручной policy checklist и фиксация ссылки на норму | Открытый перечень не имеет полного автономного детектора |
| [8.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Ссылки | group | P1 | DOM/AST/OCR, network и navigation logs | Родительская группа |
| [8.4.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) · [пояснение](https://yandex.ru/dev/games/doc/ru/requirements/8/4/1) | Свои игры | requirement | P1 | SDK getAllGames/switchGame hooks + список app IDs разработчика | Проверить момент перехода и понятность элемента |
| [8.4.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Внешние адреса | requirement | P1 | URL-парсер в DOM/тексте, OCR графики, перехват навигации | Запрос ресурса и пользовательская ссылка — разные объекты; бренд без домена допускается |
| [8.4.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Сообщества | requirement | H | Список заявленных сообществ и ручная проверка | Условное исключение, нужен внешний доступ |
| [8.4.3.1](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Тематика сообщества | requirement | H | Сопоставить содержание сообщества со списком игр автора | Не содержится в ZIP |
| [8.4.3.2](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Название сообщества | requirement | H | Проверить наличие обозначения Яндекс Игры | Внешние метаданные |
| [8.4.3.3](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Публикации сообщества | requirement | H | Ручной просмотр ссылок и публикаций | Проверка во времени, не одноразовый ZIP |
| [8.4.4](https://yandex.ru/dev/games/doc/ru/concepts/requirements) | Перенаправления | requirement | P1 | Перехват popup/navigation; DOM/OCR призывов уйти на внешние ресурсы | Не посещать произвольные адреса вне сетевой политики |

## Поля и условия черновика

| ID / источник | Тема | Тип | Этап | Предлагаемый механизм | Покрытие / ограничения |
|---|---|---|---|---|---|
| [D01](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Версия | field-or-guidance | M+ | Ajv: поле version/default | Форма предлагает 0.0.0.1; перечень 5.2 включает версию |
| [D02](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | ZIP | field-or-guidance | M0 | yauzl: структура, один корневой index.html, размер и имена | 100 МБ; Консоль хранит один текущий архив, наш сервис — историю |
| [D03](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Размещение iframe | field-or-guidance | H | Чеклист обращения в поддержку: название, аккаунт, HTTPS URL, причина | Вариант для сложной серверной архитектуры, не автоматическая альтернатива ZIP |
| [D04](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Платформы* | field-or-guidance | M+ | Ajv enum + список сценариев | Desktop, mobile iOS/Android, TV; выбирать реально поддержанные |
| [D05](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Ориентация* | field-or-guidance | M+ | Ajv enum; P1: viewport-сценарии | Portrait/landscape/any; для ограниченной ориентации SDK показывает заглушку |
| [D06](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Языки* | field-or-guidance | M+ | Ajv массив; P1: SDK lang-профили | Поддержка всех заявленных локалей |
| [D07](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Рекомендуемые языки | field-or-guidance | M+ | Информационный lint | Русский/английский рекомендованы, не требовать все языки |
| [D08](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Возраст* | field-or-guidance | M+ | Ajv enum; P2: сигналы возможного несоответствия | 0+, 6+, 12+, 16+, 18+; значение не подтверждает содержание |
| [D09](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Категории* | field-or-guidance | M+ | Ajv array maxItems | Не более 2 |
| [D10](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Теги | field-or-guidance | M+ | Ajv array maxItems | Не более 20 |
| [D11](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Ключевые слова | field-or-guidance | M+ | Длина, регистр, разделители | До 100 символов; lowercase, запятые |
| [D12](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Облачные сохранения | field-or-guidance | P1 | metadata.cloudSaves против Player.setData/setStats | Условный флаг |
| [D13](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Отсрочка публикации | field-or-guidance | M+ | Ajv условная обязательность комментария к отсрочке | Настройка публикации, не качество ZIP |
| [D14](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Комментарий разработчика | field-or-guidance | M+ | Ограничение длины и отметка специальных случаев | До 2048; нестандартные сохранения/отказ от монетизации |
| [D15](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Название* | field-or-guidance | M+ | Unicode-aware length/case lint; P1 OCR-сверка | До 50; заглавная первая буква, без полного caps; уникальность/достоверность отдельно |
| [D16](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Языковые варианты названия | field-or-guidance | P1 | Таблица названий по локалям, OCR и человек | Учитывать имена собственные, марки и единое латинское название |
| [D17](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Переименование | field-or-guidance | P1 | Diff metadata и OCR старого/нового промо | Обновить материалы; повторная модерация |
| [D18](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | SEO | field-or-guidance | M+ | Length lint, межполевой diff, подсказки редактору | 50–160; советы о связности, ключевом слове, CTA и знаках — рекомендации |
| [D19](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Об игре* | field-or-guidance | M+ | Length lint + P2 проверка утверждений по evidence | 100–1000 |
| [D20](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Короткое описание | field-or-guidance | M+ | Length/case/quotes lint, сравнение с title | До 70; без дубля названия, формул бесплатная/на русском языке, общих кавычек |
| [D21](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Как играть* | field-or-guidance | M+ | Length lint + P1 сверка с действиями сценария | 100–1000 |
| [D22](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Иконка* | field-or-guidance | M+ | Sharp metadata | PNG 512×512; советы яркости/ассоциаций не блокирующие |
| [D23](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Maskable | field-or-guidance | P1 | Preview круговой safe zone через Sharp/SVG overlay | Необязательно; важное содержимое должно переживать маску |
| [D24](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Обложка* | field-or-guidance | M+ | Sharp metadata | PNG 800×470 |
| [D25](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Витрина | field-or-guidance | M+ | Sharp metadata | PNG/JPG 1560×520 |
| [D26](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Вертикальное видео | field-or-guidance | M+ | ffprobe JSON и fs.stat | MP4, 9:16, высота ≥400, ≤28 с, ≤100 МБ |
| [D27](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Горизонтальное видео* | field-or-guidance | M+ | ffprobe JSON и fs.stat | MP4, 16:9, высота ≥400, ≤28 с, ≤100 МБ |
| [D28](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | GIF legacy | field-or-guidance | M+ | Sharp/ffprobe metadata | Необязательно/устарело; 16:9, ≤600 КБ |
| [D29](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Скриншоты* | field-or-guidance | M+ | Sharp + manifest platforms/orientation + счетчик | По ≥2 на mobile/desktop; long edge 1280–2560; JPEG/24-bit PNG; 16:9 или 9:16 |
| [D30](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Ориентация скриншотов | field-or-guidance | M+ | Сверка размеров с профилем платформы | Desktop — landscape; mobile соответствует выбору; смена требует замены старых |
| [D31](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Рекламные видео | field-or-guidance | M+ | Счетчик + ffprobe | ≤20; 9:16 ≥720×1280 или 16:9 ≥1280×720; рекомендуются 1080×1920/1920×1080 |
| [D32](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Активный A/B-тест | field-or-guidance | H | Чеклист/внешний экспорт состояния эксперимента | Изменение иконки/обложки блокируется при активном соответствующем A/B-тесте |
| [D33](https://yandex.ru/dev/games/doc/ru/console/add-new-game/draft) | Описание по языкам | field-or-guidance | M+ | Ajv: поля для каждой выбранной локали | AI-переводы Консоли — опция, качество перевода все равно проверяется |

## Подключение и использование SDK

| ID / источник | Тема | Тип | Этап | Предлагаемый механизм | Покрытие / ограничения |
|---|---|---|---|---|---|
| [S01](https://yandex.ru/dev/games/doc/ru/sdk/sdk-about) | Подключение SDK | field-or-guidance | M0 | parse5 + runtime network inventory | Поддержать script и динамическое подключение |
| [S02](https://yandex.ru/dev/games/doc/ru/sdk/sdk-about) | Путь SDK | field-or-guidance | M+ | URL-парсер с hostingMode | Архив: /sdk.js; собственный домен: официальный абсолютный URL; не подменять режимы |
| [S03](https://yandex.ru/dev/games/doc/ru/sdk/sdk-about) | Локальная разработка | field-or-guidance | P1 | Отдельный профиль @yandex-games/sdk-dev-proxy | Проксировать SDK, не включать скачанную копию в билд |
| [S04](https://yandex.ru/dev/games/doc/ru/sdk/sdk-about) | Порядок init | field-or-guidance | M0 | Таймлайн script load → YaGames.init → resolve → использование ysdk | Статическое упоминание не заменяет наблюдение |
| [S05](https://yandex.ru/dev/games/doc/ru/sdk/sdk-about) | Подписанные покупки | field-or-guidance | P1 | Инспекция init/getPayments options и backend-контракта | signed зависит от места обработки; серверную подпись не проверить по одному ZIP |
| [S06](https://yandex.ru/dev/games/doc/ru/sdk/sdk-about) | Debug-проверка | field-or-guidance | H | Ручной прогон debug-mode=16 и evidence индикатора loader | W/IT/IF — состояние платформенного лоадера, не наши статусы |
| [S07](https://yandex.ru/dev/games/doc/ru/sdk/sdk-about) | ReferenceError SDK | field-or-guidance | M0 | pageerror, стек; связать YaGames/ysdk ошибки с таймлайном | Доступность окружения учитывать отдельно |

## Процесс модерации

| ID / источник | Тема | Тип | Этап | Предлагаемый механизм | Покрытие / ограничения |
|---|---|---|---|---|---|
| [M01](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Самопроверка | process | M0 | Чеклист всех групп и фиксация непроверенного | Запуск в черновике/debug, целевых окружениях, тестовые покупки — отдельные шаги |
| [M02](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Публикация | process | H | Ссылка/инструкция по отправке и deferredPublish | Действие автора в Консоли, не функция локального валидатора |
| [M03](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Лимит игры | process | H | Внешнее состояние Консоли | Одна модерация одновременно, включая A/B |
| [M04](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Лимит аккаунта | process | H | Информационный счетчик при наличии данных | Две новые игры; одна без истории; обновления исключены |
| [M05](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Полная модерация | process | H | Build diff, информационная подсказка | Первая публикация/изменения файлов; билд+промо; замечания могут быть неполными |
| [M06](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Контентная модерация | process | H | Promo-only diff | Изменения только промо / соответствующий A/B |
| [M07](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Сроки | process | H | Информационная карточка | Полная 3–5, контентная 1–2 рабочих дня; очередь отдельно |
| [M08](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Очередность | process | H | Не предсказывать без данных Яндекса | История, метрики, отзывы, нарушения; правила одинаковы для всех |
| [M09](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Положительное решение | process | H | Внешнее состояние | Опубликовано либо Проверен при отсрочке |
| [M10](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Отказ | process | P1 | Импорт замечаний с пунктами и вложениями пользователем | Консоль/почта; без автоматического доступа к почтовому аккаунту |
| [M11](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Исправления | process | M0 | Повторный билд, evidence и diff | Перепроверить замечания, желательно на сходных устройствах |
| [M12](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Повторная отправка | process | H | Локальный информационный калькулятор | 24/48/96/192/384 ч после отказов; попытки не ограничены |
| [M13](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Отзыв | process | H | Информационный таймер | В течение 2 ч после отправки |
| [M14](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Сброс ожидания | process | H | Информационный календарь | Не чаще одного раза за 28 дней |
| [M15](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Оспаривание | process | H | Подготовка пакета: пункт, объяснение, evidence | Форма поддержки; отправляет автор |
| [M16](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Изменение правил | process | P1 | Версионированный registry; сравнение дат и ручное обновление | Новый контент и изменения перепроверяются |
| [M17](https://yandex.ru/dev/games/doc/ru/concepts/moderation) | Давняя проверка | process | M+ | Предупреждение по lastPlatformReviewAt | Более 100 дней — перечитать требования; не автоматический дефект билда |

## Как читать приоритеты

M0 — только согласованный ограниченный набор. M+ сначала: метаданные/размеры медиа, явные URL и браузерный overflow; это дешевые проверки на CPU. Затем P1: язык SDK, сохранения, пауза и известные UI-сценарии. P2 начинается с текста и небольшого валидационного набора, без обучения весов. На 8 ГБ не запускать Chromium, inference и тяжелые медиапроцессы одновременно.

Находки H всегда показываются в чеклисте как требующие подтверждения, если применимы. Отсутствие доступа к данным не является ошибкой игры. Удаленные правила X присутствуют только для сопоставления исторических отчетов.

Эта таблица не фиксирует окончательные версии библиотек: они закрепляются после smoke-проверки совместимости. Политика требований получает собственную версию и дату источника, чтобы отчет можно было воспроизвести после изменения документации.


