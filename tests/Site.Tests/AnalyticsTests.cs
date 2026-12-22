using System.Text.Json;

namespace Site.Tests;

public class AnalyticsTests(SiteApp app) : IClassFixture<SiteApp>
{
    static readonly DateTimeOffset Noon = new(2026, 6, 10, 10, 0, 0, TimeSpan.Zero);
    static int _views;

    Task<bool> Send(object? report = null, string ip = "1.2.3.4", DateTimeOffset? now = null, string ua = SiteApp.Chrome, bool isPage = true)
    {
        var fields = new Dictionary<string, object?> { ["v"] = $"view-{Interlocked.Increment(ref _views):d16}", ["p"] = "/", ["d"] = 20000, ["s"] = 50 };
        foreach (var p in JsonSerializer.SerializeToElement(report ?? new { }).EnumerateObject()) fields[p.Name] = p.Value;
        return app.Get<Analytics>().Pulse(JsonSerializer.SerializeToElement(fields), ip, ua, _ => Task.FromResult(isPage), now ?? Noon);
    }

    async Task<JsonElement> Report(DateTimeOffset from, DateTimeOffset to, params (string, string)[] filters) => JsonSerializer.SerializeToElement(
        await app.Get<Reports>().Report(from, to, filters.ToDictionary(f => f.Item1, f => f.Item2), DateTimeOffset.UtcNow), JsonSerializerOptions.Web);

    static (string?, int)[] Named(JsonElement list) => [.. list.EnumerateArray().Select(x => (x.GetProperty("name").GetString(), x.GetProperty("n").GetInt32()))];
    static int[] Numbers(JsonElement o, params string[] names) => [.. names.Select(n => o.GetProperty(n).GetInt32())];

    [Fact]
    public async Task Two_pages_within_half_an_hour_are_one_visit_and_later_ones_are_not()
    {
        await Send(ip: "visit");
        await Send(new { p = "/blog" }, "visit", Noon.AddMinutes(10));
        await Send(ip: "visit", now: Noon.AddHours(2));
        const string mine = "sessions where visitor = (select visitor from sessions s join views v on v.session_id = s.id where v.path = '/blog' and v.ts = $1)";
        Assert.Equal(2, await app.Count(mine, Noon.AddMinutes(10)));
    }

    [Fact]
    public async Task A_visit_across_midnight_stays_one_visit_although_the_salt_changes()
    {
        var late = new DateTimeOffset(2026, 6, 11, 23, 55, 0, TimeSpan.Zero);
        await Send(ip: "9.9.9.9", now: late);
        await Send(new { p = "/blog" }, "9.9.9.9", late.AddMinutes(10));
        Assert.Equal(1, await app.Count("sessions where started >= $1 and started < $2", late, late.AddHours(1)));
        Assert.Equal(2, await app.Count("views where ts >= $1 and ts < $2", late, late.AddHours(1)));
    }

    [Fact]
    public async Task No_address_or_browser_name_is_stored_anywhere_and_old_salts_are_deleted()
    {
        var day = new DateTimeOffset(2026, 7, 20, 12, 0, 0, TimeSpan.Zero);
        await Send(ip: "203.0.113.77", now: day);
        app.Get<HitLog>().Add("/x", 200, 1, SiteApp.Chrome, null, day);
        foreach (var table in (string[])["sessions", "views", "events", "hits", "clicks", "salts"])
            Assert.Equal(0, await app.Count($"{table} t where t::text like '%203.0.113.77%' or t::text like '%AppleWebKit%'"));

        var date = new DateOnly(2026, 7, 20);
        await app.Get<Analytics>().Housekeeping(day.AddDays(1));
        Assert.Equal(1, await app.Count("salts where day = $1", date));
        await app.Get<Analytics>().Housekeeping(day.AddDays(2));
        Assert.Equal(0, await app.Count("salts where day = $1", date));
    }

