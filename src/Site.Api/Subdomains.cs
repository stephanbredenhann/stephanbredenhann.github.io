using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace Site;

public sealed record Subdomain(string Name, string[] Leads, string? At);
public sealed record SubdomainReport(string Zone, List<Subdomain> Live, List<string> Gone, List<string> Wildcards, int Unchecked, string[] Sources, bool Reached);

/// <summary>
/// Names under a domain. DNS never gives a list, but every certificate a browser accepts is published, with the names on
/// it. So this reads those public logs, adds the usual names, and asks DNS which of them still lead somewhere.
/// </summary>
public sealed partial class Subdomains(IResolver resolver, IHttpClientFactory http, IMemoryCache cache, ILogger<Subdomains> log)
{
    const int Most = 400;
    // The logs are slow and shared by everyone; two searches at a time is plenty.
    readonly SemaphoreSlim _line = new(2);

    [GeneratedRegex(@"^(\*\.)?([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z0-9-]{2,63}$")] private static partial Regex Host { get; }

    public async Task<SubdomainReport> Find(string zone, CancellationToken stop)
    {
        if (cache.TryGetValue(("names", zone), out SubdomainReport? known)) return known!;
        await _line.WaitAsync(stop);
        try
        {
            if (cache.TryGetValue(("names", zone), out known)) return known!;
            using var limit = CancellationTokenSource.CreateLinkedTokenSource(stop);
            limit.CancelAfter(TimeSpan.FromSeconds(28));
            var logs = await Task.WhenAll(
                Read("crt.sh", $"https://crt.sh/?q=%25.{zone}&output=json", e => e.GetProperty("name_value").GetString()!.Split('\n'), limit.Token),
                Read("Cert Spotter", $"https://api.certspotter.com/v1/issuances?domain={zone}&include_subdomains=true&expand=dns_names", e => e.GetProperty("dns_names").EnumerateArray().Select(n => n.GetString()!), limit.Token));
            var report = await Check(zone, logs.SelectMany(l => l.Names), [.. logs.Where(l => l.Ok).Select(l => l.Source)], stop);
            // A search that missed a log is worth repeating soon.
            cache.Set(("names", zone), report, new MemoryCacheEntryOptions { AbsoluteExpirationRelativeToNow = logs.All(l => l.Ok) ? TimeSpan.FromHours(1) : TimeSpan.FromMinutes(1), Size = 5 });
            return report;
        }
        finally { _line.Release(); }
    }

    async Task<(string Source, bool Ok, List<string> Names)> Read(string source, string url, Func<JsonElement, IEnumerable<string>> names, CancellationToken stop)
    {
        try
        {
            using var client = http.CreateClient();
            client.MaxResponseContentBufferSize = 25_000_000;
            using var answer = await client.GetAsync(url, stop);
            answer.EnsureSuccessStatusCode();
            using var json = JsonDocument.Parse(await answer.Content.ReadAsByteArrayAsync(stop));
            return (source, true, [.. json.RootElement.EnumerateArray().SelectMany(names).Distinct()]);
        }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or JsonException or InvalidOperationException or KeyNotFoundException)
        {
            log.LogInformation("{Source} gave no certificates: {Reason}", source, e.Message);
            return (source, false, []);
        }
    }

    public async Task<SubdomainReport> Check(string zone, IEnumerable<string> found, string[] sources, CancellationToken stop)
    {
        var all = found.Select(n => n.Trim().TrimEnd('.').ToLowerInvariant()).Where(n => n.EndsWith("." + zone, StringComparison.Ordinal) && Host.IsMatch(n)).Distinct().ToList();
        var wildcards = all.Where(n => n.StartsWith("*.", StringComparison.Ordinal)).Order().ToList();
        // Shallow names first: with a very long list those are the ones people look for.
        var names = all.Where(n => n[0] != '*').Concat(wildcards.Select(w => w[2..]).Where(w => w != zone)).Union(Dns.Common.Select(c => $"{c}.{zone}")).OrderBy(n => n.Count(c => c == '.')).ThenBy(n => n, StringComparer.Ordinal).ToList();
        var logged = all.ToHashSet();
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(stop);
        limit.CancelAfter(TimeSpan.FromSeconds(15));
        var any = await resolver.Ask($"sb-{Guid.NewGuid():N}"[..20] + $".{zone}", 1, limit.Token);
        var catchAll = any.Records.Where(e => e.Type is "A" or "CNAME").Select(e => e.Value).ToHashSet();
        var checkedNames = await Task.WhenAll(names.Take(Most).Select(async n =>
        {
            var four = await resolver.Ask(n, 1, limit.Token);
            var six = four.Records.Count == 0 ? await resolver.Ask(n, 28, limit.Token) : four;
            var leads = four.Records.Concat(six.Records).Where(e => e.Type is "A" or "AAAA" or "CNAME").ToList();
            // An alias says more than the addresses behind it.
            var own = leads.Where(e => e.Name == n && e.Type == "CNAME").Select(e => e.Value.TrimEnd('.')).Distinct().ToArray();
            return (Name: n, Leads: own.Length > 0 ? own : [.. leads.Where(e => e.Type != "CNAME").Select(e => e.Value).Distinct().Take(4)], At: leads.Select(e => Dns.Provider(e.Value)).FirstOrDefault(p => p is not null), Silent: four.Code == "Timeout");
        }));
        return new(zone,
            // Where every name answers, a guessed one proves nothing. A name on a certificate does exist.
            [.. checkedNames.Where(c => c.Leads.Length > 0 && (catchAll.Count == 0 || logged.Contains(c.Name))).Select(c => new Subdomain(c.Name, c.Leads, c.At)).OrderBy(c => c.Name, StringComparer.Ordinal)],
            [.. checkedNames.Where(c => c.Leads.Length == 0 && !c.Silent && logged.Contains(c.Name)).Select(c => c.Name).Order(StringComparer.Ordinal)],
            wildcards, Math.Max(0, names.Count - Most) + checkedNames.Count(c => c.Silent && logged.Contains(c.Name)), sources, sources.Length > 0);
    }
}
