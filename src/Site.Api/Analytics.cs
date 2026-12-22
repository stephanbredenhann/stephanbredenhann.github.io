using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Channels;
using Npgsql;

namespace Site;

public sealed record LiveEvent(DateTimeOffset Ts, string Type, string Path, string? Name, string? Detail, string? Country, string? Device);

/// <summary>Tells the admin's live page what just happened.</summary>
public sealed class Live
{
    public event Action<LiveEvent>? Happened;
    public bool Watched => Happened is not null;
    public void Tell(LiveEvent e) => Happened?.Invoke(e);
}

/// <summary>
/// Stores what the browser reports (POST /api/pulse) without anything that identifies a person: no cookie, no IP
/// address, no full user agent.
/// </summary>
public sealed partial class Analytics(NpgsqlDataSource source, Sql sql, Live live, SiteOptions site)
{
    static readonly TimeSpan SessionGap = TimeSpan.FromMinutes(30);
    const int FourHours = 4 * 3600000;

    static readonly Dictionary<string, string> CountryOfZone =
        JsonSerializer.Deserialize<Dictionary<string, string[]>>(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Assets/timezones.json")))!
            .SelectMany(c => c.Value.Select(zone => (zone, code: c.Key))).ToDictionary(x => x.zone, x => x.code);

    [GeneratedRegex("^[a-z0-9-]{16,40}$")]
    private static partial Regex ViewId { get; }

    /// <summary>False when the report is not worth keeping: malformed, a bot, or a page that does not exist.</summary>
    public async Task<bool> Pulse(JsonElement p, string ip, string ua, Func<string, Task<bool>> isPage, DateTimeOffset now)
    {
        if (p.ValueKind != JsonValueKind.Object || Agents.FindBot(ua) is not null) return false;
        var id = Text(p, "v", 41);
        var path = Text(p, "p", 200);
        if (id is null || !ViewId.IsMatch(id) || path is null || path[0] != '/' || !await isPage(path)) return false;

        await using var db = await source.OpenConnectionAsync();
        await using var tx = await db.BeginTransactionAsync();
        async Task Run(string text, params object?[] args)
        {
            await using var cmd = Sql.Bind(new NpgsqlCommand(text, db, tx), args);
            await cmd.ExecuteNonQueryAsync();
        }
        async Task<object?> Value(string text, params object?[] args)
        {
            await using var cmd = Sql.Bind(new NpgsqlCommand(text, db, tx), args);
            return await cmd.ExecuteScalarAsync();
        }

        // A page can report twice at the same moment while it closes. One at a time, or it would count as two views.
        await Run("select pg_advisory_xact_lock(hashtextextended($1, 1))", id);
        var known = (string?)await Value("select path from views where id = $1", id);
        if (known is not null && known != path) return false;
        long session;
        if (known is null)
        {
            var today = DateOnly.FromDateTime(now.UtcDateTime);
            var visitor = await Fingerprint(today, ip, ua);
            // Yesterday's hash too, so a visit across midnight stays one visit.
            var before = now.TimeOfDay < SessionGap ? await Fingerprint(today.AddDays(-1), ip, ua) : visitor;
            await Run("select pg_advisory_xact_lock(hashtextextended($1, 2))", visitor);
            session = (long?)await Value("select id from sessions where visitor = any($1) and last > $2 order by last desc limit 1", new[] { visitor, before }, now - SessionGap)
                ?? (long)(await Value(
                    """
                    insert into sessions (visitor, started, last, channel, referrer, source, medium, campaign, country, lang, device, browser, os, screen, theme)
                    values ($1, $2, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning id
                    """, Describe(p, visitor, ua, now)))!;
            await Run("insert into views (id, session_id, ts, path, engaged, scroll) values ($1, $2, $3, $4, 0, 0)", id, session, now, path);
        }
        else session = (long)(await Value("select session_id from views where id = $1", id))!;

        var m = p.TryGetProperty("m", out var vitals) ? vitals : default;
        await Run("update sessions set last = greatest(last, $2) where id = $1", session, now);
        await Run(
            """
            update views set engaged = greatest(engaged, $2), scroll = greatest(scroll, $3), lcp = coalesce($4, lcp), cls = coalesce($5, cls),
              inp = coalesce($6, inp), fcp = coalesce($7, fcp), ttfb = coalesce($8, ttfb) where id = $1
            """, id, Int(p, "d", FourHours), Int(p, "s", 100), Metric(m, "lcp", 60000), Metric(m, "cls", 10), Metric(m, "inp", 60000), Metric(m, "fcp", 60000), Metric(m, "ttfb", 60000));

        var reading = new Dictionary<string, int>();
        if (p.TryGetProperty("x", out var x) && x.ValueKind == JsonValueKind.Object)
            foreach (var s in x.EnumerateObject().Take(40)) reading[Clean(s.Name, 60)] = Int(s.Value, FourHours);
        if (reading.Count > 0)
            await Run("insert into reading (view_id, section, ms) select $1, * from unnest($2::text[], $3::int[]) on conflict (view_id, section) do update set ms = greatest(reading.ms, excluded.ms)",
                id, reading.Keys.ToArray(), reading.Values.ToArray());

        var events = List(p, "e", 30).Select(e => (Name: Text(At(e, 0), 40), Detail: Text(At(e, 1), 200))).Where(e => e.Name is not null).ToArray();
        if (events.Length > 0)
            await Run("insert into events (view_id, session_id, ts, name, detail) select $1, $2, $3, * from unnest($4::text[], $5::text[])",
                id, session, now, events.Select(e => e.Name).ToArray(), events.Select(e => e.Detail).ToArray());

        var clicks = List(p, "c", 60).Select(c => (Section: Text(At(c, 0), 60), X: Int(At(c, 1), 1000), Y: Int(At(c, 2), 1000), Label: Text(At(c, 3), 60))).Where(c => c.Section is not null).ToArray();
        if (clicks.Length > 0)
            await Run("insert into clicks (view_id, section, x, y, label) select $1, * from unnest($2::text[], $3::int[], $4::int[], $5::text[])",
                id, clicks.Select(c => c.Section).ToArray(), clicks.Select(c => c.X).ToArray(), clicks.Select(c => c.Y).ToArray(), clicks.Select(c => c.Label).ToArray());
        await tx.CommitAsync();

        if (live.Watched)
        {
            var s = await sql.One("select country, device from sessions where id = $1", session);
            var (country, device) = ((string?)s["country"], (string?)s["device"]);
            if (known is null) live.Tell(new(now, "view", path, null, null, country, device));
            foreach (var e in events) live.Tell(new(now, "event", path, e.Name, e.Detail, country, device));
        }
        return true;
    }

    object?[] Describe(JsonElement p, string visitor, string ua, DateTimeOffset now)
    {
        string? referrer = null;
        if (Uri.TryCreate(Text(p, "r", 500), UriKind.Absolute, out var from) && from.Host.Length > 0)
        {
            var host = from.Host.StartsWith("www.") ? from.Host[4..] : from.Host;
            if (host != site.Uri.Host) referrer = Clean(host, 100);
        }
        var q = p.TryGetProperty("q", out var campaign) ? campaign : default;
        var (source, medium) = (Text(q, "s", 60), Text(q, "m", 60));
        var width = Int(p, "w", 20000);
        var who = Agents.Describe(ua, width);
        return [visitor, now, Agents.Channel(referrer, medium ?? (source is null ? null : "campaign")), referrer, source, medium, Text(q, "c", 60),
            Text(p, "z", 60) is { } zone ? CountryOfZone.GetValueOrDefault(zone) : null, Text(p, "l", 12), who.Device, who.Browser, who.Os,
            width == 0 ? null : width, Text(p, "t", 10) == "light" ? "light" : "dark"];
    }

    /// <summary>
    /// One salt per day, deleted two days later. A visitor is a hash of salt, address and browser, so the same person is
    /// one visitor today and a stranger tomorrow, and once the salt is gone nobody can work backwards.
    /// </summary>
    async Task<string> Fingerprint(DateOnly day, string ip, string ua)
    {
        await sql.Run("insert into salts (day, value) values ($1, $2) on conflict do nothing", day, Convert.ToHexString(RandomNumberGenerator.GetBytes(24)));
        var salt = (await sql.One("select value from salts where day = $1", day)).Get<string>("value");
        return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes($"{salt}|{ip}|{ua}")))[..20];
    }

    public Task<List<Row>> ActiveNow(DateTimeOffset now) => sql.Rows(
        """
        select s.id, s.country, s.device, s.browser, s.channel, s.referrer, s.started,
          (select path from views where session_id = s.id order by ts desc limit 1) as path
        from sessions s where s.last > $1 order by s.last desc limit 100
        """, now.AddMinutes(-1));

    public async Task Housekeeping(DateTimeOffset now)
    {
        await sql.Run("delete from hits where ts < $1", now.AddDays(-site.HitsRetentionDays));
        await sql.Run("delete from logins where expires_at < $1", now);
        await sql.Run("delete from access_requests where ts < $1", now.AddYears(-1));
        await sql.Run("delete from salts where day < $1", DateOnly.FromDateTime(now.UtcDateTime).AddDays(-1));
    }

    // ---- Reading a report that anyone on the internet could have written by hand.

    // Postgres text cannot hold a NUL.
    static string Clean(string s, int max) => (s.Length > max ? s[..max] : s).Replace("\0", "");
    static string? Text(JsonElement e, int max)
    {
        if (e.ValueKind != JsonValueKind.String) return null;
        try { return Clean(e.GetString()!, max) is { Length: > 0 } s ? s : null; }
        catch (InvalidOperationException) { return null; } // half a surrogate pair
    }
    static string? Text(JsonElement o, string name, int max) => o.ValueKind == JsonValueKind.Object && o.TryGetProperty(name, out var e) ? Text(e, max) : null;
    static double? Number(JsonElement e) => e.ValueKind == JsonValueKind.Number && e.TryGetDouble(out var d) && double.IsFinite(d) ? d : null;
    static int Int(JsonElement e, int max) => Number(e) is > 0 and var d ? (int)Math.Min(max, Math.Round(d)) : 0;
    static int Int(JsonElement o, string name, int max) => o.TryGetProperty(name, out var e) ? Int(e, max) : 0;
    static double? Metric(JsonElement o, string name, double max) =>
        o.ValueKind == JsonValueKind.Object && o.TryGetProperty(name, out var e) && Number(e) is >= 0 and var d && d <= max ? d : null;
    static IEnumerable<JsonElement> List(JsonElement o, string name, int max) =>
        o.TryGetProperty(name, out var e) && e.ValueKind == JsonValueKind.Array ? e.EnumerateArray().Take(max) : [];
    static JsonElement At(JsonElement e, int i) => e.ValueKind == JsonValueKind.Array && i < e.GetArrayLength() ? e[i] : default;
}

