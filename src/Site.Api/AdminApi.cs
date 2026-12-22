using System.Globalization;
using System.IO.Compression;
using System.Net.ServerSentEvents;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Channels;
using Microsoft.EntityFrameworkCore;
using Site.Pages;

namespace Site;

/// <summary>The private side: login, and the JSON behind the React admin.</summary>
public static partial class AdminApi
{
    public sealed record LoginRequest(string? Password, string? Code);
    public sealed record RedirectRequest(string? Path, string? Target);
    public sealed record Check(bool Ok, string Text);

    static IResult Refuse(int status, string message) => Results.Text(message, statusCode: status);
    static IResult NoPost => Refuse(404, "That post no longer exists");

    public static void MapAdmin(this WebApplication app)
    {
        app.MapGet("/admin/{**path:nonfile}", () => PublicApi.Page<AdminPage>());

        var open = app.MapGroup("/admin/api").AddEndpointFilter(async (ctx, next) =>
        {
            var http = ctx.HttpContext;
            http.Response.Headers.CacheControl = "no-store";
            // Everything that changes something must come from our own pages.
            return !HttpMethods.IsGet(http.Request.Method) && !PublicApi.SameOrigin(http.Request) ? Refuse(403, "Wrong origin") : await next(ctx);
        });
        open.MapGet("/me", (HttpContext ctx, Doorman door, SiteOptions site) =>
            new { signedIn = ctx.User.Identity?.IsAuthenticated == true, enabled = door.Enabled, needsCode = door.NeedsCode, demo = site.Demo, site = site.Url });
        open.MapPost("/login", async (LoginRequest r, HttpContext ctx, Doorman door) =>
        {
            var (token, problem) = await door.Enter(r.Password ?? "", r.Code ?? "", ctx.Connection.RemoteIpAddress?.ToString() ?? "", DateTimeOffset.UtcNow);
            if (token is null) return Refuse(401, problem!);
            ctx.Response.Cookies.Append(AdminCookie.Name, token, AdminCookie.Settings(ctx, Doorman.Stay));
            return Results.Ok(new { ok = true });
        });
        open.Map("/{**path}", () => Refuse(404, "Not found"));

        var api = open.MapGroup("").RequireAuthorization();
        api.MapPost("/logout", async (HttpContext ctx, Doorman door) =>
        {
            await door.Leave(ctx.Request.Cookies[AdminCookie.Name]!);
            ctx.Response.Cookies.Delete(AdminCookie.Name, AdminCookie.Settings(ctx, null));
            return Results.Ok(new { ok = true });
        });

        api.MapGet("/report", async (DateTimeOffset from, DateTimeOffset to, HttpContext ctx, Reports reports) => BadRange(from, to)
            ?? Results.Ok(await reports.Report(from.ToUniversalTime(), to.ToUniversalTime(), ctx.Request.Query.Where(q => q.Value.ToString().Length > 0).ToDictionary(q => q.Key, q => q.Value.ToString()), DateTimeOffset.UtcNow)));
        api.MapGet("/clicks", async (DateTimeOffset from, DateTimeOffset to, string? path, string? device, Reports reports) =>
            BadRange(from, to) ?? Results.Ok(await reports.ClickMap(path ?? "/", from.ToUniversalTime(), to.ToUniversalTime(), device ?? "Computer")));
        api.MapGet("/export.csv", async (DateTimeOffset from, DateTimeOffset to, Reports reports) =>
            BadRange(from, to) ?? Results.File(Encoding.UTF8.GetBytes(Csv(await reports.Export(from.ToUniversalTime(), to.ToUniversalTime()))), "text/csv; charset=utf-8", "visits.csv"));
        api.MapGet("/live", (Live live, Analytics analytics, IHostApplicationLifetime life, CancellationToken gone) =>
            TypedResults.ServerSentEvents(Watch(live, analytics, life.ApplicationStopping, gone)));

        MapPosts(api);
        MapRedirects(api);

        api.MapGet("/access", async (IDbContextFactory<AppDb> dbs, SiteOptions site) =>
        {
            await using var db = await dbs.CreateDbContextAsync();
            var list = await db.AccessRequests.AsNoTracking().OrderByDescending(r => r.Ts).Take(500).ToListAsync();
            return new
            {
                mail = site.ResendKey.Length > 0,
                requests = list.Select(r => new { r.Id, r.Ts, project = Access.Find(r.Project)?.Name ?? r.Project, r.Email, github = r.GitHub, r.Why, r.MailedAt, settings = (Access.Find(r.Project)?.Private ?? []).Select(Access.Settings) }),
            };
        });
        api.MapDelete("/access/{id:int}", async (int id, IDbContextFactory<AppDb> dbs) =>
        {
            await using var db = await dbs.CreateDbContextAsync();
            return new { deleted = await db.AccessRequests.Where(r => r.Id == id).ExecuteDeleteAsync() };
        });
    }

