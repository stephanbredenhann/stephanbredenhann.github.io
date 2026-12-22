using System.Globalization;
using System.Net.Http.Json;

namespace Site;

/// <summary>How far the crowdfunded road is.</summary>
public sealed record Road(long Raised, long Goal)
{
    /// <summary>Thousands apart, as rand amounts are written here.</summary>
    public static string Number(long n) => n.ToString("#,0", CultureInfo.InvariantCulture).Replace(',', '\u00a0');
}

/// <summary>Reads the public figures of the paving project now and then, so the homepage is right without anyone editing it.</summary>
public sealed class RoadFund(IHttpClientFactory http, IConfiguration config, ILogger<RoadFund> log) : BackgroundService
{
    sealed record Figures(long TotalRaised);
    const long Goal = 2_000_000;

    /// <summary>As it was on 22 December 2026, until the first answer comes in.</summary>
    public Road Now { get; private set; } = new(1_922_500, Goal);

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        if (config["ROAD_STATS_URL"] is not { Length: > 0 } url) return;
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(30));
        do
        {
            try
            {
                using var client = http.CreateClient();
                client.Timeout = TimeSpan.FromSeconds(20);
                // A number that cannot be right is worse than an old one.
                if (await client.GetFromJsonAsync<Figures>(url, stop) is { TotalRaised: > 0 } f) Now = new(f.TotalRaised, Goal);
            }
            catch (Exception e) when (!stop.IsCancellationRequested) { log.LogWarning("No new road figures: {Reason}", e.Message); }
        }
        while (await timer.WaitForNextTickAsync(stop).AsTask().ContinueWith(t => t.IsCompletedSuccessfully && t.Result, CancellationToken.None));
    }
}