/// <summary>
/// The server's own log: every page-like request, script or no script. This is where crawlers, direct PDF hits and
/// broken links show up. Written in the background so no visitor waits for it.
/// </summary>
public sealed class HitLog(Sql sql, SiteOptions site, ILogger<HitLog> log) : BackgroundService
{
    readonly Channel<Hit> _queue = Channel.CreateBounded<Hit>(new BoundedChannelOptions(5000) { FullMode = BoundedChannelFullMode.DropWrite });

    public void Add(string path, int status, double ms, string ua, string? referrer, DateTimeOffset now) => _queue.Writer.TryWrite(Make(path, status, ms, ua, referrer, now));

    public Hit Make(string path, int status, double ms, string ua, string? referrer, DateTimeOffset now)
    {
        var bot = Agents.FindBot(ua);
        string? from = null;
        // Never the query string: it can hold what someone searched for.
        if (Uri.TryCreate(referrer, UriKind.Absolute, out var u)) from = Cut(u.Authority == site.Uri.Authority ? u.AbsolutePath : u.Host + u.AbsolutePath);
        return new() { Ts = now, Path = Cut(path), Status = status, Ms = ms, Bot = bot?.Name, Kind = status == 404 && Agents.Probe.IsMatch(path) ? "probe" : bot?.Kind, Referrer = from };
    }
    static string Cut(string s) => (s.Length > 200 ? s[..200] : s).Replace("\0", "");