    static IResult? BadRange(DateTimeOffset from, DateTimeOffset to) => from < to && to - from < TimeSpan.FromDays(3 * 366) ? null : Refuse(400, "Bad range");

    static void MapPosts(RouteGroupBuilder api)
    {
        static object Full(Post p) => new { p.Id, p.Slug, p.Title, p.Description, p.Body, p.Tags, p.Art, p.Published, p.PublishedAt, p.UpdatedAt };

        api.MapGet("/posts", async (IDbContextFactory<AppDb> dbs, Posts posts) =>
        {
            await using var db = await dbs.CreateDbContextAsync();
            // Postgres puts posts without a date first when sorting downwards, which is where drafts belong.
            var list = await db.Posts.AsNoTracking().OrderByDescending(p => p.PublishedAt).ThenByDescending(p => p.UpdatedAt).ToListAsync();
            return list.Select(p => new { p.Id, p.Slug, p.Title, p.Published, p.PublishedAt, p.UpdatedAt, live = p.IsLive(DateTimeOffset.UtcNow), words = posts.Rendered(p).Words });
        });
        api.MapPost("/posts", async (Posts posts) => Full(await posts.Create(DateTimeOffset.UtcNow)));
        api.MapGet("/posts/{id:int}", async (int id, Posts posts) => await posts.Find(id) is { } p ? Results.Ok(Full(p)) : NoPost);
        api.MapPut("/posts/{id:int}", async (int id, PostPatch patch, Posts posts) => await posts.Save(id, patch, DateTimeOffset.UtcNow) is { } p ? Results.Ok(Full(p)) : NoPost);
        api.MapDelete("/posts/{id:int}", async (int id, Posts posts) => new { deleted = await posts.Delete(id) });
        api.MapGet("/posts/{id:int}/revisions", async (int id, IDbContextFactory<AppDb> dbs) =>
        {
            await using var db = await dbs.CreateDbContextAsync();
            return await db.Revisions.Where(r => r.PostId == id).OrderByDescending(r => r.Ts).Select(r => new { r.Id, r.Ts, r.Title, r.Body }).ToListAsync();
        });
        api.MapGet("/posts/{id:int}/share", async (int id, Posts posts, ShareImage images) =>
            await posts.Find(id) is { } p ? Results.Bytes(images.Make(p.Title.Length > 0 ? p.Title : "Untitled", p.Art), "image/png") : NoPost);
        api.MapGet("/posts/{id:int}/preview", async (int id, Posts posts) =>
            await posts.Find(id) is { } p ? PublicApi.Page<PostPage>(new { Post = p, All = await posts.Live(DateTimeOffset.UtcNow), Preview = true }) : NoPost);
        api.MapPost("/render", (PostPatch p, Posts posts) =>
        {
            var r = posts.Render(p.Body ?? "");
            return new { r.Html, r.Words, r.Minutes, checks = Checks(p.Title ?? "", p.Description ?? "", p.Tags ?? [], r), summary = Posts.Summary(p.Description ?? "", r) };
        });
        api.MapPost("/art", async (HttpRequest request, SiteOptions site) =>
        {
            if (request.ContentLength is null or > 600_000) return Refuse(413, "This piece is too large");
            var bytes = new byte[request.ContentLength.Value];
            await request.Body.ReadExactlyAsync(bytes);
            if (Art.Name(bytes, Hash(bytes)) is not { } file) return Refuse(415, "This is not a piece of character art");
            return Results.Ok(new { url = await Store(site, file, bytes) });
        });
        api.MapPost("/media", async (HttpRequest request, SiteOptions site, int? w, int? h) =>
        {
            if (request.ContentLength is null or > 12_000_000) return Refuse(413, "Images can be at most 12 MB");
            var bytes = new byte[request.ContentLength.Value];
            await request.Body.ReadExactlyAsync(bytes);
            if (ImageType(bytes) is not { } type) return Refuse(415, "Only PNG, JPEG, WebP, GIF and AVIF images can be uploaded");
            var size = w is > 0 and < 20000 && h is > 0 and < 20000 ? $"-{w}x{h}" : "";
            return Results.Ok(new { url = await Store(site, $"{Hash(bytes)}{size}.{type}", bytes) });
        });
        api.MapGet("/posts.zip", async (IDbContextFactory<AppDb> dbs, SiteOptions site) =>
        {
            await using var db = await dbs.CreateDbContextAsync();
            var memory = new MemoryStream();
            using (var zip = new ZipArchive(memory, ZipArchiveMode.Create, leaveOpen: true))
            {
                foreach (var p in await db.Posts.AsNoTracking().ToListAsync())
                {
                    await using var entry = new StreamWriter(zip.CreateEntry($"{p.Slug}.md").Open());
                    await entry.WriteAsync($"""
                        ---
                        title: {JsonSerializer.Serialize(p.Title)}
                        description: {JsonSerializer.Serialize(p.Description)}
                        tags: {JsonSerializer.Serialize(p.Tags)}
                        art: {JsonSerializer.Serialize(p.Art)}
                        published: {(p.Published ? Dates.Iso(p.PublishedAt!.Value) : "false")}
                        ---

                        {p.Body}
                        """);
                }
                foreach (var file in Directory.EnumerateFiles(site.Uploads, "*", SearchOption.AllDirectories)) zip.CreateEntryFromFile(file, $"media/{Path.GetRelativePath(site.Uploads, file)}", CompressionLevel.NoCompression);
            }
            memory.Position = 0;
            return Results.File(memory, "application/zip", "posts.zip");
        });
    }