    [Fact]
    public async Task Repeat_reports_raise_a_view_and_never_lower_it()
    {
        const string v = "same-view-000000000001";
        await Send(new { v, d = 5000, s = 30, x = new { work = 1000 } });
        await Send(new { v, d = 60000, s = 90, x = new { work = 7000 } });
        await Send(new { v, d = 100, s = 1, x = new { work = 5 } });
        var row = await app.Sql.One("select engaged, scroll, (select ms from reading where view_id = id) as ms from views where id = $1", v);
        Assert.Equal([60000, 90, 7000], row.Values.Select(Convert.ToInt32));
    }

    [Fact]
    public async Task The_same_view_reported_twice_at_once_counts_once()
    {
        await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => Send(new { v = "twin-view-000000000001" }, "twin")));
        Assert.Equal(1, await app.Count("views where id = 'twin-view-000000000001'"));
    }

    [Fact]
    public async Task Junk_is_refused_without_an_error()
    {
        var analytics = app.Get<Analytics>();
        foreach (var junk in (string[])["null", "1", "\"x\"", "[]", "{}", """{"v":"short","p":"/"}""", """{"v":"xxxxxxxxxxxxxxxxxxxx","p":"no-slash"}""", """{"v":"'; drop table views; --","p":"/"}""", """{"v":5,"p":{}}"""])
            Assert.False(await analytics.Pulse(JsonDocument.Parse(junk).RootElement, "junk", SiteApp.Chrome, _ => Task.FromResult(true), Noon), junk);
        Assert.False(await Send(isPage: false));
        Assert.False(await Send(ua: "Googlebot/2.1"));
        // A real view with nonsense in every other field is kept, without the nonsense.
        var odd = JsonDocument.Parse("""{"v":"odd-view-00000000001","p":"/","e":"nope","c":{"a":1},"x":{"a":"NaN","b\u0000c":5},"m":{"lcp":"fast","cls":-1,"inp":1e99},"d":1e300,"s":-4,"q":[],"r":"::","l":"\ud800","t":7}""").RootElement;
        Assert.True(await analytics.Pulse(odd, "odd", SiteApp.Chrome, _ => Task.FromResult(true), Noon));
        var row = await app.Sql.One("select scroll, lcp, cls, inp from views where id = 'odd-view-00000000001'");
        Assert.Equal([0, null, null, null], row.Values);
    }

    [Fact]
    public async Task Source_country_and_device_are_worked_out()
    {
        await Send(new { r = "https://www.linkedin.com/feed", z = "Africa/Johannesburg", w = 1400 }, "li", Noon.AddDays(3));
        var s = await app.Sql.One("select channel, country, browser, os, device from sessions where started = $1", Noon.AddDays(3));
        Assert.Equal(["Social", "ZA", "Chrome", "Windows", "Computer"], s.Values);
    }

    [Fact]
    public async Task Totals_filters_and_the_period_before_add_up()
    {
        var from = new DateTimeOffset(2025, 1, 10, 0, 0, 0, TimeSpan.Zero);
        var to = from.AddDays(1);
        await Send(new { z = "Africa/Johannesburg", e = new object?[] { new[] { "CV opened", null } } }, "a", from.AddHours(1));
        await Send(new { z = "Europe/London", d = 1000 }, "b", from.AddHours(2));
        await Send(new { p = "/blog" }, "b", from.AddHours(2.2));
        await Send(new { z = "Europe/London", d = 1000 }, "c", from.AddHours(3));
        await Send(ip: "z", now: from.AddHours(-5));

        var r = await Report(from, to);
        Assert.Equal([3, 3, 4, 1, 1], Numbers(r.GetProperty("now"), "visitors", "visits", "views", "cv", "bounced"));
        Assert.Equal(1, r.GetProperty("before").GetProperty("visitors").GetInt32());
        Assert.Equal(3, r.GetProperty("series").EnumerateArray().Sum(p => p.GetProperty("visitors").GetInt32()));
        Assert.Equal([("GB", 2), ("ZA", 1)], Named(r.GetProperty("countries")));
        var flow = Assert.Single(r.GetProperty("flows").EnumerateArray());
        Assert.Equal(("/", "/blog"), (flow.GetProperty("from").GetString(), flow.GetProperty("to").GetString()));

        var british = await Report(from, to, ("country", "GB"), ("path", "/blog"));
        Assert.Equal([1, 1], Numbers(british.GetProperty("now"), "visitors", "views"));
        var attack = await Report(from, to, ("country", "' or 1=1 --"), ("nonsense", "x"));
        Assert.Equal(0, attack.GetProperty("now").GetProperty("visitors").GetInt32());
    }

    [Fact]
    public async Task The_server_log_splits_people_bots_broken_links_and_break_in_attempts()
    {
        var from = new DateTimeOffset(2025, 3, 1, 0, 0, 0, TimeSpan.Zero);
        var log = app.Get<HitLog>();
        const string cv = "/Stephan-Bredenhann-CV.pdf";
        await log.Store([
            log.Make(cv, 200, 3, SiteApp.Chrome, null, from.AddMinutes(1)), log.Make(cv, 200, 3, "Googlebot", null, from.AddMinutes(1)),
            log.Make("/old", 404, 3, SiteApp.Chrome, "https://a.example/x?q=secret", from.AddMinutes(1)), log.Make("/wp-login.php", 404, 3, "curl/8", null, from.AddMinutes(1)),
        ]);
        var server = (await Report(from, from.AddHours(1))).GetProperty("server");
        Assert.Equal([1, 1, 1], Numbers(server.GetProperty("counts"), "people", "bots", "probes"));
        var missing = Assert.Single(server.GetProperty("missing").EnumerateArray());
        Assert.Equal(("/old", "a.example/x"), (missing.GetProperty("name").GetString(), missing.GetProperty("referrer").GetString()));
    }

    [Fact]
    public async Task Click_map_live_list_and_clean_up()
    {
        var now = DateTimeOffset.UtcNow;
        await Send(new { c = new object?[] { new object?[] { "work", 500, 250, "Open the app" }, new object?[] { "landing", 5000, -3, null } } }, "click", now);
        var map = JsonSerializer.SerializeToElement(await app.Get<Reports>().ClickMap("/", now.AddHours(-1), now.AddHours(1), "Computer"));
        Assert.Equal([("landing", 1000, 0), ("work", 500, 250)], map.GetProperty("points").EnumerateArray()
            .Select(p => (p.GetProperty("section").GetString(), p.GetProperty("x").GetInt32(), p.GetProperty("y").GetInt32())).Order());
        Assert.Equal(1, map.GetProperty("idle").GetInt32());

        var analytics = app.Get<Analytics>();
        Assert.Single(await analytics.ActiveNow(now));
        Assert.Empty(await analytics.ActiveNow(now.AddMinutes(2)));

        var log = app.Get<HitLog>();
        await log.Store([log.Make("/ancient", 200, 1, SiteApp.Chrome, null, now.AddDays(-100))]);
        await analytics.Housekeeping(now);
        Assert.Equal(0, await app.Count("hits where path = '/ancient'"));
    }
}

public class AgentTests
{
    [Theory]
    [InlineData("google.co.za", "Search"), InlineData("chatgpt.com", "AI assistant"), InlineData("mail.google.com", "Email"), InlineData("lnkd.in", "Social")]
    [InlineData("notgoogle.com.evil.net", "Other sites"), InlineData(null, "Direct")]
    public void Channels(string? host, string channel) => Assert.Equal(channel, Agents.Channel(host, null));

    [Fact]
    public void Bots_and_devices()
    {
        Assert.Equal("ai", Agents.FindBot("Mozilla/5.0 (compatible; GPTBot/1.3)")?.Kind);
        Assert.Null(Agents.FindBot(SiteApp.Chrome));
        Assert.Equal("Phone", Agents.Describe("Mozilla/5.0 (iPhone) Mobile Safari", 390).Device);
    }

    [Theory]
    [InlineData("/wp-login.php", true), InlineData("/.env", true), InlineData("/blog/environment", false), InlineData("/resume", false)]
    public void Probes(string path, bool probe) => Assert.Equal(probe, Agents.Probe.IsMatch(path));
}
