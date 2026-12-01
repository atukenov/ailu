using Ailu.Api.Data;

namespace Ailu.Api.Domain;

// The shared calendar's rules: how long a plan may last and how far ahead it may go, which days other
// features put on the calendar (countdowns, birthdays, the couple's anniversary and day milestones,
// holidays), and the push the partner gets when a plan is added.
public static class Calendar
{
    public const int TitleMaxLength = 60;

    // A plan lasts at most two weeks (a holiday, a work trip) and starts at most two years ahead.
    public const int MaxDays = 14;
    public const int MaxYearsAhead = 2;

    // One request reads at most about three months, enough for a month view with the weeks around it.
    public const int MaxRangeDays = 100;

    // A day of the couple's together counter worth marking: every 100 days.
    public const int MilestoneEvery = 100;

    public sealed record Event(DateOnly Date, string Kind, string? Slug = null, string? Title = null, string? Who = null,
        int? Years = null, int? Days = null, Guid? CountdownId = null, string? CountdownKind = null);

    // Holidays couples in Kazakhstan mark, by month and day. The app names them in the person's language.
    private static readonly (int Month, int Day, string Slug)[] Holidays =
    [
        (1, 1, "new_year"), (2, 14, "valentine"), (3, 8, "womens_day"), (3, 22, "nauryz"), (5, 7, "defenders_day"),
        (12, 31, "new_years_eve")
    ];

    // Every day in [from, to] the couple's own dates fall on. Birthdays come as "me" or "partner" so the
    // app can name the person; the partner's year of birth is never sent.
    // coupleStart is day 1 of the couple (Together.Start); `agreed` marks it as the day their story began
    // rather than the day they joined Ailu, so the app can say "N years together" instead of "in Ailu".
    public static List<Event> Events(DateOnly from, DateOnly to, DateOnly? myBirth, DateOnly? partnerBirth, DateOnly coupleStart,
        IEnumerable<Countdown> countdowns, bool agreed = false)
    {
        var events = new List<Event>();
        for (var year = from.Year; year <= to.Year; year++)
        {
            foreach (var (month, day, slug) in Holidays)
                Add(new DateOnly(year, month, day), d => new Event(d, "holiday", slug));
            if (myBirth is { } mine) Add(Anniversary(mine, year), d => new Event(d, "birthday", Who: "me"));
            if (partnerBirth is { } theirs) Add(Anniversary(theirs, year), d => new Event(d, "birthday", Who: "partner"));
            if (year > coupleStart.Year)
                Add(Anniversary(coupleStart, year), d => new Event(d, "anniversary", agreed ? "together" : null, Years: year - coupleStart.Year));
            foreach (var c in countdowns)
            {
                if (!c.Yearly) { if (year == c.Date.Year) Add(c.Date, d => CountdownEvent(c, d)); }
                else if (year >= c.Date.Year) Add(Anniversary(c.Date, year), d => CountdownEvent(c, d));
            }
        }

        // Day 100, 200, ... of the couple, counting the day they paired as day 1.
        var first = Math.Max(1, (from.DayNumber - coupleStart.DayNumber + 1 + MilestoneEvery - 1) / MilestoneEvery);
        for (var n = first * MilestoneEvery; coupleStart.AddDays(n - 1) <= to; n += MilestoneEvery)
            Add(coupleStart.AddDays(n - 1), d => new Event(d, "milestone", agreed ? "together" : null, Days: n));

        return events.OrderBy(e => e.Date).ToList();

        void Add(DateOnly date, Func<DateOnly, Event> make)
        {
            if (date >= from && date <= to) events.Add(make(date));
        }
    }

    private static Event CountdownEvent(Countdown c, DateOnly day) =>
        new(day, "countdown", Title: c.Title, Years: Countdowns.Years(c, day), CountdownId: c.Id,
            CountdownKind: c.Kind.ToString().ToLowerInvariant());

    private static DateOnly Anniversary(DateOnly date, int year) =>
        new(year, date.Month, Math.Min(date.Day, DateTime.DaysInMonth(year, date.Month)));

    public static string Icon(CalendarPlanKind kind) => kind switch
    {
        CalendarPlanKind.Work => "💼",
        CalendarPlanKind.Friends => "🥂",
        CalendarPlanKind.Family => "🏡",
        CalendarPlanKind.Sport => "🏃",
        CalendarPlanKind.Trip => "✈️",
        CalendarPlanKind.Study => "📚",
        CalendarPlanKind.Date => "💞",
        _ => "📌"
    };

    private static readonly string[] MonthsRu =
        ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

    private static readonly string[] MonthsKk =
        ["қаңтар", "ақпан", "наурыз", "сәуір", "мамыр", "маусым", "шілде", "тамыз", "қыркүйек", "қазан", "қараша", "желтоқсан"];

    // "завтра", "6 декабря", "6–8 декабря", "30 ноября – 2 декабря".
    public static string When(DateOnly date, DateOnly end, DateOnly today, bool kk)
    {
        var months = kk ? MonthsKk : MonthsRu;
        string Day(DateOnly d) => $"{d.Day} {months[d.Month - 1]}";
        if (end == date)
        {
            if (date == today) return kk ? "бүгін" : "сегодня";
            if (date == today.AddDays(1)) return kk ? "ертең" : "завтра";
            return Day(date);
        }
        return date.Month == end.Month ? $"{date.Day}–{Day(end)}" : $"{Day(date)} – {Day(end)}";
    }

    // The push the partner gets when a plan is added. Who is seen from the partner's side: "mine" is the
    // author's own plan, "yours" one the author put on the partner's days, "ours" one for the two of them.
    public static (string Title, string Body) AddedPush(CalendarPlan p, string? name, Gender? gender, string who, DateOnly today, bool kk)
    {
        var icon = Icon(p.Kind);
        var when = When(p.Date, p.EndDate, today, kk);
        var time = p.Time is { } t ? $", {t:HH\\:mm}" : "";
        if (kk)
        {
            var n = name ?? "Серіктесіңіз";
            return who switch
            {
                "ours" => ($"{n} ортақ жоспар қосты {icon}", $"«{p.Title}» — {when}{time}. Күнтізбеде екеуіңіздің түсіңізбен белгіленді."),
                "yours" => ($"{n} сізге жоспар қосты {icon}", $"«{p.Title}» — {when}{time}. Күнтізбеден қараңыз."),
                _ => ($"{n} өз жоспарын қосты {icon}", $"«{p.Title}» — {when}{time}. {(p.EndDate == p.Date ? "Бұл күні" : "Бұл күндері")} бос емес екенін енді білесіз.")
            };
        }
        var added = gender switch { Gender.Male => "добавил", Gender.Female => "добавила", _ => "добавил(а)" };
        var busy = gender switch { Gender.Male => "занят", Gender.Female => "занята", _ => "занят(а)" };
        var nm = name ?? "Партнёр";
        return who switch
        {
            "ours" => ($"{nm} {added} общий план {icon}", $"«{p.Title}» — {when}{time}. Он уже в вашем календаре."),
            "yours" => ($"{nm} {added} план для вас {icon}", $"«{p.Title}» — {when}{time}. Загляните в календарь."),
            _ => ($"{nm} {added} свои планы {icon}", $"«{p.Title}» — {when}{time}. Теперь вы знаете, что {(p.EndDate == p.Date ? "в этот день" : "в эти дни")} {nm} {busy}.")
        };
    }
}
