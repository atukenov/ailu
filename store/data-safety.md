# Ответы о данных · App Store «App Privacy» и Google Play «Data safety»

Основа: что приложение и сервер реально хранят (`backend/src/Ailu.Api/Data/Entities.cs`) и раздел 2 политики (`web/content/ru/privacy.md`). Трекинга, рекламы и сторонней аналитики в приложении нет.

## App Store Connect · App Privacy

**Do you or your third-party partners collect data from this app?** Yes.

| Тип данных (Apple) | Собираем | Связано с личностью | Трекинг | Цель |
| --- | --- | --- | --- | --- |
| Contact Info → Name | да | да | нет | App Functionality |
| Contact Info → Phone Number | да | да | нет | App Functionality |
| Contact Info → Physical Address (доставка фотокниги) | да | да | нет | App Functionality |
| User Content → Photos or Videos | да | да | нет | App Functionality |
| User Content → Other User Content (ответы, воспоминания, цели, места, пожелание к AI-подборке, общие списки, отсчёты, текст предложения, имя питомца) | да | да | нет | App Functionality |
| Other Data → Other Data Types (дата рождения, пол, в браке или нет; PR #51) | да | да | нет | App Functionality |
| Sensitive Info (настроение) | да | да | нет | App Functionality |
| Identifiers → User ID | да | да | нет | App Functionality |
| Identifiers → Device ID (push-токен) | да | да | нет | App Functionality |
| Purchases → Purchase History | да | да | нет | App Functionality |
| Diagnostics → Crash Data, Performance Data | нет | | | Своих отчётов о сбоях пока нет; если подключим Sentry и т. п., добавить |
| Location, Contacts, Browsing/Search History, Health, Financial Info, Usage Data | нет | | | |

У Apple нет отдельных типов для даты рождения, пола и семейного положения, поэтому они в Other Data. Пол — не «Sensitive Info» в смысле Apple (там сексуальная ориентация, а не пол).

Настроение отнесено к Sensitive Info осторожно: Apple определяет её через этническую принадлежность, взгляды и т. д., а настроение ближе к ним, чем к Health. Юрист может решить иначе.

**Tracking:** No. `NSUserTrackingUsageDescription` и App Tracking Transparency не нужны.

## Google Play · Data safety

- **Does your app collect or share any of the required user data types?** Yes.
- **Is all of the user data collected by your app encrypted in transit?** Yes (HTTPS).
- **Do you provide a way for users to request that their data is deleted?** Yes — в приложении и по ссылке на странице удаления https://ailu-weld.vercel.app/legal/delete-account-ru.html.

| Категория → тип | Collected | Shared | Обязательно? | Цель |
| --- | --- | --- | --- | --- |
| Personal info → Name | да | нет | обязательно | App functionality, Account management |
| Personal info → Phone number | да | нет* | обязательно | Account management |
| Personal info → Address (доставка фотокниги) | да | нет* | по желанию | App functionality |
| Personal info → User IDs | да | нет | обязательно | App functionality |
| Photos and videos → Photos | да | нет | по желанию | App functionality |
| Personal info → Other info (дата рождения, пол, в браке или нет; PR #51) | да | нет | обязательно | App functionality |
| Messages → Other in-app messages (ответы на вопрос дня, текст предложения, «думаю о тебе») | да | нет | по желанию | App functionality |
| App activity → Other user-generated content (воспоминания, цели, общие списки, отсчёты, имя питомца) | да | нет | по желанию | App functionality |
| App activity → Other actions (задания, серия) | да | нет | обязательно | App functionality |
| App info and performance | нет | | | |
| Device or other IDs (push-токен) | да | нет* | по желанию | App functionality |
| Financial info → Purchase history | да | нет | по желанию | App functionality |
| Location, Contacts, Health and fitness, Web browsing, Audio, Files and docs, Calendar | нет | | | |

\* Передача SMS-провайдеру, Firebase (push), Anthropic (AI-подборки Premium, только обезличенное описание пары и пожелание), Railway (хостинг) и типографии (фотокнига) — это обработчики по нашему поручению (service providers), по правилам Google это не sharing. У Apple они тоже не считаются «third-party partners» для трекинга, но данные, которые к ним уходят, всё равно отмечены как собираемые.

Настроение в Google Play отдельной категории не имеет; ближе всего «Health and fitness → Health info». Мы считаем его не медицинскими данными и не отмечаем. Если ревью Google спросит, отметить «Health info · collected · optional · App functionality».
