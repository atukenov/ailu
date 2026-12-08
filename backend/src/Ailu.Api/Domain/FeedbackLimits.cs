namespace Ailu.Api.Domain;

// "Write to us" limits. A message is a few words to a page; the pace keeps one person (or a stuck
// retry loop) from filling the team's inbox: one message a minute and a handful a day is plenty for
// a real report.
public static class FeedbackLimits
{
    public const int MinLength = 3;
    public const int MaxLength = 2000;
    public static readonly TimeSpan Gap = TimeSpan.FromMinutes(1);
    public const int PerDay = 5;
    public static readonly string[] Categories = ["bug", "idea", "other"];
}
