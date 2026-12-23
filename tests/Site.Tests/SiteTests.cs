using System.Net.Http.Headers;
using System.Text.RegularExpressions;

namespace Site.Tests;

public class SiteTests(SiteApp app) : IClassFixture<SiteApp>
{
    [Fact]
    public async Task Nothing_outside_the_site_can_be_read()
    {
        foreach (var path in (string[])["/../appsettings.json", "/%2e%2e/appsettings.json", "/..%2f..%2fetc/passwd", "/assets/..%2f..%2fappsettings.json", "/.env", "/.vite/manifest.json",
            "/assets/%00", "/media/..%2fappsettings.json", "/media/../../appsettings.json", "/Module(s)%20Lookup.html", "/appsettings.json", "/%"])
        {
            var r = await app.Ask(path);
            Assert.True(r.Status is 400 or 404, $"{path} answered {r.Status}");
        }
    }

    [Theory]
    [InlineData("/index.html", "/"), InlineData("/preview.png", "/og/home.png"), InlineData("/favicon.ico", "/icon.png"), InlineData("/timetable", "/timetable/"), InlineData("/timetable/index.html", "/timetable/"), InlineData("/blog/index.html", "/blog/"), InlineData("/privacy/", "/privacy")]
    public async Task One_address_per_page(string from, string to)
    {
        var r = await app.Ask(from);
        Assert.Equal((301, to), (r.Status, r.Header("Location")));
    }

    [Fact]
    public async Task Every_public_page_answers()
    {
        foreach (var path in (string[])["/", "/blog", "/privacy", "/timetable/", "/radar/", "/radar/some/plane", "/bg-remover/", "/qr-maker/", "/benchmark/", "/dns/", "/heli-sim/", "/google42817b8db08f3587.html",
            "/Stephan-Bredenhann-CV.pdf", "/og/home.png", "/og/radar.png", "/robots.txt", "/sitemap.xml", "/blog/feed.xml", "/admin", "/healthz", "/wing-profiler/", "/wing-profiler/first-wing/"])
            Assert.True((await app.Ask(path)).Status == 200, path);
    }

    [Fact]
    public async Task The_home_page_allows_its_own_scripts_only_and_loads_files_that_exist()
    {
        var home = await app.Ask("/");
        Assert.Matches("script-src 'self' 'sha256-[^']+'", home.Header("Content-Security-Policy"));
        Assert.Contains("mailto:s.bredenhann456@gmail.com", home.Text);
        Assert.Contains("mailto:u23667436@tuks.co.za", home.Text);
        Assert.DoesNotContain("id=\"blog\"", home.Text);
        Assert.DoesNotContain("feed.xml", home.Text);
        // No posts yet, so no link to an empty blog.
        Assert.DoesNotContain("href=\"/blog\"", home.Text);
        var files = Regex.Matches(home.Text, "(?:src|href)=\"(/assets/[^\"]+)\"").Select(m => m.Groups[1].Value).Distinct().ToList();
        Assert.NotEmpty(files);
        foreach (var file in files) Assert.True((await app.Ask(file)).Status == 200, file);
        Assert.Contains("immutable", (await app.Ask(files.First(f => f.EndsWith(".css")))).Header("Cache-Control"));
    }

    [Fact]
    public async Task Heli_Sim_has_its_own_page_with_files_that_exist()
    {
        var html = await app.Text("/heli-sim/");
        foreach (var part in (string[])["<title>", "rel=\"canonical\"", "name=\"description\"", "\"SoftwareApplication\"", "name=\"viewport\""])
            Assert.True(html.Split(part).Length == 2, $"{part} appears {html.Split(part).Length - 1} times");
        var files = Regex.Matches(html, "[\" ](/(?:assets|heli-sim)/[^\"\\s]+)").Select(m => m.Groups[1].Value).Append("/heli-sim/heli.bin").Append("/heli-sim/paint.webp").Distinct().ToList();
        Assert.True(files.Count > 25);
        foreach (var file in files) Assert.True((await app.Ask(file)).Status == 200, file);
        // The big files stay on GitHub, all four from the same release.
        Assert.Equal(4, Regex.Count(html, "href=\"https://github.com/stephanbredenhann/heli-sim/releases/download/v[\\d.]+/[^\"]+\" download"));
        var home = await app.Text("/");
        Assert.Contains("href=\"/heli-sim/\"", home);
        Assert.Contains("href=\"https://github.com/stephanbredenhann/heli-sim\"", home);
        Assert.Contains("/heli-sim/</loc>", await app.Text("/sitemap.xml"));
    }

