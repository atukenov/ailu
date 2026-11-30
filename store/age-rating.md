# Возрастной рейтинг · ответы на анкеты

Ответы описывают приложение как оно есть в этой ветке. Если появится чат, реклама, ссылки наружу или задания про алкоголь, анкеты нужно пройти заново.

Минимальный возраст по нашим документам — **16 лет** (`web/content/*/terms.md`, раздел 2, и `privacy.md`, раздел 8). Порог снижен с 18 до 16 по решению Лева 2026-11-27. При входе приложение показывает «Продолжая, вы подтверждаете, что вам есть 16 лет», а с PR #51 при первом входе спрашивает дату рождения и не пускает дальше тех, кому меньше 16 (сервер отвечает `too_young`). Это самоотметка, а не проверка документов. Документ 6 упоминал согласие родителей для 16–17 лет: экрана такого согласия нет, поэтому юрист должен подтвердить, что для 16–17 лет его не нужно (пункт в `store/CHECKLIST.md`).

## App Store Connect · Age Rating

| Вопрос | Ответ | Почему |
| --- | --- | --- |
| Cartoon or Fantasy Violence | None | |
| Realistic Violence | None | |
| Prolonged Graphic or Sadistic Realistic Violence | None | |
| Profanity or Crude Humor | None | Тексты заданий и вопросов пишем мы, без грубостей |
| Mature or Suggestive Themes | None | Задания бытовые: подарок, прогулка, игра (`backend/src/Ailu.Api/Data/Seed.cs`) |
| Horror/Fear Themes | None | |
| Medical or Treatment Information | None | Настроение — это отметка, а не диагностика |
| Alcohol, Tobacco, or Drug Use or References | None | В заданиях нет ни баров, ни алкоголя |
| Simulated Gambling | None | Нұр не покупаются и не выигрываются |
| Sexual Content or Nudity | None | |
| Graphic Sexual Content and Nudity | None | |
| Contests | None | Между парами нет рейтингов и соревнований |
| Unrestricted Web Access | No | Ссылки наружу — только на наши документы |
| User-Generated Content | Yes | Воспоминания, фото, ответы, списки, отсчёты, текст предложения: всё видно только партнёру по паре |
| Messaging and Chat | No | Чата нет. Ответ на вопрос дня, «думаю о тебе» (готовый сигнал без текста) и одно сообщение-предложение — не переписка. Если ревью сочтёт иначе, ответить Yes: рейтинг всё равно поднят до 16+ |
| Advertising | No | |
| Parental Controls | No | |
| Age Assurance | No | Дату рождения спрашиваем и младше 16 не пускаем, но это самоотметка без проверки документов |

Итог анкеты, скорее всего, 9+ или 13+ из-за пользовательского контента. **Выбрать вручную 16+** («Override to a higher rating»), чтобы рейтинг совпадал с соглашением.

## Google Play · Content rating (IARC)

- **Категория:** All Other App Types (не игра, не соцсеть с публичными профилями).
- Violence, Sexuality, Language, Controlled substances, Gambling: **No** на все вопросы.
- **Do users interact or exchange content?** Yes, только с одним человеком: своим партнёром по паре.
- **Does the app share the user's current physical location with other users?** No.
- **Does the app allow users to purchase digital goods?** Yes, после запуска подписки Plus/Premium (Фаза 2). Если первая сборка выходит без покупок, ответить No и пройти анкету заново перед релизом с подпиской.
- **Is it a web browser or search engine?** No.

## Google Play · Target audience and content

- **Target age groups:** **16–17** и **18 и старше**.
- **Could the app unintentionally appeal to children?** No.
- **Ads:** приложение не содержит рекламы.
- **News app:** No. **COVID-19 contact tracing:** No. **Government app:** No.
- **Financial features:** No. **Health apps:** No (отметка настроения — не медицинская функция).
- **Account deletion:** https://ailu-weld.vercel.app/legal/delete-account-ru.html (удаление в приложении — PR #13).
