using Ailu.Api.Data;
using Ailu.Api.Domain;
using Ailu.Api.Features.Pairing;
using Ailu.Api.Infrastructure;
using Ailu.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace Ailu.Api.Features.Daily;

public static class TaskState
{
    public const string Offered = "offered";
    public const string WaitingForPartner = "waiting_for_partner";
    public const string Accepted = "accepted";
    public const string WaitingForConfirmation = "waiting_for_confirmation";
    public const string ConfirmNeeded = "confirm_needed";
    public const string Done = "done";
}

// `Personal` marks a task AI wrote for this couple (Premium's extra tasks).
public sealed record TaskDto(Guid Id, DateOnly Date, string Slug, string Category, string Title, string Body, int CostKzt,
    int DurationMin, string State, bool AcceptedByMe, bool AcceptedByPartner, DateTimeOffset? CompletedAt, DateTimeOffset? ConfirmedAt,
    bool Personal);

// The partner's answer is only present once both have answered. Hiding it in the UI would not be
// enough: what reaches the device is what the partner could read.
// CouplesAnswered (the "couples pulse"): once revealed, how many couples in Ailu answered together that day,
// this one included; null before that or while there are fewer than Challenges.MinShown.
public sealed record QuestionDto(Guid Id, DateOnly Date, string Text, string? MyAnswer, bool PartnerAnswered,
    string? PartnerAnswer, DateTimeOffset? RevealedAt, int? CouplesAnswered = null);

// `Task` is the task of the day; `MoreTasks` are the ones a paid couple asked for after it, oldest
// first. `TasksPerDay` is what the plan allows today, the task of the day included.
public sealed record TodayDto(DateOnly Date, TaskDto Task, IReadOnlyList<TaskDto> MoreTasks, int TasksPerDay,
    QuestionDto Question, StreakDto Streak, PhaseDto Phase);
public sealed record AnswerRequest(string Text);
public sealed record RestoreAppleClaim(string? TransactionId);
public sealed record RestoreGoogleClaim(string? PurchaseToken);

// Kind is foal, camel or leopard. Name is optional: "" or null leaves the pet unnamed.
public sealed record PetRequest(string? Kind, string? Name);

// The extra to put on each slot; null or "" leaves the slot empty.
public sealed record PetOutfitRequest(string? Head, string? Neck, string? Face);

public static class DailyEndpoints
{
    public static void Map(IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/v1/couple").WithTags("Daily").RequireAuthorization();
        g.MapGet("/today", Today);
        g.MapPost("/tasks/more", MoreTask);
        g.MapPost("/tasks/{id:guid}/accept", AcceptTask);
        g.MapPost("/tasks/{id:guid}/complete", CompleteTask);
        g.MapPost("/questions/{id:guid}/answer", Answer);
        g.MapPost("/streak/restore", RestoreStreak);
        g.MapPost("/streak/restores/apple", (RestoreAppleClaim body, HttpContext http, AiluDb db, StreakService streaks, CancellationToken ct) =>
            ClaimRestore(StoreProvider.Apple, body.TransactionId, "transactionId", http, db, streaks, ct));
        g.MapPost("/streak/restores/google", (RestoreGoogleClaim body, HttpContext http, AiluDb db, StreakService streaks, CancellationToken ct) =>
            ClaimRestore(StoreProvider.Google, body.PurchaseToken, "purchaseToken", http, db, streaks, ct));
        g.MapPut("/pet", SetPet);
        g.MapGet("/pet/extras", PetWardrobe);
        g.MapPut("/pet/extras", DressPet);
    }

    private static async Task<IResult> Today(HttpContext http, AiluDb db, DailyContentService content, StreakService streaks,
        DemoCouple demo, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        if (scope.Couple.IsDemo) await demo.PlayPartnerAsync(scope, ct);

        var today = CoupleCalendar.Today(scope.Couple, clock);
        var (task, question) = await content.EnsureAsync(scope.Couple, today, ct);
        var streak = await streaks.DtoAsync(scope.Couple, today, scope.UserId, ct);
        var more = await db.CoupleTasks.Include(t => t.DailyTask)
            .Where(t => t.CoupleId == scope.Couple.Id && t.Date == today && t.Ordinal > 0)
            .OrderBy(t => t.Ordinal).ToListAsync(ct);

        return Results.Ok(new TodayDto(today, ToDto(task, scope), more.Select(t => ToDto(t, scope)).ToList(),
            Plans.TasksPerDay(scope.Couple.Plan), await WithPulseAsync(question, scope, db, ct), streak, PairingEndpoints.ToPhase(scope.Couple)));
    }

