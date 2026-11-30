using Ailu.Api.Data;

namespace Ailu.Api.Domain;

// The date arithmetic and the push wording of shared countdowns. A yearly countdown comes round on the
// same day every year (29 February falls on 28 February in other years, as birthdays do).
public static class Countdowns
{
    public const int TitleMaxLength = 60;

    // How far ahead a countdown may point: far enough for a wedding being planned, not a typo's 3026.
    public const int MaxYearsAhead = 10;

    public static DateOnly NextDate(Countdown c, DateOnly today) => NextDate(c.Date, c.Yearly, today);

    // The day the countdown counts to from today: the date itself, or for a yearly one its next
    // anniversary (today included). A one-off countdown whose day is over keeps its date.
    public static DateOnly NextDate(DateOnly date, bool yearly, DateOnly today)
    {
        if (!yearly || date >= today) return date;
        var next = Anniversary(date, today.Year);
        return next >= today ? next : Anniversary(date, today.Year + 1);
    }

    // A countdown counts toward the plan's limit while its day is still ahead or is today.
    public static bool IsActive(Countdown c, DateOnly today) => c.Yearly || c.Date >= today;

    // Which anniversary the next date is (the 3rd wedding anniversary), or 0 when it is the first day itself.
    public static int Years(Countdown c, DateOnly next) => c.Yearly ? next.Year - c.Date.Year : 0;

    private static DateOnly Anniversary(DateOnly date, int year) =>
        new(year, date.Month, Math.Min(date.Day, DateTime.DaysInMonth(year, date.Month)));

    public static string Icon(CountdownKind kind) => kind switch
    {
        CountdownKind.Anniversary => "💞",
        CountdownKind.Trip => "✈️",
        CountdownKind.Wedding => "💍",
        CountdownKind.Meeting => "🤗",
        _ => "✨"
    };

    // The midday push on the day itself, to both partners.
    public static (string Title, string Body) DayPush(Countdown c, int years, bool kk)
    {
        var t = c.Title;
        return (c.Kind, kk) switch
        {
            (CountdownKind.Anniversary, false) => ("Сегодня ваш день 💞", years > 0
                ? $"«{t}»: {years} {Occasions.Plural(years, "год", "года", "лет")}. Поздравьте друг друга!"
                : $"«{t}» уже сегодня. Поздравьте друг друга!"),
            (CountdownKind.Anniversary, true) => ("Бүгін сіздердің күніңіз 💞", years > 0
                ? $"«{t}»: {years} жыл. Бір-біріңізді құттықтаңыз!"
                : $"«{t}» бүгін. Бір-біріңізді құттықтаңыз!"),
            (CountdownKind.Trip, false) => ("Сегодня в путь ✈️", $"«{t}» начинается сегодня. Хорошей дороги вдвоём!"),
            (CountdownKind.Trip, true) => ("Бүгін жолға шығасыздар ✈️", $"«{t}» бүгін басталады. Жолдарыңыз болсын!"),
            (CountdownKind.Wedding, false) => ("Сегодня тот самый день 💍", $"«{t}». Пусть этот день запомнится навсегда."),
            (CountdownKind.Wedding, true) => ("Бүгін сол күн келді 💍", $"«{t}». Бұл күн мәңгі есте қалсын."),
            (CountdownKind.Meeting, false) => ("Сегодня вы увидитесь 🤗", $"«{t}». Ожидание закончилось!"),
            (CountdownKind.Meeting, true) => ("Бүгін кездесесіздер 🤗", $"«{t}». Күту аяқталды!"),
            (_, false) => ($"Сегодня: «{t}» ✨", "День, которого вы ждали, настал."),
            (_, true) => ($"Бүгін: «{t}» ✨", "Сіздер күткен күн келді.")
        };
    }

    // The push the partner gets when a countdown is added: who added it and how long is left.
    public static (string Title, string Body) AddedPush(Countdown c, string? name, Gender? gender, int daysLeft, bool kk)
    {
        var icon = Icon(c.Kind);
        if (kk)
            return ($"{name ?? "Серіктесіңіз"} кері санақ қосты {icon}",
                daysLeft == 0 ? $"«{c.Title}» — бүгін!" : $"«{c.Title}» — {daysLeft} күннен кейін.");
        var added = gender switch { Gender.Male => "добавил", Gender.Female => "добавила", _ => "добавил(а)" };
        return ($"{name ?? "Партнёр"} {added} обратный отсчёт {icon}",
            daysLeft == 0 ? $"«{c.Title}» — уже сегодня!"
                : $"«{c.Title}» — через {daysLeft} {Occasions.Plural(daysLeft, "день", "дня", "дней")}.");
    }
}