    [Fact]
    public async Task Wing_Profiler_and_its_guide_have_pages_with_files_that_exist()
    {
        var home = await app.Text("/wing-profiler/"); var guide = await app.Text("/wing-profiler/first-wing/");
        foreach (var html in (string[])[home, guide])
        {
            foreach (var part in (string[])["<title>", "rel=\"canonical\"", "name=\"description\"", "name=\"viewport\""])
                Assert.True(html.Split(part).Length == 2, $"{part} appears {html.Split(part).Length - 1} times");
            var files = Regex.Matches(html, "[\" ](/(?:assets|wing-profiler)/[^\"\\s#]+)").Select(m => m.Groups[1].Value).Append("/wing-profiler/tunnel.bin").Append("/wing-profiler/cut.bin").Append("/wing-profiler/share.png").Distinct().ToList();
            Assert.True(files.Count > 10);
            foreach (var file in files) Assert.True((await app.Ask(file)).Status == 200, file);
        }
        Assert.Contains("\"SoftwareApplication\"", home);
        Assert.Equal(4, Regex.Count(home, "href=\"https://github.com/stephanbredenhann/wing-profiler/releases/download/v[\\d.]+/[^\"]+\" download"));
        // Every numbered mark on a picture has its note, and the project is offered under the ending the app opens.
        Assert.Contains("\"HowTo\"", guide);
        Assert.Equal(Regex.Count(guide, "data-note="), Regex.Count(guide, "data-mark="));
        Assert.Contains("download=\"my-first-wing.wing\"", guide);
        Assert.Contains("\"Sections\"", await app.Text("/wing-profiler/my-first-wing.json"));
        Assert.Contains("href=\"/wing-profiler/\"", await app.Text("/"));
        var map = await app.Text("/sitemap.xml"); Assert.Contains("/wing-profiler/</loc>", map); Assert.Contains("/wing-profiler/first-wing/</loc>", map);
    }

    /// <summary>A standing wish: the town is not named anywhere a visitor can read it. Addresses of the projects still have it.</summary>
    [Fact]
    public async Task The_town_is_never_named()
    {
        foreach (var path in (string[])["/", "/privacy", "/dns/", "/heli-sim/", "/wing-profiler/", "/wing-profiler/first-wing/", "/sitemap.xml", "/blog"])
        {
            var text = Regex.Replace(await app.Text(path), "https?://[^\"'<\\s]+", "");
            Assert.False(text.Contains("orania", StringComparison.OrdinalIgnoreCase), path);
        }
    }

    [Theory]
    [InlineData("/timetable/"), InlineData("/radar/"), InlineData("/qr-maker/"), InlineData("/bg-remover/")]
    public async Task Tool_pages_get_metadata_once(string path)
    {
        var html = await app.Text(path);
        foreach (var part in (string[])["<title>", "rel=\"canonical\"", "name=\"description\"", "WebApplication", "name=\"viewport\""])
            Assert.True(html.Split(part).Length == 2, $"{part} appears {html.Split(part).Length - 1} times");
    }

    [Fact]
    public async Task Unchanged_files_answer_304()
    {
        var first = await app.Ask("/icon.png");
        Assert.Equal(304, (await app.Ask("/icon.png", headers: ("If-None-Match", first.Header("ETag")))).Status);
    }

    [Fact]
    public async Task Statistics_only_come_from_our_own_pages()
    {
        Task<Answer> Pulse(string v, string p, string? origin) => app.Ask("/api/pulse", HttpMethod.Post, new { v, p, d = 1 }, null, ("Origin", origin));
        async Task<long> Views() => await app.Count("views where id like 'pulse-%'");
        await Pulse("pulse-0000000000001", "/", "https://evil.example");
        await Pulse("pulse-0000000000002", "/", null);
        await Pulse("pulse-0000000000003", "/made-up", app.Base);
        Assert.Equal(0, await Views());
        Assert.Equal(204, (await Pulse("pulse-0000000000004", "/", app.Base)).Status);
        Assert.Equal(1, await Views());
        Assert.Equal(204, (await app.Ask("/api/pulse", HttpMethod.Post, content: new StringContent("not json"), headers: ("Origin", app.Base))).Status);
    }

    [Fact]
    public async Task The_admin_is_closed_to_strangers()
    {
        foreach (var path in (string[])["report", "clicks", "posts", "posts/1/preview", "posts.zip", "live", "export.csv", "redirects", "access"]) Assert.True((await app.Ask($"/admin/api/{path}")).Status == 401, path);
        Assert.Equal(401, (await app.Ask("/admin/api/posts", HttpMethod.Post, headers: ("Origin", app.Base))).Status);
        Assert.Equal(404, (await app.Ask("/admin/api/nothing")).Status);
        Assert.Equal(403, (await app.Login(SiteApp.Password, "7.7.7.1", "https://evil.example")).Status);
        Assert.Equal(401, (await app.Ask("/admin/api/posts", headers: ("Cookie", $"sb_admin={new string('A', 64)}"))).Status);
    }