    public Task Store(IReadOnlyCollection<Hit> hits) => sql.Run(
        """
        insert into hits (ts, path, status, ms, bot, kind, referrer)
        select * from unnest($1::timestamptz[], $2::text[], $3::int[], $4::float8[], $5::text[], $6::text[], $7::text[])
        """, hits.Select(h => h.Ts).ToArray(), hits.Select(h => h.Path).ToArray(), hits.Select(h => h.Status).ToArray(), hits.Select(h => h.Ms).ToArray(),
        hits.Select(h => h.Bot).ToArray(), hits.Select(h => h.Kind).ToArray(), hits.Select(h => h.Referrer).ToArray());

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        // Ends when StopAsync completes the queue, so the last requests before a deploy are kept.
        while (await _queue.Reader.WaitToReadAsync(CancellationToken.None))
        {
            var batch = new List<Hit>();
            while (batch.Count < 500 && _queue.Reader.TryRead(out var hit)) batch.Add(hit);
            try { await Store(batch); }
            catch (Exception e) { log.LogError(e, "Lost {Count} log lines", batch.Count); }
        }
    }

    public override async Task StopAsync(CancellationToken stop)
    {
        _queue.Writer.TryComplete();
        if (ExecuteTask is { } running) await Task.WhenAny(running, Task.Delay(3000, stop));
        await base.StopAsync(stop);
    }
}

public sealed class Housekeeper(Analytics analytics, Access access, ILogger<Housekeeper> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        do
        {
            try
            {
                await analytics.Housekeeping(DateTimeOffset.UtcNow);
                await access.Retry(DateTimeOffset.UtcNow);
            }
            catch (Exception e) { log.LogError(e, "Housekeeping failed"); }
        }
        while (await timer.WaitForNextTickAsync(stop).AsTask().ContinueWith(t => t.IsCompletedSuccessfully && t.Result));
    }
}
