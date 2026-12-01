using Ailu.Api.Data;

namespace Ailu.Api.Domain;

// Pushes about dates: birthdays, the couple's anniversary and day milestones (from the day they agreed
// their story began, or the day they paired in the app until then) and the holidays couples in
// Kazakhstan mark (14 February, 8 March, Nauryz, 7 May). The wording depends on gender: who the day is
// for, "её"/"его" for the partner, and "первым"/"первой" for the person reading it. Kazakh has no
// grammatical gender, so there only who gets which push changes.
// At most one a day per person: the first that applies in the order below.
public static class Occasions
{
    public sealed record Person(string? Name, Gender? Gender, DateOnly? BirthDate);

    public sealed record Push(string Slug, string Title, string Body);

    // How many days before a partner's birthday, and before 8 March and 7 May, the reminder comes.
    public const int BirthdayLead = 3, HolidayLead = 2;

    public static Push? For(Person me, Person partner, DateOnly coupleStart, DateOnly day, bool kazakh, bool agreed = false)
    {
        var p = partner.Name ?? (kazakh ? "Серіктесіңіз" : "Партнёр");
        var t = new Texts(kazakh, me, partner, p);

        if (IsBirthday(me.BirthDate, day)) return t.MyBirthday();
        if (IsBirthday(partner.BirthDate, day)) return t.PartnerBirthday();

        var years = day.Year - coupleStart.Year;
        if (years >= 1 && Anniversary(coupleStart, day.Year) == day) return agreed ? t.TogetherYears(years) : t.Anniversary(years);
        var days = day.DayNumber - coupleStart.DayNumber + 1;
        if (Array.IndexOf(Together.DayMilestones, days) >= 0) return t.TogetherDays(days, agreed);

        if (day is { Month: 2, Day: 14 }) return t.Valentine();
        if (day is { Month: 3, Day: 8 })
        {
            if (me.Gender == Gender.Female) return t.WomensDay();
            if (partner.Gender == Gender.Female) return t.WomensDayFor();
        }
        if (day is { Month: 3, Day: 22 }) return t.Nauryz();
        if (day is { Month: 5, Day: 7 })
        {
            if (me.Gender == Gender.Male) return t.DefendersDay();
            if (partner.Gender == Gender.Male) return t.DefendersDayFor();
        }

        if (IsBirthday(partner.BirthDate, day.AddDays(BirthdayLead))) return t.PartnerBirthdaySoon();
        if (partner.Gender == Gender.Female && day.AddDays(HolidayLead) is { Month: 3, Day: 8 }) return t.WomensDaySoon();
        if (partner.Gender == Gender.Male && day.AddDays(HolidayLead) is { Month: 5, Day: 7 }) return t.DefendersDaySoon();
        return null;
    }

    // Someone born on 29 February has their birthday on 28 February in other years.
    public static bool IsBirthday(DateOnly? born, DateOnly day) =>
        born is { } b && Anniversary(b, day.Year) == day;

    private static DateOnly Anniversary(DateOnly date, int year) =>
        new(year, date.Month, Math.Min(date.Day, DateTime.DaysInMonth(year, date.Month)));

    private sealed class Texts(bool kk, Person me, Person partner, string p)
    {
        // Russian pronouns for the partner, and the ending that agrees with the reader.
        private string Her => partner.Gender switch { Gender.Female => "её", Gender.Male => "его", _ => "партнёра" };
        private string For => partner.Gender switch { Gender.Female => "для неё", Gender.Male => "для него", _ => "для партнёра" };
        private string First => me.Gender switch { Gender.Male => "первым", Gender.Female => "первой", _ => "первыми" };

        public Push MyBirthday() => kk
            ? new("birthday", "Туған күніңізбен! 🎂", $"{me.Name ?? "Сіз"}, бұл жыл махаббатқа және екеуіңіздің жылы сәттеріңізге толы болсын.")
            : new("birthday", "С днём рождения! 🎂", $"{me.Name ?? "Поздравляем"}, пусть этот год будет полон любви и тёплых моментов вдвоём.");

        public Push PartnerBirthday() => kk
            ? new("partner_birthday", $"Бүгін туған күн: {p} 🎂", "Бірінші болып құттықтаңыз. Жылы сөз бен кішкентай тосынсый ұзақ есте қалады.")
            : new("partner_birthday", $"Сегодня день рождения: {p} 🎂",
                $"Будьте {First}, кто {Her} поздравит. Тёплые слова и маленький сюрприз запомнятся надолго.");

        public Push PartnerBirthdaySoon() => kk
            ? new("partner_birthday_soon", $"{p}: туған күнге {BirthdayLead} күн қалды 🎁", "Сыйлық туралы ойлайтын уақыт келді. Үлгересіз!")
            : new("partner_birthday_soon", $"{p}: день рождения через {BirthdayLead} дня 🎁", $"Самое время продумать подарок {For}. Вы успеете!");