    // The next task for today, once the previous one is done and the plan has room for it. When both
    // partners ask at once, the second gets the task the first one opened. Premium's extra tasks are
    // personal ones AI writes for the couple; if the model can't be reached, a library task stands in.
    private static async Task<IResult> MoreTask(HttpContext http, AiluDb db, DailyContentService content,
        ActivityService activity, AiService ai, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var today = CoupleCalendar.Today(scope.Couple, clock);
        await content.EnsureAsync(scope.Couple, today, ct);

        // The model is slow, so it writes the task before the couple row is locked. If the partner's
        // request opens a task in the meantime, this one is simply not used.
        AiTask? personal = null;
        if (Plans.PersonalTasks(scope.Couple.Plan))
        {
            var latest = await db.CoupleTasks.Where(t => t.CoupleId == scope.Couple.Id && t.Date == today)
                .OrderByDescending(t => t.Ordinal).FirstAsync(ct);
            if (latest.ConfirmedAt is not null && latest.Ordinal + 1 < Plans.TasksPerDay(scope.Couple.Plan))
                personal = await ai.PersonalTaskAsync(scope.Couple, today, ct);
        }

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT 1 FROM \"Couples\" WHERE \"Id\" = {scope.Couple.Id} FOR UPDATE", ct);
        var last = await db.CoupleTasks.Include(t => t.DailyTask)
            .Where(t => t.CoupleId == scope.Couple.Id && t.Date == today)
            .OrderByDescending(t => t.Ordinal).FirstAsync(ct);

        if (last.ConfirmedAt is null)
            return last.Ordinal > 0
                ? Results.Ok(ToDto(last, scope))
                : Errors.Conflict("task_not_done", "Сначала завершите задание дня, потом откроется следующее.");

        var limit = Plans.TasksPerDay(scope.Couple.Plan);
        if (last.Ordinal + 1 >= limit)
            return scope.Couple.Plan == CouplePlan.Free
                ? Errors.Conflict("task_limit", "В бесплатной версии одно задание в день. В Plus их три.")
                : Errors.Conflict("task_limit", $"На сегодня все {limit} задания выполнены. Новое появится завтра.");

