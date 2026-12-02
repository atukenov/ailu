using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Infrastructure;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace Ailu.Api.Features.Calendar;

// Who is "me", "partner" or "both", seen from the caller. A partner adds and changes only their own plans
// ("me") and plans of the two of them ("both"); "partner" is refused, the partner adds those themselves. Kind is work, friends, family, sport, trip,
// study, date or other. Time is HH:mm or null for the whole day; EndDate defaults to Date. On PATCH a
// missing field keeps its value, and "allDay": true clears the time.
public sealed record CalendarPlanRequest(string? Title, string? Kind, string? Who, DateOnly? Date, DateOnly? EndDate,
    TimeOnly? Time, bool? AllDay);

public sealed record CalendarPlanDto(Guid Id, string Title, string Kind, string Who, DateOnly Date, DateOnly EndDate,
    string? Time, bool CreatedByMe, DateTimeOffset CreatedAt, bool Past, bool CanEdit);

// Plans and events overlapping [From, To], by date. Used counts every plan the couple has, past ones
// too, which is what the limit counts. A plan whose last day is over is Past: it stays as it was.
public sealed record CalendarDto(DateOnly From, DateOnly To, DateOnly Today, IReadOnlyList<CalendarPlanDto> Plans,
    IReadOnlyList<Domain.Calendar.Event> Events, string Plan, int? Limit, int Used, bool CanCreate);

public static class CalendarEndpoints
{
    public static void Map(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/v1/couple/calendar").WithTags("Calendar").RequireAuthorization();
        g.MapGet("/", Get);
        g.MapPost("/plans", Create);
        g.MapPatch("/plans/{id:guid}", Update);
        g.MapDelete("/plans/{id:guid}", Delete);
    }

    // Without from and to: the month of today. The app asks for the weeks around a month it shows.
    private static async Task<IResult> Get(DateOnly? from, DateOnly? to, HttpContext http, AiluDb db, TimeProvider clock,
        CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var today = CoupleCalendar.Today(scope.Couple, clock);
        var start = from ?? new DateOnly(today.Year, today.Month, 1);
        var end = to ?? start.AddMonths(1).AddDays(-1);
        if (end < start) return Errors.Validation("to", "Конец периода раньше начала.");
        if (end.DayNumber - start.DayNumber >= Domain.Calendar.MaxRangeDays)
            return Errors.Validation("to", $"Не больше {Domain.Calendar.MaxRangeDays} дней за раз.");

        var plans = await db.CalendarPlans.AsNoTracking()
            .Where(p => p.CoupleId == scope.Couple.Id && p.Date <= end && p.EndDate >= start)
            .OrderBy(p => p.Date).ThenBy(p => p.Time).ThenBy(p => p.CreatedAt)
            .ToListAsync(ct);
        var countdowns = await db.Countdowns.AsNoTracking().Where(c => c.CoupleId == scope.Couple.Id).ToListAsync(ct);
        var events = Domain.Calendar.Events(start, end, scope.Me.User?.BirthDate, scope.Partner?.User?.BirthDate,
            Together.Start(scope.Couple), countdowns, Together.Agreed(scope.Couple));

        var (limit, used) = await UsageAsync(scope, db, ct);
        return Results.Ok(new CalendarDto(start, end, today, plans.Select(p => ToDto(p, scope, today)).ToList(), events,
            scope.Couple.Plan.ToString().ToLowerInvariant(), limit, used, limit is null || used < limit));
    }

    // Like goals: every plan counts, past ones too, since a past plan can't be removed (Lev, 2026-12-02).
    private static async Task<(int? Limit, int Used)> UsageAsync(CoupleScope scope, AiluDb db, CancellationToken ct) =>
        (Plans.CalendarPlanLimit(scope.Couple.Plan),
            await db.CalendarPlans.CountAsync(p => p.CoupleId == scope.Couple.Id, ct));