        public Push Anniversary(int years) => kk
            ? new("anniversary", "Ailu-дағы мерейтой 💞", $"Ailu-да жұп құрғаныңызға бүгін {years} жыл. Бәрі неден басталғанын еске алыңыз.")
            : new("anniversary", "Годовщина в Ailu 💞",
                $"Сегодня {years} {Plural(years, "год", "года", "лет")} с того дня, как вы создали пару в Ailu. Вспомните, с чего всё начиналось.");

        public Push TogetherYears(int years) => kk
            ? new("anniversary", $"Бірге {years} жыл 💞", "Бүгін сіздердің күніңіз. Бәрі неден басталғанын бірге еске алыңыз.")
            : new("anniversary", $"{years} {Plural(years, "год", "года", "лет")} вместе 💞",
                "Сегодня ваш день. Вспомните вдвоём, с чего всё начиналось.");

        public Push TogetherDays(int days, bool agreed) => kk
            ? new("days_together", $"Бүгін бірге {days} күн 💞", agreed
                ? "Әдемі сан. Оны бір-біріңізге жылы сөзбен атап өтіңіз."
                : "Ailu-да бірге өткен әдемі сан. Оны бір-біріңізге жылы сөзбен атап өтіңіз.")
            : new("days_together", $"Сегодня {days} {Plural(days, "день", "дня", "дней")} вместе 💞", agreed
                ? "Красивое число. Отметьте его тёплым словом друг для друга."
                : "Красивое число в Ailu. Отметьте его тёплым словом друг для друга.");

        public Push Valentine() => kk
            ? new("valentine", "Ғашықтар күні 💘", "Бүгін серіктесіңізді таң қалдырыңыз: қалтадағы кішкентай хаттың өзі көп нәрсе айтады.")
            : new("valentine", "День всех влюблённых 💘", partner.Gender is null
                ? "Удивите друг друга сегодня: даже записка в кармане скажет больше, чем кажется."
                : $"Удивите {Her} сегодня: даже записка в кармане скажет больше, чем кажется.");

        public Push WomensDay() => kk
            ? new("womens_day", "8 Наурыз құтты болсын! 🌷", "Бүгін сіздің күніңіз. Ол гүлге, назарға және махаббатқа толы болсын.")
            : new("womens_day", "С 8 Марта! 🌷", "Сегодня ваш день. Пусть он будет полон цветов, внимания и любви.");

        public Push WomensDayFor() => kk
            ? new("womens_day_for", "Бүгін 8 Наурыз 🌷", $"{p} құттықтауды күтеді: таңертеңгі гүл мен жылы сөз бүкіл күнге көңіл күй береді.")
            : new("womens_day_for", "Сегодня 8 Марта 🌷", $"{p} ждёт поздравлений: цветы и тёплые слова с утра задают тон всему дню.");

        public Push WomensDaySoon() => kk
            ? new("womens_day_soon", $"8 Наурызға {HolidayLead} күн қалды 🌷", $"{p} үшін сыйлық туралы ойлайтын уақыт келді.")
            : new("womens_day_soon", $"8 Марта через {HolidayLead} дня 🌷", $"Самое время подумать о подарке {For}.");

        public Push Nauryz() => kk
            ? new("nauryz", "Наурыз құтты болсын! 🌸", "Көктемді бірге қарсы алыңыз: наурыз көже, жылы тілектер және екеуіңізге арналған уақыт.")
            : new("nauryz", "Наурыз құтты болсын! 🌸", "Встретьте весну вместе: наурыз-коже, тёплые пожелания и время вдвоём.");

        public Push DefendersDay() => kk
            ? new("defenders_day", "Отан қорғаушы күні құтты болсын! 🎖", "Бүгін сіздің күніңіз. Жақындарыңызға беретін күшіңіз бен қамқорлығыңыз үшін рахмет.")
            : new("defenders_day", "С Днём защитника Отечества! 🎖", "Сегодня ваш день. Спасибо за силу и заботу, которые вы дарите близким.");

        public Push DefendersDayFor() => kk
            ? new("defenders_day_for", "Бүгін 7 Мамыр 🎖", $"{p} құттықтауды күтеді: жылы сөз бен кішкентай тосынсый оны мақтан тұтатыныңызды айтады.")
            : new("defenders_day_for", "Сегодня 7 Мая 🎖", $"{p} ждёт поздравлений: тёплые слова и маленький сюрприз скажут, как вы им гордитесь.");

        public Push DefendersDaySoon() => kk
            ? new("defenders_day_soon", $"7 Мамырға {HolidayLead} күн қалды 🎖", $"{p} үшін сыйлық туралы ойлайтын уақыт келді.")
            : new("defenders_day_soon", $"7 Мая через {HolidayLead} дня 🎖", $"Самое время подумать о подарке {For}.");
    }

    public static string Plural(int n, string one, string few, string many)
    {
        var m10 = n % 10;
        var m100 = n % 100;
        if (m10 == 1 && m100 != 11) return one;
        if (m10 is >= 2 and <= 4 && m100 is < 12 or > 14) return few;
        return many;
    }
}
