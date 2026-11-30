using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Ailu.Api.Data;
using Ailu.Api.Features.Auth;
using Ailu.Api.Features.Pings;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Ailu.Api.Tests;

public class PingTests
{
    private static async Task<string?> Code(HttpResponseMessage res) =>
        (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString();

    private static Task<HttpResponseMessage> Ping(HttpClient c, string kind = "thinking") =>
        c.PostAsJsonAsync("/v1/couple/pings", new { kind });

    private static async Task Devices(HttpClient a, HttpClient b)
    {
        (await a.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-a", platform = "ios" })).EnsureSuccessStatusCode();
        (await b.PutAsJsonAsync("/v1/me/devices", new { pushToken = "token-b", platform = "android" })).EnsureSuccessStatusCode();
    }

    // Moves every ping back in time, since the access tokens wouldn't outlive a clock jump.
    private static async Task Age(ApiFactory api, TimeSpan by)
    {
        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AiluDb>();
        await db.Pings.ExecuteUpdateAsync(s => s.SetProperty(p => p.CreatedAt, p => p.CreatedAt - by));
    }

    [Fact]
    public async Task Thinking_of_you_reaches_the_partner_as_a_push_and_an_animation_until_seen()
    {
        await using var api = await ApiFactory.StartAsync(); // 11:00 in Almaty
        var (a, b) = await api.PairAsync();
        await Devices(a, b);
        (await a.PatchAsJsonAsync("/v1/me", new { birthDate = "1997-03-08", gender = "male", married = false })).EnsureSuccessStatusCode();

        var mine = (await (await Ping(a)).EnsureSuccessStatusCode().Content.ReadFromJsonAsync<PingState>())!;
        Assert.False(mine.CanThink);
        Assert.NotNull(mine.NextThinkingAt);
        Assert.Equal(PingEndpoints.ThinkingPerDay - 1, mine.ThinkingLeftToday);
        Assert.Null(mine.LastSent!.SeenAt);

        var push = Assert.Single(api.Push.Sent);
        Assert.Equal("token-b", push.To);
        Assert.Equal("Алмаз думает о тебе 💗", push.Title);
        Assert.Contains("Он скучает", push.Body);

        var hers = (await b.GetFromJsonAsync<PingState>("/v1/couple/pings"))!;
        var incoming = Assert.Single(hers.Incoming);
        Assert.Equal("thinking", incoming.Kind);
        Assert.False(incoming.FromMe);
        Assert.True(hers.CanThink); // her own limit is separate

        hers = (await (await b.PostAsync("/v1/couple/pings/seen", null)).EnsureSuccessStatusCode().Content.ReadFromJsonAsync<PingState>())!;
        Assert.Empty(hers.Incoming);
        mine = (await a.GetFromJsonAsync<PingState>("/v1/couple/pings"))!;
        Assert.NotNull(mine.LastSent!.SeenAt);
    }

    [Fact]
    public async Task Pings_are_spaced_out_and_capped_for_the_day()
    {
        await using var api = await ApiFactory.StartAsync();
        var (a, _) = await api.PairAsync();
        (await Ping(a)).EnsureSuccessStatusCode();

        var tooSoon = await Ping(a);
        Assert.Equal(HttpStatusCode.TooManyRequests, tooSoon.StatusCode);
        var problem = await tooSoon.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("ping_too_soon", problem.GetProperty("code").GetString());
        Assert.True(problem.TryGetProperty("retryAt", out _));

        for (var i = 1; i < PingEndpoints.ThinkingPerDay; i++)
        {
            await Age(api, PingEndpoints.Gap);
            (await Ping(a)).EnsureSuccessStatusCode();
        }
        await Age(api, PingEndpoints.Gap);
        var state = (await a.GetFromJsonAsync<PingState>("/v1/couple/pings"))!;
        Assert.Equal(0, state.ThinkingLeftToday);
        Assert.False(state.CanThink);
        Assert.Equal("ping_too_soon", await Code(await Ping(a)));
    }

    [Fact]
    public async Task Wake_up_goes_once_a_morning_and_only_in_the_morning()
    {
        await using var api = await ApiFactory.StartAsync(); // 11:00 in Almaty
        var (a, b) = await api.PairAsync();
        await Devices(a, b);
        (await b.PatchAsJsonAsync("/v1/me", new { birthDate = "1999-07-01", gender = "female", married = false })).EnsureSuccessStatusCode();

        var state = (await (await Ping(b, "wake_up")).EnsureSuccessStatusCode().Content.ReadFromJsonAsync<PingState>())!;
        Assert.False(state.CanWakeUp);
        Assert.Equal("sent_today", state.WakeUpBlocked);
        Assert.True(state.CanThink); // a wake-up doesn't use up "thinking of you"
        var push = Assert.Single(api.Push.Sent);
        Assert.Equal("token-a", push.To);
        Assert.Equal("Нурай: «Доброе утро!» ☀️", push.Title);
        Assert.Contains("Она уже проснулась", push.Body);
        Assert.Equal("wake_up_sent_today", await Code(await Ping(b, "wake_up")));

        var his = (await a.GetFromJsonAsync<PingState>("/v1/couple/pings"))!;
        Assert.Equal("wake_up", Assert.Single(his.Incoming).Kind);
    }

    [Fact]
    public async Task Wake_up_is_refused_in_the_afternoon()
    {
        await using var api = await ApiFactory.StartAsync();
        api.Clock.SetUtcNow(new DateTimeOffset(2026, 10, 1, 14, 0, 0, TimeSpan.FromHours(5)).ToUniversalTime());
        var (a, _) = await api.PairAsync();
        var state = (await a.GetFromJsonAsync<PingState>("/v1/couple/pings"))!;
        Assert.False(state.CanWakeUp);
        Assert.Equal("not_morning", state.WakeUpBlocked);
        Assert.Equal("wake_up_not_morning", await Code(await Ping(a, "wake_up")));
        Assert.Equal("invalid_kind", await Code(await Ping(a, "poke")));
    }

    [Fact]
    public async Task No_push_at_night_or_when_the_partner_turned_ping_pushes_off()
    {
        await using var api = await ApiFactory.StartAsync();
        api.Clock.SetUtcNow(new DateTimeOffset(2026, 10, 1, 23, 30, 0, TimeSpan.FromHours(5)).ToUniversalTime());
        var (a, b) = await api.PairAsync();
        await Devices(a, b);

        (await Ping(a)).EnsureSuccessStatusCode();
        Assert.Empty(api.Push.Sent); // night: it waits in the app
        Assert.Single((await b.GetFromJsonAsync<PingState>("/v1/couple/pings"))!.Incoming);

        api.Clock.SetUtcNow(new DateTimeOffset(2026, 10, 2, 7, 30, 0, TimeSpan.FromHours(5)).ToUniversalTime());
        (a, b) = await api.PairAsync("+77010000003", "+77010000004");
        await Devices(a, b);
        var me = (await (await b.PatchAsJsonAsync("/v1/me", new { pingPush = false })).Content.ReadFromJsonAsync<UserDto>())!;
        Assert.False(me.PingPush);
        (await Ping(a, "wake_up")).EnsureSuccessStatusCode();
        (await Ping(a)).EnsureSuccessStatusCode();
        Assert.Empty(api.Push.Sent);
        Assert.Equal(2, (await b.GetFromJsonAsync<PingState>("/v1/couple/pings"))!.Incoming.Count);
    }

    [Theory]
    [InlineData(PingKind.Thinking, "kk", "Алмаз сізді ойлап отыр 💗")]
    [InlineData(PingKind.WakeUp, "kk", "Алмаз: «Қайырлы таң!» ☀️")]
    [InlineData(PingKind.Thinking, "ru", "Алмаз думает о тебе 💗")]
    public void Push_is_in_the_partners_language(PingKind kind, string locale, string title)
    {
        var from = new User { Name = "Алмаз" };
        var to = new User { Locale = locale };
        Assert.Equal(title, PingEndpoints.PushText(kind, from, to).Title);
        Assert.Contains("Скучает", PingEndpoints.PushText(PingKind.Thinking, from, new User()).Body);
    }
}