    public static CalendarPlanDto ToDto(CalendarPlan p, CoupleScope scope, DateOnly today) =>
        new(p.Id, p.Title, p.Kind.ToString().ToLowerInvariant(), WhoOf(p, scope.UserId), p.Date, p.EndDate,
            p.Time?.ToString("HH:mm"), p.CreatedById == scope.UserId, p.CreatedAt, IsPast(p, today),
            !IsPast(p, today) && IsMineToChange(p, scope.UserId));

    // Each partner changes or removes only their own plans; a plan of the two of them, either one (Lev, 2026-12-02).
    public static bool IsMineToChange(CalendarPlan p, Guid me) => p.OwnerId is null || p.OwnerId == me;

    // A plan is past once its last day is over; until then (today included) it can still change.
    public static bool IsPast(CalendarPlan p, DateOnly today) => p.EndDate < today;

    private static string WhoOf(CalendarPlan p, Guid me) => p.OwnerId is null ? "both" : p.OwnerId == me ? "me" : "partner";

    private static async Task<IResult> Create(CalendarPlanRequest body, HttpContext http, AiluDb db, PushOutbox outbox,
        TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var today = CoupleCalendar.Today(scope.Couple, clock);
        if (body.Date is null) return Errors.Validation("date", "Укажите день.");

        var plan = new CalendarPlan
        {
            Id = Guid.NewGuid(), CoupleId = scope.Couple.Id, CreatedById = scope.UserId, Title = "",
            Kind = CalendarPlanKind.Other, OwnerId = scope.UserId, CreatedAt = clock.GetUtcNow()
        };
        if (Apply(body, plan, scope, today, creating: true) is { } invalid) return invalid;

        // The couple row is locked while counting, so two plans added at once can't both take the last slot.
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (await LimitReachedAsync(scope, db, ct) is { } full) return full;
        db.CalendarPlans.Add(plan);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        if (scope.Partner?.User is { DeletedAt: null } partner)
        {
            var me = scope.Me.User!;
            var who = plan.OwnerId is null ? "ours" : plan.OwnerId == partner.Id ? "yours" : "mine";
            var (title, text) = Domain.Calendar.AddedPush(plan, me.Name, me.Gender, who, today, partner.Locale == Locales.Kazakh);
            await outbox.SendOnceAsync(partner.Id, scope.Couple.Id, today, PushKind.CalendarPlan, title, text, ct);
        }
        return Results.Created($"/v1/couple/calendar/plans/{plan.Id}", ToDto(plan, scope, today));
    }

