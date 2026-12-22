using System.Text.Json;
using Npgsql;

namespace Site;

/// <summary>`dotnet run -- demo`: the whole site with invented visitors and sample posts, in its own throwaway database.</summary>
public sealed class Demo(Posts posts, Analytics analytics, HitLog log, Access access, SiteOptions site)
{
    public static Dictionary<string, string?> Settings(string connection) => new()
    {
        // synchronous_commit only trades safety for speed; this data is made up anyway.
        ["ConnectionStrings:Default"] = new NpgsqlConnectionStringBuilder(connection) { Database = "site_demo", Options = "-c synchronous_commit=off" }.ToString(),
        ["Demo"] = "true", ["SITE_URL"] = "http://localhost:8090", ["ADMIN_PASSWORD"] = "demo-demo-demo", ["Uploads:Root"] = Path.Combine(Path.GetTempPath(), "site-demo-uploads"),
    };

    readonly Random _random = new(20261222);
    readonly DateTimeOffset _now = DateTimeOffset.UtcNow;
    readonly List<(string Path, DateTimeOffset At)> _posts = [];
    double Next => _random.NextDouble();
    double Near(double spread) => (Next + Next - 1) * spread;

    T Pick<T>(params (T Value, double Weight)[] list)
    {
        var r = Next * list.Sum(x => x.Weight);
        foreach (var (value, weight) in list) if ((r -= weight) < 0) return value;
        return list[0].Value;
    }

    static readonly string[] Phones =
    [
        "Mozilla/5.0 (iPhone; CPU iPhone OS 19_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.2 Mobile/15E148 Safari/604.1",
        "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36",
        "Mozilla/5.0 (Linux; Android 15; SM-S931B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36",
    ];
    static readonly string[] Computers =
    [
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0",
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.2 Safari/605.1.15",
        "Mozilla/5.0 (X11; Linux x86_64; rv:148.0) Gecko/20100101 Firefox/148.0",
    ];
    static readonly (string Name, double Seen)[] Sections = [("landing", 0.98), ("road-paving", 0.88), ("inppms", 0.82), ("stage-race", 0.77), ("holiday-programme", 0.74), ("flight-tracker", 0.7), ("better-notes", 0.66), ("local-kanban", 0.6), ("timetable", 0.62), ("background-remover", 0.52), ("qr-maker", 0.48), ("dns-lookup", 0.46), ("experience", 0.4), ("education", 0.33), ("skills", 0.28), ("contact", 0.3), ("writing", 0.24)];
    static readonly Dictionary<string, string[]> Buttons = new()
    {
        ["/timetable/"] = ["Add module", "Save as PDF", "Clear"], ["/bg-remover/"] = ["Download PNG"], ["/qr-maker/"] = ["Contact", "Download PNG"], ["/radar/"] = ["Centre map"], ["/dns/"] = ["Look up"], ["/benchmark/"] = ["Copy prompt"],
    };

    public async Task Fill()
    {
        Console.WriteLine("Making up some visitors...");
        await WritePosts();
        await access.Request(Access.Find("road-paving")!, "lerato@example.com", "sample-visitor", "We are looking at something similar for our town.", _now.AddHours(-30));
        await access.Request(Access.Find("stage-race")!, "recruiter@example.com", "another-sample", "", _now.AddHours(-4));
        var visits = new List<Func<Task>>();
        var hits = new List<Hit>();
        var i = 0;
        for (var day = 74; day >= 0; day--)
        {
            var start = new DateTimeOffset(_now.ToOffset(Dates.Offset).Date.AddDays(-day), Dates.Offset).ToUniversalTime();
            var weekend = start.ToOffset(Dates.Offset).DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday;
            var launch = _posts.Any(p => p.At >= start && p.At < start.AddDays(2)) ? 1.9 : 1;
            var count = (int)Math.Round((13 + (74 - day) * 0.3) * (weekend ? 0.6 : 1) * launch * (0.8 + Next * 0.4));
            for (var n = 0; n < count; n++)
            {
                var hour = Pick((0, 2.0), (6, 3), (7, 6), (8, 9), (9, 11), (10, 12), (11, 11), (12, 9), (13, 10), (14, 12), (15, 10), (16, 8), (17, 7), (18, 8), (19, 11), (20, 13), (21, 12), (22, 8), (23, 4));
                var at = start.AddHours(hour + Next);
                if (at < _now) visits.Add(Visit(at, i++, hits));
            }
            Crawl(start, hits);
        }
        // Visitors do not depend on each other, so a handful at a time.
        await Parallel.ForEachAsync(visits, new ParallelOptions { MaxDegreeOfParallelism = 8 }, async (visit, _) => await visit());
        foreach (var batch in hits.Chunk(2000)) await log.Store(batch);
    }