    [Fact]
    public async Task Five_wrong_passwords_lock_that_address_and_only_that_one()
    {
        for (var i = 0; i < 5; i++) Assert.Equal("Wrong password.", (await app.Login("wrong", "7.7.7.7")).Text);
        Assert.Contains("Too many wrong attempts", (await app.Login(SiteApp.Password, "7.7.7.7")).Text);
        Assert.Equal(200, (await app.Login(SiteApp.Password, "8.8.8.8")).Status);
    }

    [Fact]
    public async Task Signed_in_everything_works_until_signing_out()
    {
        var login = await app.Login(SiteApp.Password, "8.8.4.4");
        var cookie = login.Header("Set-Cookie")!;
        Assert.Contains("httponly", cookie);
        Assert.Contains("samesite=strict", cookie);
        cookie = cookie.Split(';')[0];
        Task<Answer> Go(string path, HttpMethod? method = null, object? json = null, HttpContent? content = null, string? origin = null) =>
            app.Ask($"/admin/api/{path}", method, json, content, ("Cookie", cookie), ("Origin", origin ?? app.Base));

        Assert.Equal(403, (await Go("posts", HttpMethod.Post, origin: "https://evil.example")).Status);
        var id = (await Go("posts", HttpMethod.Post)).Json.GetProperty("id").GetInt32();
        var saved = await Go($"posts/{id}", HttpMethod.Put, new { title = "From the API", body = "Hello **there**" });
        Assert.Equal("from-the-api", saved.Json.GetProperty("slug").GetString());
        Assert.Contains("<strong>there</strong>", (await Go($"posts/{id}/preview")).Text);
        Assert.Equal(404, (await Go("posts/999999", HttpMethod.Put, new { title = "x" })).Status);

        Assert.Equal(415, (await Go("media", HttpMethod.Post, content: new StringContent("<svg onload=alert(1)>"))).Status);
        var png = new ByteArrayContent(Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="));
        png.Headers.ContentType = new MediaTypeHeaderValue("image/png");
        var url = (await Go("media?w=1&h=1", HttpMethod.Post, content: png)).Json.GetProperty("url").GetString()!;
        Assert.Equal("image/png", (await app.Ask(url)).Header("Content-Type"));

        Task<Answer> Redirect(string path, string target) => Go("redirects", HttpMethod.Post, new { path, target });
        Assert.Equal(200, (await Redirect("/cv", "/Stephan-Bredenhann-CV.pdf")).Status);
        Assert.Equal("/Stephan-Bredenhann-CV.pdf", (await app.Ask("/cv")).Header("Location"));
        foreach (var (path, target) in (ValueTuple<string, string>[])[("//evil", "/"), ("/a", "javascript:alert(1)"), ("/a", "//evil.example"), ("/a", "/a"), ("/a b", "/"), ("/Stephan-Bredenhann-CV.pdf", "/cv")])
            Assert.True((await Redirect(path, target)).Status == 400, $"{path} to {target}");

        Assert.Equal(400, (await Go("report?from=2026-02-01T00:00:00Z&to=2026-01-01T00:00:00Z")).Status);
        Assert.Equal(200, (await Go("report?from=2026-01-01T00:00:00Z&to=2026-02-01T00:00:00Z")).Status);
        Assert.StartsWith("ts,visit,path", (await Go("export.csv?from=2026-01-01T00:00:00Z&to=2026-02-01T00:00:00Z")).Text);
        Assert.StartsWith("PK", (await Go("posts.zip")).Text);

        await app.Ask("/api/pulse", HttpMethod.Post, new { v = "my-own-visit-0000001", p = "/" }, null, ("Origin", app.Base), ("Cookie", cookie));
        Assert.Equal(0, await app.Count("views where id = 'my-own-visit-0000001'"));

        Assert.True((await Go($"posts/{id}", HttpMethod.Delete)).Json.GetProperty("deleted").GetBoolean());
        Assert.Equal(200, (await Go("logout", HttpMethod.Post)).Status);
        Assert.Equal(401, (await Go("posts")).Status);
    }
}

public class DoormanTests
{
    [Theory]
    [InlineData(59, "287082"), InlineData(1111111109, "081804"), InlineData(20000000000, "353130")]
    public void Codes_match_RFC_6238(long seconds, string code) => Assert.Equal(code, Doorman.Totp(Doorman.Base32("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"), seconds / 30));
}