    static string Hash(byte[] bytes) => Convert.ToHexStringLower(SHA256.HashData(bytes))[..16];
    static async Task<string> Store(SiteOptions site, string file, byte[] bytes)
    {
        var year = DateTimeOffset.UtcNow.Year.ToString();
        Directory.CreateDirectory(Path.Combine(site.Uploads, year));
        await File.WriteAllBytesAsync(Path.Combine(site.Uploads, year, file), bytes);
        return $"/media/{year}/{file}";
    }

    static string? ImageType(byte[] b) => b switch
    {
        [0x89, 0x50, 0x4E, 0x47, ..] => "png",
        [0xFF, 0xD8, 0xFF, ..] => "jpg",
        [0x47, 0x49, 0x46, 0x38, ..] => "gif",
        [0x52, 0x49, 0x46, 0x46, _, _, _, _, 0x57, 0x45, 0x42, 0x50, ..] => "webp",
        [_, _, _, _, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, ..] => "avif",
        _ => null,
    };

    /// <summary>Everything worth fixing before a post goes out, phrased as what to do.</summary>
    static List<Check> Checks(string title, string description, string[] tags, Rendered r)
    {
        var list = new List<Check>();
        void Add(bool ok, string good, string fix) => list.Add(new(ok, ok ? good : fix));
        Add(title.Length is >= 20 and <= 65, "Title fits in search results", title.Length < 20 ? "Make the title say more: 20 to 65 characters works best" : $"Shorten the title: Google cuts it off around 65 characters, this is {title.Length}");
        Add(description.Length is >= 70 and <= 160, "Description is a good length", description.Length > 0 ? $"Aim for 70 to 160 characters in the description, this is {description.Length}" : "Write a description; without one, search results show the first lines");
        Add(r.Words >= 300, $"{r.Words} words", $"{r.Words} words so far. Under 300 rarely ranks for anything");
        Add(r.Words < 400 || r.Toc.Count > 1, "Has subheadings", "Break it up with ## subheadings");
        Add(r.MissingAlt == 0, r.Images > 0 ? "Every image has a description" : "No images to describe", $"Describe {(r.MissingAlt == 1 ? "one image" : $"{r.MissingAlt} images")}: ![what it shows](…)");
        if (r.GraphProblems.Count > 0) Add(false, "", $"Fix a graph: {r.GraphProblems[0]}");
        Add(r.InternalLinks > 0, "Links to another page on this site", "Link to one of your other pages or tools");
        Add(tags.Length > 0, "Tagged", "Add a tag or two so related posts find each other");
        return list;
    }