        var task = personal is not null
            ? await content.AddPersonalAsync(scope.Couple, today, last.Ordinal + 1, personal, ct)
            : await content.AddExtraAsync(scope.Couple, today, last.Ordinal + 1, ct);
        await activity.RecordAsync(scope.Couple, scope.UserId, today, ct);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return Results.Ok(ToDto(task, scope));
    }

    private static async Task<IResult> RestoreStreak(HttpContext http, AiluDb db, StreakService streaks, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        return scope is null ? Errors.NoCouple() : await streaks.RestoreAsync(scope.Couple, scope.UserId, ct);
    }

    // A restore bought in the store, past the three free ones a month. The answer is the streak: restored
    // already when the couple now has enough restores.
    private static async Task<IResult> ClaimRestore(StoreProvider provider, string? storeId, string field, HttpContext http, AiluDb db,
        StreakService streaks, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(storeId) || storeId.Length > 500) return Errors.Validation(field, "Нет данных о покупке.");
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        return scope is null ? Errors.NoCouple() : await streaks.ClaimAsync(scope, provider, storeId.Trim(), ct);
    }

    // Either partner picks the pet, and can change it or its name later: its size comes from the streak, so
    // nothing is lost by switching.
    private static async Task<IResult> SetPet(PetRequest body, HttpContext http, AiluDb db, StreakService streaks, TimeProvider clock,
        CancellationToken ct)
    {
        if (Pet.ParseKind(body.Kind) is not PetKind kind) return Errors.Validation("petKind", "Выберите питомца.");
        var name = body.Name?.Trim();
        if (name is { Length: > Pet.NameMaxLength }) return Errors.Validation("petName", $"Имя питомца не длиннее {Pet.NameMaxLength} символов.");
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();

        scope.Couple.PetKind = kind;
        scope.Couple.PetName = string.IsNullOrEmpty(name) ? null : name;
        await db.SaveChangesAsync(ct);
        return Results.Ok(await streaks.DtoAsync(scope.Couple, CoupleCalendar.Today(scope.Couple, clock), scope.UserId, ct));
    }

    // The pet's wardrobe: every extra, which ones are won, and what the pet has on.
    private static async Task<IResult> PetWardrobe(HttpContext http, AiluDb db, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        return scope is null ? Errors.NoCouple() : Results.Ok(PetExtras.Of(scope.Couple));
    }

    // Either partner dresses the pet, and both see it. Only won extras can be put on, each in its own slot.
    private static async Task<IResult> DressPet(PetOutfitRequest body, HttpContext http, AiluDb db, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var c = scope.Couple;
        if (c.PetKind is null) return Errors.Conflict("no_pet", "Сначала выберите питомца.");

        var chosen = new List<string?>();
        foreach (var (slot, id) in new[] { (PetSlot.Head, body.Head), (PetSlot.Neck, body.Neck), (PetSlot.Face, body.Face) })
        {
            if (string.IsNullOrEmpty(id))
            {
                chosen.Add(null);
                continue;
            }
            var field = "pet" + slot;
            if (PetExtras.Find(id) is not { } extra || extra.Slot != slot) return Errors.Validation(field, "Такой вещи нет.");
            if (!PetExtras.IsUnlocked(extra, c.PetBestDays, c.Plan))
                return extra.Premium
                    ? Errors.Conflict("pet_extra_premium", "Эта вещь есть в Premium.")
                    : Errors.Conflict("pet_extra_locked", $"Эта вещь откроется на {extra.UnlockDays}-й день серии.");
            chosen.Add(id);
        }

        (c.PetHead, c.PetNeck, c.PetFace) = (chosen[0], chosen[1], chosen[2]);
        await db.SaveChangesAsync(ct);
        return Results.Ok(PetExtras.Of(c));
    }

    private static async Task<IResult> AcceptTask(Guid id, HttpContext http, AiluDb db, ActivityService activity,
        TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var task = await FindTodayTask(id, scope, db, clock, ct);
        if (task is null) return TaskNotFound();

        var now = clock.GetUtcNow();
        if (scope.Role == MemberRole.A) task.AcceptedAtA ??= now;
        else task.AcceptedAtB ??= now;

        await activity.RecordAsync(scope.Couple, scope.UserId, task.Date, ct);
        await db.SaveChangesAsync(ct);
        return Results.Ok(ToDto(task, scope));
    }

    // Either partner can mark the task done; the other one confirms. Нұр is awarded on confirmation.
    private static async Task<IResult> CompleteTask(Guid id, HttpContext http, AiluDb db, ActivityService activity,
        NurLedgerService nur, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();
        var task = await FindTodayTask(id, scope, db, clock, ct);
        if (task is null) return TaskNotFound();
        if (task.AcceptedAtA is null || task.AcceptedAtB is null)
            return Errors.Conflict("not_accepted", "Задание нужно принять вдвоём, прежде чем отмечать выполнение.");

        var now = clock.GetUtcNow();
        if (task.CompletedAt is null)
        {
            task.CompletedAt = now;
            task.CompletedByUserId = scope.UserId;
        }
        else if (task.ConfirmedAt is null && task.CompletedByUserId != scope.UserId)
        {
            task.ConfirmedAt = now;
            // Нұр for a task is capped at one a day (gamification doc), so paid extras don't buy phases faster.
            if (task.Ordinal == 0)
                await nur.AwardAsync(scope.Couple, NurSource.Task, task.Id.ToString("N"), Nur.TaskCompleted, task.Date, ct);
        }

        await activity.RecordAsync(scope.Couple, scope.UserId, task.Date, ct);
        await db.SaveChangesAsync(ct);
        return Results.Ok(ToDto(task, scope));
    }

    private static async Task<IResult> Answer(Guid id, AnswerRequest body, HttpContext http, AiluDb db,
        ActivityService activity, NurLedgerService nur, TimeProvider clock, CancellationToken ct)
    {
        var scope = await CurrentUser.CoupleAsync(http.User, db, ct);
        if (scope is null) return Errors.NoCouple();

        var text = body.Text?.Trim() ?? "";
        if (text.Length is 0 or > 1000) return Errors.Validation("text", "Ответ от 1 до 1000 символов.");

        var today = CoupleCalendar.Today(scope.Couple, clock);
        var q = await db.DailyQuestions.Include(x => x.Question)
            .SingleOrDefaultAsync(x => x.Id == id && x.CoupleId == scope.Couple.Id, ct);
        if (q is null || q.Date != today)
            return Errors.NotFound("question_not_found", "Этот вопрос уже закрыт. Загляните в вопрос на сегодня.");

        // A blind answer stops being blind if it can be edited after seeing the partner's.
        if (q.RevealedAt is not null)
            return Errors.Conflict("answer_locked", "Ответы уже открыты, изменить свой нельзя.");

        var now = clock.GetUtcNow();
        if (scope.Role == MemberRole.A) { q.AnswerA = text; q.AnsweredAtA = now; }
        else { q.AnswerB = text; q.AnsweredAtB = now; }

        if (q.AnswerA is not null && q.AnswerB is not null)
        {
            q.RevealedAt = now;
            await nur.AwardAsync(scope.Couple, NurSource.Question, q.Id.ToString("N"), Nur.QuestionAnsweredByBoth, q.Date, ct);
        }

        await activity.RecordAsync(scope.Couple, scope.UserId, q.Date, ct);
        await db.SaveChangesAsync(ct);
        return Results.Ok(await WithPulseAsync(q, scope, db, ct));
    }

    private static async Task<CoupleTask?> FindTodayTask(Guid id, CoupleScope scope, AiluDb db, TimeProvider clock,
        CancellationToken ct)
    {
        var today = CoupleCalendar.Today(scope.Couple, clock);
        var task = await db.CoupleTasks.Include(t => t.DailyTask)
            .SingleOrDefaultAsync(t => t.Id == id && t.CoupleId == scope.Couple.Id, ct);
        return task?.Date == today ? task : null;
    }

    private static IResult TaskNotFound() =>
        Errors.NotFound("task_not_found", "Это задание уже закрыто. Загляните в задание на сегодня.");

    internal static TaskDto ToDto(CoupleTask t, CoupleScope scope)
    {
        var mine = scope.Role == MemberRole.A ? t.AcceptedAtA : t.AcceptedAtB;
        var theirs = scope.Role == MemberRole.A ? t.AcceptedAtB : t.AcceptedAtA;
        var state =
            t.ConfirmedAt is not null ? TaskState.Done :
            t.CompletedAt is not null ? (t.CompletedByUserId == scope.UserId ? TaskState.WaitingForConfirmation : TaskState.ConfirmNeeded) :
            mine is not null && theirs is not null ? TaskState.Accepted :
            mine is not null ? TaskState.WaitingForPartner :
            TaskState.Offered;

        var d = t.DailyTask!;
        var locale = scope.Me.User?.Locale;
        return new TaskDto(t.Id, t.Date, d.Slug, d.Category, d.TitleIn(locale), d.BodyIn(locale), d.CostKzt, d.DurationMin, state,
            mine is not null, theirs is not null, t.CompletedAt, t.ConfirmedAt, d.CoupleId is not null);
    }

    // The question with the couples pulse, counted only once this couple's answers are open.
    private static async Task<QuestionDto> WithPulseAsync(DailyQuestion q, CoupleScope scope, AiluDb db, CancellationToken ct)
    {
        var dto = ToDto(q, scope);
        if (q.RevealedAt is null) return dto;
        var count = await db.DailyQuestions.Where(x => x.Date == q.Date && x.RevealedAt != null)
            .Join(db.Couples.Where(c => !c.IsDemo), x => x.CoupleId, c => c.Id, (x, c) => x.Id)
            .CountAsync(ct);
        return dto with { CouplesAnswered = Domain.Challenges.Shown(count) };
    }

    internal static QuestionDto ToDto(DailyQuestion q, CoupleScope scope)
    {
        var mine = scope.Role == MemberRole.A ? q.AnswerA : q.AnswerB;
        var theirs = scope.Role == MemberRole.A ? q.AnswerB : q.AnswerA;
        return new QuestionDto(q.Id, q.Date, q.Question!.TextIn(scope.Me.User?.Locale), mine, theirs is not null,
            q.RevealedAt is not null ? theirs : null, q.RevealedAt);
    }
}