    async Task WritePosts()
    {
        var first = await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "Assets/demo-post.md"));
        (int Ago, string Title, string Description, string[] Tags, string Body)[] samples =
        [
            (3, "How this site draws my face with text", "Nine thousand characters, one photo and a graphics card. How a flat page of code turns into a portrait you can walk around.", ["javascript", "graphics"], first),
            (17, "What building a timetable tool taught me about messy data", "The official export has merged cells, blank days and three spellings of the same venue. Notes from turning it into something you can search.", ["javascript", "data"],
                "Sample post for the demo.\n\n## The export\n\nEvery class is spread over several lines.\n\n## The parser\n\nIt refuses to guess: a row that does not add up stops the build.\n\n## The result\n\nTry the [timetable builder](/timetable/)."),
            (41, "Removing backgrounds without uploading the photo", "A segmentation model runs well inside a browser tab now. What it costs, and when it is worth it.", ["javascript", "privacy"],
                "Sample post for the demo.\n\n## Forty megabytes\n\nThat is the model, downloaded once.\n\n## Nothing leaves\n\nThe [background remover](/bg-remover/) has no server part."),
            (66, "Tutoring first years: what they get stuck on", "It is rarely the syntax. Notes from a year of INL 110 and INL 120.", ["teaching"], 
                """
                Sample post for the demo. The numbers in it are made up.

                ## When the questions come

                ```graph line
                title: Questions per week
                note: Made-up numbers for the demo.

                Week, INL 110, INL 120
                1, 12, 8
                2, 18, 11
                3, 31, 15
                4, 24, 22
                5, 29, 38
                6, 46, 41
                7, 38, 30
                ```

                ## What they are about

                Most questions are about reading the question.

                ```graph bars
                title: What a question turned out to be about
                unit: %
                note: Made-up numbers for the demo.

                Subject, Share
                Reading the question, 46
                Loops, 21
                Installing something, 18
                Syntax, 15
                ```
                """),
        ];
        foreach (var (ago, title, description, tags, body) in samples)
        {
            var at = new DateTimeOffset(_now.UtcDateTime.Date.AddDays(-ago).AddHours(16 + ago % 5).AddMinutes(14), TimeSpan.Zero);
            var post = await posts.Create(at);
            post = (await posts.Save(post.Id, new(title, description, body, null, tags, true, at), at))!;
            _posts.Add(($"/blog/{post.Slug}", at));
            if (ago != 3) continue;
            // The post about the portrait gets the portrait.
            var face = await File.ReadAllBytesAsync(Path.Combine(AppContext.BaseDirectory, "Assets/face.bin"));
            var name = Art.Name(face, "0123456789abcdef")!;
            Directory.CreateDirectory(Path.Combine(site.Uploads, "2026"));
            await File.WriteAllBytesAsync(Path.Combine(site.Uploads, "2026", name), face);
            await posts.Save(post.Id, new(Art: $"/media/2026/{name}"), at);
        }
        await posts.Save((await posts.Create(_now)).Id, new("Draft: what I would do differently in third year", Body: "Sample draft for the demo."), _now);
    }

    /// <summary>Decides everything about a visit now, so the result does not depend on the order they are stored in.</summary>
    Func<Task> Visit(DateTimeOffset at, int i, List<Hit> hits)
    {
        var phone = Next < 0.46;
        var ua = phone ? Phones[(int)(Math.Pow(Next, 1.4) * 3)] : Computers[(int)(Math.Pow(Next, 1.4) * 4)];
        var from = Pick(("", 34.0), ("https://www.google.com/", 27), ("https://www.linkedin.com/", 15), ("https://github.com/", 8), ("https://chatgpt.com/", 5), ("https://www.reddit.com/", 4), ("https://duckduckgo.com/", 2));
        var zone = Pick(("Africa/Johannesburg", 71.0), ("Europe/London", 6), ("America/New_York", 6), ("Europe/Amsterdam", 4), ("Africa/Windhoek", 3), ("Europe/Berlin", 3), ("Asia/Kolkata", 3), ("Australia/Perth", 2));
        var lang = Next < 0.75 ? "en-ZA" : Pick(("en-GB", 3.0), ("en-US", 4), ("af-ZA", 5));
        var theme = Next < 0.86 ? "dark" : "light";
        var campaign = Next < 0.05;
        var width = phone ? 390 : Pick((1366, 3.0), (1536, 4), (1920, 5), (2560, 1));
        var written = _posts.Where(p => p.At < at).Select(p => p.Path).ToArray();
        (string, double)[] blog = written.Length > 0 ? [("/blog", 4), (written[0], 11), (written[^1], 3)] : [];
        var path = from.Contains("reddit") && written.Length > 0 ? written[0] : Pick([("/", 44), ("/timetable/", 30), ("/radar/", 9), ("/bg-remover/", 6), ("/qr-maker/", 6), ("/dns/", 5), .. blog]);

        var pulses = new List<(JsonElement Body, DateTimeOffset At)>();
        for (var n = 0; n < 5; n++)
        {
            var quick = Next < 0.24;
            var engaged = quick ? 1500 + Next * 6000 : 12000 + Next * Next * 200000;
            var scroll = quick ? 20 + Next * 25 : 40 + Next * 60;
            var events = new List<object?[]>();
            var clicks = new List<object?[]>();
            var read = new Dictionary<string, int>();
            if (path == "/")
            {
                foreach (var (name, seen) in Sections) if (Next < (quick ? seen * 0.3 : seen)) read[name] = 1500 + (int)(Next * engaged * 0.4);
                if (!quick && Next < 0.17) { events.Add(["CV opened", null]); clicks.Add(["landing", (phone ? 135 : 71) + Near(phone ? 60 : 16), (phone ? 925 : 678) + Near(14), "CV"]); }
                if (!quick && Next < 0.1) { events.Add(["Left for another site", "github.com/stephanbredenhann"]); clicks.Add(["landing", (phone ? 351 : 126) + Near(phone ? 70 : 14), (phone ? 925 : 678) + Near(12), "GitHub"]); }
                if (!quick && Next < 0.05) events.Add([Next < 0.8 ? "Email clicked" : "Phone clicked", null]);
                if (!quick && Next < 0.5)
                {
                    // Where "Open the app" sits in each of these.
                    var (section, y) = Pick((("road-paving", 763), 5.0), (("flight-tracker", 693), 4), (("timetable", 693), 5), (("qr-maker", 641), 2));
                    var (x, down) = phone ? (232, 926) : (96, y);
                    clicks.Add([section, x + Near(phone ? 120 : 30), down + Near(14), "Open the app"]);
                }
                for (var k = 0; k < Next * 2; k++) clicks.Add([Pick(("landing", 5.0), ("road-paving", 3), ("timetable", 2), ("experience", 1)), 150 + Next * 700, 100 + Next * 800, null]);
            }
            else if (path.StartsWith("/blog/"))
            {
                read["article"] = (int)(engaged * 0.85);
                if (!quick && scroll > 70) events.Add(["Finished reading", null]);
            }
            else if (!quick && Buttons.TryGetValue(path, out var buttons)) events.Add(["Tool used", buttons[_random.Next(buttons.Length)]]);
            if (path == "/bg-remover/" && Next < 0.06) events.Add(["Script error", "Cannot read properties of null (reading 'getContext') /bg-remover/app.js:88"]);
            if (Next < 0.05) events.Add(["Theme switched", "light"]);
            var slow = phone ? 1.5 : 1;
            var report = new
            {
                v = $"demo-{i:D6}-{n}-0000", p = path, r = n == 0 ? from : "", q = campaign ? new { s = "linkedin", m = "social", c = "cv-2026" } : null, l = lang, z = zone, w = width, t = theme, d = engaged, s = scroll, x = read, e = events, c = clicks,
                m = new { lcp = (600 + Math.Pow(Next, 3) * 4200) * slow, cls = Math.Pow(Next, 5) * 0.3, inp = (30 + Math.Pow(Next, 4) * 500) * slow, fcp = (350 + Math.Pow(Next, 3) * 2300) * slow, ttfb = 60 + Math.Pow(Next, 3) * 900 },
            };
            pulses.Add((JsonSerializer.SerializeToElement(report), at));
            hits.Add(log.Make(path, 200, 2 + Math.Pow(Next, 4) * 60, ua, from, at));
            at = at.AddMilliseconds(engaged + 1500);
            if (quick || Next < 0.52 || at > _now) break;
            path = Pick([("/", 4), ("/timetable/", 3), ("/radar/", 2), .. blog]);
        }
        var ip = $"10.{i % 250}.{i * 7 % 250}.{i >> 4}";
        return async () => { foreach (var (body, when) in pulses) await analytics.Pulse(body, ip, ua, _ => Task.FromResult(true), when); };
    }

    void Crawl(DateTimeOffset day, List<Hit> hits)
    {
        string[] articles = [.. _posts.Where(p => p.At < day).Select(p => p.Path)];
        (string Ua, double PerDay, string[] Paths)[] bots =
        [
            ("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", 6, ["/", "/blog", "/sitemap.xml", "/timetable/", "/radar/", .. articles]),
            ("Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)", 3, ["/", "/blog", "/robots.txt", "/timetable/"]),
            ("Mozilla/5.0 (compatible; GPTBot/1.3; +https://openai.com/gptbot)", 4, ["/", "/blog", .. articles]),
            ("Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)", 3, ["/", .. articles]),
            ("LinkedInBot/1.0 (compatible; Mozilla/5.0)", 1, ["/"]),
            ("Feedly/1.0 (+http://www.feedly.com/fetcher.html)", 4, ["/blog/feed.xml"]),
            ("python-requests/2.32", 5, ["/wp-login.php", "/.env", "/xmlrpc.php", "/"]),
            (Computers[0], 1.4, ["/cv.pdf", "/Stephan-Bredenhann-CV.pdf", "/resume", "/Stephan-Bredenhann-CV.pdf"]),
        ];
        foreach (var (ua, perDay, paths) in bots)
            for (var k = 0; k < Math.Round(perDay * (0.5 + Next)); k++)
            {
                var path = paths[_random.Next(paths.Length)];
                var at = day.AddDays(Next);
                if (at < _now) hits.Add(log.Make(path, path is "/cv.pdf" or "/resume" or "/wp-login.php" or "/.env" or "/xmlrpc.php" ? 404 : 200, 1 + Next * 20, ua, path == "/resume" ? "https://www.linkedin.com/in/" : null, at));
            }
    }
}