    [GeneratedRegex(@"^/(?!/)\S+$")] private static partial Regex LocalPath { get; }
    [GeneratedRegex(@"^(/(?!/)|https://)\S*$")] private static partial Regex SafeTarget { get; }

    static void MapRedirects(RouteGroupBuilder api)
    {
        api.MapGet("/redirects", async (IDbContextFactory<AppDb> dbs) =>
        {
            await using var db = await dbs.CreateDbContextAsync();
            return await db.Redirects.AsNoTracking().OrderByDescending(r => r.CreatedAt).ToListAsync();
        });
        api.MapPost("/redirects", async (RedirectRequest r, IDbContextFactory<AppDb> dbs) =>
        {
            var (path, target) = ((r.Path ?? "").Trim(), (r.Target ?? "").Trim());
            if (!LocalPath.IsMatch(path)) return Refuse(400, "The old address must start with a single / and contain no spaces");
            if (!SafeTarget.IsMatch(target)) return Refuse(400, "The new address must start with / or https://");
            await using var db = await dbs.CreateDbContextAsync();
            if (path == target || await db.Redirects.AnyAsync(x => x.Path == target && x.Target == path)) return Refuse(400, "That would send visitors in a circle");
            if (await db.Redirects.FindAsync(path) is { } old) old.Target = target;
            else db.Redirects.Add(new() { Path = path, Target = target, CreatedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync();
            return Results.Ok(new { path, target });
        });
        api.MapDelete("/redirects", async (string path, IDbContextFactory<AppDb> dbs) =>
        {
            await using var db = await dbs.CreateDbContextAsync();
            return new { deleted = await db.Redirects.Where(r => r.Path == path).ExecuteDeleteAsync() };
        });
    }

    /// <summary>Who is on the site, every five seconds, and everything they do in between.</summary>
    static async IAsyncEnumerable<SseItem<object>> Watch(Live live, Analytics analytics, CancellationToken stopping, [EnumeratorCancellation] CancellationToken gone)
    {
        var queue = Channel.CreateBounded<LiveEvent>(new BoundedChannelOptions(200) { FullMode = BoundedChannelFullMode.DropOldest });
        void Hear(LiveEvent e) => queue.Writer.TryWrite(e);
        live.Happened += Hear;
        try
        {
            while (!stopping.IsCancellationRequested && !gone.IsCancellationRequested)
            {
                yield return new(await analytics.ActiveNow(DateTimeOffset.UtcNow), "active");
                using var round = CancellationTokenSource.CreateLinkedTokenSource(stopping, gone);
                round.CancelAfter(5000);
                while (true)
                {
                    LiveEvent? e = null;
                    try { e = await queue.Reader.ReadAsync(round.Token); }
                    catch (OperationCanceledException) { }
                    if (e is null) break;
                    yield return new(e, "happened");
                }
            }
        }
        finally { live.Happened -= Hear; }
    }

    static string Csv(List<Row> rows)
    {
        static string Cell(object? v)
        {
            // A leading = + - @ would run as a formula when the file is opened in a spreadsheet, so it gets a quote in front.
            var s = v switch { DateTime d => Dates.Iso(d), string t => t.Length > 0 && "=+-@\t\r".Contains(t[0]) ? $"'{t}" : t, IFormattable f => f.ToString(null, CultureInfo.InvariantCulture), _ => "" };
            return s.AsSpan().ContainsAny(",\"\r\n") ? $"\"{s.Replace("\"", "\"\"")}\"" : s;
        }
        string[] names = ["ts", "visit", "path", "engaged_ms", "scroll_percent", "channel", "referrer", "source", "medium", "campaign", "country", "lang", "device", "browser", "os", "screen", "lcp", "inp", "cls", "fcp", "ttfb"];
        return string.Join("\r\n", rows.Select(r => string.Join(',', names.Select(n => Cell(r[n])))).Prepend(string.Join(',', names)));
    }
}
