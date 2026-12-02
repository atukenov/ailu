using Ailu.Api.Data;

namespace Ailu.Api.Domain;

// Things the couple's pet can wear: one on its head, one round its neck, one on its face. Most are won by
// the streak, at milestones on the way to a hundred days; a few come with Premium. Once won, an extra stays
// won when the streak breaks: it unlocks by the longest streak the couple ever had. Premium extras come off
// when Premium ends and are back as soon as it does.
public enum PetSlot { Head, Neck, Face }

public sealed record PetExtra(string Id, PetSlot Slot, int? UnlockDays, bool Premium);

// What the pet has on now; null where the slot is empty.
public sealed record PetOutfitDto(string? Head, string? Neck, string? Face)
{
    public static readonly PetOutfitDto None = new(null, null, null);
}

// One extra on the pet screen. `UnlockAt` is the streak that wins it (null for a Premium one).
public sealed record PetExtraDto(string Id, string Slot, int? UnlockAt, bool Premium, bool Unlocked);

// The pet screen's wardrobe. `BestDays` is the longest streak so far, which the milestones count against.
public sealed record PetExtrasDto(int BestDays, string Plan, PetOutfitDto Wears, IReadOnlyList<PetExtraDto> Items);

public static class PetExtras
{
    // In the order the pet screen shows them. The first ones come quickly, so a new couple sees the idea in
    // their first week. Ids never change: they are stored on the couple.
    public static readonly IReadOnlyList<PetExtra> All =
    [
        new("tubeteika", PetSlot.Head, 3, false),
        new("flowers", PetSlot.Head, 7, false),
        new("bell", PetSlot.Neck, 14, false),
        new("glasses", PetSlot.Face, 21, false),
        new("kalpak", PetSlot.Head, 30, false),
        new("tumar", PetSlot.Neck, 60, false),
        new("crown", PetSlot.Head, 100, false),
        new("saukele", PetSlot.Head, null, true),
        new("bow", PetSlot.Neck, null, true),
        new("sunglasses", PetSlot.Face, null, true),
    ];

    public const int IdMaxLength = 16;

    public static PetExtra? Find(string? id) => All.FirstOrDefault(e => e.Id == id);

    public static bool IsUnlocked(PetExtra e, int bestDays, CouplePlan plan) =>
        e.Premium ? Plans.PremiumPetExtras(plan) : bestDays >= e.UnlockDays;

    public static int UnlockedCount(int bestDays, CouplePlan plan) => All.Count(e => IsUnlocked(e, bestDays, plan));

    // The streak milestone that wins the next extra, if any is left to win.
    public static int? NextUnlockAt(int bestDays) =>
        All.Where(e => e.UnlockDays > bestDays).Select(e => e.UnlockDays).Min();

    // What the pet shows: only what is still unlocked, so a Premium extra comes off when Premium ends.
    public static PetOutfitDto Wears(Couple c)
    {
        string? Shown(string? id) => Find(id) is { } e && IsUnlocked(e, c.PetBestDays, c.Plan) ? id : null;
        return new PetOutfitDto(Shown(c.PetHead), Shown(c.PetNeck), Shown(c.PetFace));
    }

    public static PetExtrasDto Of(Couple c) => new(c.PetBestDays, c.Plan.ToString().ToLowerInvariant(), Wears(c),
        All.Select(e => new PetExtraDto(e.Id, SlotName(e.Slot), e.UnlockDays, e.Premium, IsUnlocked(e, c.PetBestDays, c.Plan)))
            .ToList());

    public static string SlotName(PetSlot slot) => slot.ToString().ToLowerInvariant();
}
