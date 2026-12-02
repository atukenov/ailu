using Ailu.Api.Data;
using Ailu.Api.Domain;

namespace Ailu.Api.Features.Billing;

public sealed record PlanDto(string Plan, PlanLimits Limits);

// The plans table (Domain/Plans.cs) as the app's paywall shows it: what Free, Plus and Premium each allow.
// It is the same for everyone, so it needs no sign-in, and the app can cache it.
public static class PlanEndpoints
{
    public static void Map(IEndpointRouteBuilder app) =>
        app.MapGet("/v1/plans", () => Results.Ok(Plans.Table.OrderBy(p => p.Key)
                .Select(p => new PlanDto(p.Key.ToString().ToLowerInvariant(), p.Value)).ToList()))
            .WithTags("Billing").AllowAnonymous();
}
