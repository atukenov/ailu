namespace Ailu.Api.Domain;

// The couple's pet (Lev, 2026-11-29: "like in TikTok, grows if there is a streak"). Three young animals of
// the steppe to choose from: a foal (құлын), a camel calf (бота) and a snow leopard cub (барыс).
public enum PetKind { Foal, Camel, Leopard }

// How the pet feels today, read from the streak:
// Happy: both partners have done something today. Waiting: the streak is alive but today is not counted yet.
// Sad: the streak broke and can still be restored. Revived: restored today, today not counted yet.
// Asleep: no streak and nothing to restore; the pet waits for the couple to start one.
public enum PetMood { Happy, Waiting, Sad, Revived, Asleep }

// `Wears` is the outfit the couple put on it. `Extras` counts the extras won so far, so the app can tell when a
// new one has been won without loading the wardrobe.
public sealed record PetDto(string Kind, string? Name, int Stage, string Mood, int Days, int? NextStageAt, PetOutfitDto Wears,
    int Extras);

public static class Pet
{
    public const int NameMaxLength = 24;

    // Streak days at which each stage starts: newborn, baby, young, grown, legend. The first week brings two
    // changes so the pet visibly grows early; after that it takes a month and then a hundred days.
    public static readonly int[] StageStarts = [0, 3, 7, 30, 100];

    public static int StageOf(int days)
    {
        var stage = 0;
        for (var i = 0; i < StageStarts.Length; i++)
            if (days >= StageStarts[i]) stage = i;
        return stage;
    }

    public static int? NextStageAt(int days)
    {
        foreach (var start in StageStarts)
            if (start > days) return start;
        return null;
    }

    // While a broken streak can still be restored, the pet keeps the size it had and is sad: restoring brings
    // it back as it was. Once the chance has passed, it is as big as the streak it has now.
    public static PetDto Of(PetKind kind, string? name, StreakState s, DateOnly today, RestoreOffer? offer, DateOnly? revivedOn,
        PetOutfitDto wears, int extras)
    {
        var current = Streak.Current(s, today);
        var days = offer is null ? current : offer.Days + current;
        PetMood mood;
        if (offer is not null) mood = PetMood.Sad;
        else if (s.LastDay == today) mood = PetMood.Happy;
        else if (current > 0) mood = revivedOn == today ? PetMood.Revived : PetMood.Waiting;
        else mood = PetMood.Asleep;

        return new PetDto(KindName(kind), name, StageOf(days), MoodName(mood), days, NextStageAt(days), wears, extras);
    }

    public static string KindName(PetKind kind) => kind.ToString().ToLowerInvariant();

    public static PetKind? ParseKind(string? value) =>
        Enum.TryParse<PetKind>(value, ignoreCase: true, out var k) && Enum.IsDefined(k) && !int.TryParse(value, out _) ? k : null;

    private static string MoodName(PetMood mood) => mood.ToString().ToLowerInvariant();
}