    private static async Task<IResult?> LimitReachedAsync(CoupleScope scope, AiluDb db, CancellationToken ct)
    {
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT 1 FROM \"Couples\" WHERE \"Id\" = {scope.Couple.Id} FOR UPDATE", ct);
        var (limit, used) = await UsageAsync(scope, db, ct);
        if (limit is null || used < limit) return null;
        return Errors.Conflict("calendar_limit", scope.Couple.Plan == CouplePlan.Plus
            ? $"В Plus в календаре до {limit} планов. В Premium без ограничений."
            : $"В бесплатной версии в календаре до {limit} планов. В Plus — до {Plans.PlusCalendarPlans}.");
    }

    // Own and shared plans still ahead can change; the partner's own plans are theirs. A past one stays as it was.
    private static async Task<IResult> Update(Guid id, CalendarPlanRequest body, HttpContext http, AiluDb db, TimeProvider clock,
        CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var plan = await db.CalendarPlans.SingleOrDefaultAsync(p => p.Id == id && p.CoupleId == scope.Couple.Id, ct);
        if (plan is null) return NotFound();
        var today = CoupleCalendar.Today(scope.Couple, clock);
        if (IsPast(plan, today)) return PlanPast();
        if (!IsMineToChange(plan, scope.UserId)) return NotYours();
        if (Apply(body, plan, scope, today, creating: false) is { } invalid) return invalid;
        await db.SaveChangesAsync(ct);
        return Results.Ok(ToDto(plan, scope, today));
    }

    // Only a plan still ahead (or today's), and one's own or a shared one, can be removed, which frees its slot.
    private static async Task<IResult> Delete(Guid id, HttpContext http, AiluDb db, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var today = CoupleCalendar.Today(scope.Couple, clock);
        var plan = await db.CalendarPlans.AsNoTracking()
            .SingleOrDefaultAsync(p => p.Id == id && p.CoupleId == scope.Couple.Id, ct);
        if (plan is null) return NotFound();
        if (IsPast(plan, today)) return PlanPast();
        if (!IsMineToChange(plan, scope.UserId)) return NotYours();
        // The day check is repeated in the delete itself, in case midnight passed in between.
        var deleted = await db.CalendarPlans.Where(p => p.Id == id && p.CoupleId == scope.Couple.Id && p.EndDate >= today &&
                (p.OwnerId == null || p.OwnerId == scope.UserId))
            .ExecuteDeleteAsync(ct);
        return deleted == 0 ? NotFound() : Results.NoContent();
    }

    private static IResult PlanPast() =>
        Errors.Conflict("plan_past", "Прошедший план остаётся в вашем календаре как есть: его уже не изменить и не удалить.");

    private static IResult NotYours() =>
        Errors.Forbidden("plan_not_yours", "Это план партнёра: изменить или удалить его может только сам партнёр.");

    private static IResult? Apply(CalendarPlanRequest body, CalendarPlan p, CoupleScope scope, DateOnly today, bool creating)
    {
        if (body.Title is not null)
        {
            var title = body.Title.Trim();
            if (title.Length == 0) return Errors.Validation("title", "Назовите план.");
            if (title.Length > Domain.Calendar.TitleMaxLength)
                return Errors.Validation("title", $"Не больше {Domain.Calendar.TitleMaxLength} символов.");
            p.Title = title;
        }
        else if (p.Title.Length == 0) return Errors.Validation("title", "Назовите план.");

        if (body.Kind is not null)
        {
            if (!Enum.TryParse<CalendarPlanKind>(body.Kind, ignoreCase: true, out var kind) || !Enum.IsDefined(kind) ||
                int.TryParse(body.Kind, out _))
                return Errors.Validation("kind", "Неизвестный вид плана.");
            p.Kind = kind;
        }

        if (body.Who is not null)
        {
            switch (body.Who.ToLowerInvariant())
            {
                case "me": p.OwnerId = scope.UserId; break;
                case "both": p.OwnerId = null; break;
                case "partner":
                    return Errors.Validation("who", "План партнёра добавляет сам партнёр. Выберите свой или общий план.");
                default: return Errors.Validation("who", "Выберите, чей это план.");
            }
        }

        if (body.Date is { } date)
        {
            // Moving a plan keeps its length unless a new end comes along.
            var length = p.EndDate.DayNumber - p.Date.DayNumber;
            p.Date = date;
            p.EndDate = creating ? date : date.AddDays(Math.Max(0, length));
        }
        if (body.EndDate is { } endDate) p.EndDate = endDate;
        if (p.EndDate < p.Date) return Errors.Validation("endDate", "Последний день раньше первого.");
        if (p.EndDate.DayNumber - p.Date.DayNumber >= Domain.Calendar.MaxDays)
            return Errors.Validation("endDate", $"План может длиться не больше {Domain.Calendar.MaxDays} дней.");
        // A new plan, or one moved, can't end in the past: the calendar is for what's coming.
        if ((creating || body.Date is not null || body.EndDate is not null) && p.EndDate < today)
            return Errors.Validation("date", "Выберите сегодняшний или будущий день.");
        if (p.Date > today.AddYears(Domain.Calendar.MaxYearsAhead))
            return Errors.Validation("date", $"Не дальше чем на {Domain.Calendar.MaxYearsAhead} года вперёд.");

        if (body.AllDay == true) p.Time = null;
        else if (body.Time is { } time) p.Time = new TimeOnly(time.Hour, time.Minute);
        return null;
    }

    private static IResult NotFound() => Errors.NotFound("plan_not_found", "План не найден.");
}
