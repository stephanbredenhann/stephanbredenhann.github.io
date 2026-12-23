using System.Net;
using System.Security;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Components;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;
using Site.Pages;

namespace Site;

/// <summary>Everything a visitor or a crawler can open.</summary>
public static class PublicApi
{
    static readonly string[] Read = ["GET", "HEAD"];

    public static IResult Page<T>(object? parameters = null, int status = 200) where T : IComponent =>
        new RazorComponentResult(typeof(T), parameters ?? new { }) { StatusCode = status, PreventStreamingRendering = true };

    public static void MapPublic(this WebApplication app)
    {
        void Get(string pattern, Delegate handler) => app.MapMethods(pattern, Read, handler);

        Get("/", async (Posts posts, RoadFund road) => Page<HomePage>(new { Posts = await posts.Live(DateTimeOffset.UtcNow), Road = road.Now }));
        Get("/privacy", async (Posts posts) => Page<PrivacyPage>(new { HasPosts = (await posts.Live(DateTimeOffset.UtcNow)).Count > 0 }));

        Get("/blog", async (Posts posts) => Page<BlogPage>(new { Posts = await posts.Live(DateTimeOffset.UtcNow) }));
        Get("/blog/{slug}", async (string slug, Posts posts, HttpContext ctx) =>
            await posts.LiveOne(slug, DateTimeOffset.UtcNow) is { } post ? Page<PostPage>(new { Post = post, All = await posts.Live(DateTimeOffset.UtcNow) }) : await Missing(ctx));
        Get("/blog/tag/{tag}", async (string tag, Posts posts, HttpContext ctx) =>
        {
            var found = (await posts.Live(DateTimeOffset.UtcNow)).Where(p => p.Tags.Any(t => Posts.Slugify(t) == tag)).ToList();
            return found.Count > 0 ? Page<BlogPage>(new { Posts = found, Tag = found[0].Tags.First(t => Posts.Slugify(t) == tag) }) : await Missing(ctx);
        });
        Get("/blog/feed.xml", async (Posts posts, SiteOptions site) => Results.Text(Feed(await posts.Live(DateTimeOffset.UtcNow), posts, site), "application/rss+xml", Encoding.UTF8));
        Get("/sitemap.xml", async (Posts posts, SiteOptions site) => Results.Text(Sitemap(await posts.Live(DateTimeOffset.UtcNow), site), "application/xml", Encoding.UTF8));
        Get("/robots.txt", (SiteOptions site) => Results.Text($"User-agent: *\nDisallow: /admin\nDisallow: /api/\n\nSitemap: {site.Url}/sitemap.xml\n"));

        Get("/og/{name}.png", async (string name, Posts posts, ShareImage images, HttpContext ctx) =>
        {
            var post = await posts.LiveOne(name, DateTimeOffset.UtcNow);
            var title = post?.Title ?? name switch { "home" => SiteOptions.Author, "blog" => $"{SiteOptions.Author} writes things down", _ => Content.Apps.FirstOrDefault(t => t.Slug == name)?.Name };
            if (title is null) return await Missing(ctx);
            ctx.Response.Headers.CacheControl = "public, max-age=86400";
            return Results.Bytes(images.Make(title, post?.Art), "image/png");
        });
        Get("/art/{year}/{name}.png", async (string year, string name, Art art, HttpContext ctx) =>
        {
            if (art.Png($"/media/{year}/{name}.art") is not { } png) return await Missing(ctx);
            ctx.Response.Headers.CacheControl = "public, max-age=31536000, immutable";
            return Results.Bytes(png, "image/png");
        });

        app.MapMethods("/dns/", Read, async (string? name, Posts posts, Dns dns) =>
        {
            var hasPosts = (await posts.Live(DateTimeOffset.UtcNow)).Count > 0;
            if (string.IsNullOrWhiteSpace(name)) return Page<DnsPage>(new { HasPosts = hasPosts });
            return Dns.Parse(name) is { } host ? Page<DnsPage>(new { HasPosts = hasPosts, Typed = name, Report = await dns.Look(host, DateTimeOffset.UtcNow) }) : Page<DnsPage>(new { HasPosts = hasPosts, Typed = name }, 400);
        }).RequireRateLimiting("dns");

        app.MapGet("/api/subdomains", async (string? name, Subdomains names, CancellationToken stop) =>
            Dns.Parse(name) is { } zone && zone.Contains('.') && !IPAddress.TryParse(zone, out _) ? Page<SubdomainList>(new { Report = await names.Find(zone, stop) }) : Results.BadRequest()).RequireRateLimiting("names");

        app.MapPost("/access/{id}", async (string id, HttpContext ctx, Access access, Posts posts) =>
        {
            if (Access.Find(id) is not { } project) return await Missing(ctx);
            if (!SameOrigin(ctx.Request) || !ctx.Request.HasFormContentType || ctx.Request.ContentLength is null or > 16384) return Results.BadRequest();
            var form = await ctx.Request.ReadFormAsync();
            // Only a program fills in the field nobody can see.
            var result = form["website"].ToString().Length > 0 ? new Access.Result(true, "Request sent.") : await access.Request(project, form["email"], form["github"], form["why"], DateTimeOffset.UtcNow);
            var status = result.Ok ? 200 : 400;
            return ctx.Request.Headers.Accept.ToString().Contains("application/json") ? Results.Json(new { result.Ok, result.Message }, statusCode: status)
                : Page<AccessPage>(new { HasPosts = (await posts.Live(DateTimeOffset.UtcNow)).Count > 0, Project = project, Result = result, Email = form["email"].ToString(), GitHub = form["github"].ToString(), Why = form["why"].ToString() }, status);
        }).RequireRateLimiting("access");

        Get("/heli-sim/", () => Page<HeliPage>());
        Get("/wing-profiler/", () => Page<WingPage>());
        Get("/wing-profiler/first-wing/", () => Page<FirstWingPage>());

        foreach (var tool in Content.Apps.Where(t => !t.Rendered))
        {
            IResult Open(Head head, IWebHostEnvironment env, HttpContext ctx)
            {
                var file = env.WebRootFileProvider.GetFileInfo($"{tool.Slug}/index.html");
                if (!file.Exists) return Results.NotFound();
                using var reader = new StreamReader(file.CreateReadStream());
                // The tools load models and map tiles from elsewhere, so the site's strict policy would break them.
                ctx.Response.Headers.Remove("Content-Security-Policy");
                return Results.Text(head.Inject(tool, reader.ReadToEnd()), "text/html", Encoding.UTF8);
            }
            Get(tool.Path, Open);
            // The radar app does its own routing.
            if (tool.Slug == "radar") Get("/radar/{**rest:nonfile}", Open);
        }

        app.MapPost("/api/pulse", async (HttpContext ctx, Analytics analytics, Posts posts, IWebHostEnvironment env) =>
        {
            // Your own visits are not visits, and reports only count when they come from our own pages.
            if (ctx.User.Identity?.IsAuthenticated == true || !SameOrigin(ctx.Request) || ctx.Request.ContentLength is null or > 32768) return Results.NoContent();
            try
            {
                using var body = await JsonDocument.ParseAsync(ctx.Request.Body);
                await analytics.Pulse(body.RootElement, ctx.Connection.RemoteIpAddress?.ToString() ?? "", ctx.Request.Headers.UserAgent.ToString(), path => IsPage(path, posts, env), DateTimeOffset.UtcNow);
            }
            catch (JsonException) { }
            return Results.NoContent();
        }).RequireRateLimiting("pulse");

        app.MapGet("/healthz", async (Sql sql) => { await sql.One("select 1 as ok"); return "ok"; });
    }

    /// <summary>Who a limit counts for. One IPv6 connection owns a whole /64, so the rest of the address says nothing.</summary>
    public static string Household(IPAddress? ip) => ip switch
    {
        null => "", { IsIPv4MappedToIPv6: true } => ip.MapToIPv4().ToString(), { AddressFamily: System.Net.Sockets.AddressFamily.InterNetworkV6 } => Convert.ToHexString(ip.GetAddressBytes()[..8]), _ => ip.ToString(),
    };

    public static bool SameOrigin(HttpRequest r) => Uri.TryCreate(r.Headers.Origin.ToString(), UriKind.Absolute, out var origin) && origin.Authority == r.Host.Value;

    /// <summary>Is this a page visitors can be on? Keeps invented addresses out of the statistics.</summary>
    static async Task<bool> IsPage(string path, Posts posts, IWebHostEnvironment env)
    {
        if (path is "/" or "/blog" or "/privacy" || path.StartsWith("/radar/") || Content.Apps.Any(t => t.Path == path)) return true;
        if (path.StartsWith("/blog/tag/")) return (await posts.Live(DateTimeOffset.UtcNow)).Any(p => p.Tags.Any(t => Posts.Slugify(t) == path[10..]));
        if (path.StartsWith("/blog/")) return await posts.LiveOne(path[6..], DateTimeOffset.UtcNow) is not null;
        return path.EndsWith(".html") && env.WebRootFileProvider.GetFileInfo(path).Exists;
    }

    /// <summary>One address per page: /x/index.html and /x become /x/, /blog/ becomes /blog.</summary>
    public static string? Canonical(string path)
    {
        if (path.EndsWith("/index.html")) return path[..^10];
        // The share image of the old site, still in link previews and image search, and the icon that browsers and crawlers guess at.
        if (path == "/preview.png") return "/og/home.png";
        if (path == "/favicon.ico") return "/icon.png";
        if (Content.Apps.Any(t => t.Path == path + "/")) return path + "/";
        return path.EndsWith('/') && (path.StartsWith("/blog/") || path is "/privacy/" or "/admin/") ? path.TrimEnd('/') : null;
    }

    /// <summary>The address leads nowhere: maybe it moved, otherwise a helpful 404.</summary>
    public static async Task<IResult> Missing(HttpContext ctx)
    {
        await using var db = await ctx.RequestServices.GetRequiredService<IDbContextFactory<AppDb>>().CreateDbContextAsync();
        // Postgres text cannot hold a NUL, so such an address cannot be on the list either.
        var path = (ctx.Request.Path.Value ?? "/").Replace("\0", "");
        if (await db.Redirects.AsNoTracking().FirstOrDefaultAsync(r => r.Path == path) is { } moved)
        {
            await db.Redirects.Where(r => r.Path == path).ExecuteUpdateAsync(s => s.SetProperty(r => r.Hits, r => r.Hits + 1));
            ctx.Response.Headers.CacheControl = "public, max-age=3600";
            return Results.Redirect(moved.Target, permanent: true);
        }
        var posts = ctx.RequestServices.GetRequiredService<Posts>();
        return Page<MissingPage>(new { HasPosts = (await posts.Live(DateTimeOffset.UtcNow)).Count > 0 }, 404);
    }

    static string Esc(string s) => SecurityElement.Escape(s);

    static string Feed(List<Post> live, Posts posts, SiteOptions site)
    {
        // Feed readers show the post elsewhere, so links and images need the full address.
        string Absolute(Post p) => Graph.NumbersOnly(posts.Rendered(p).Html).Replace("src=\"/", $"src=\"{site.Url}/").Replace("href=\"/", $"href=\"{site.Url}/")
            .Replace("href=\"#", $"href=\"{site.Url}/blog/{p.Slug}#").Replace("]]>", "]]]]><![CDATA[>");
        var items = live.Take(30).Select(p =>
            $"""
            <item>
            <title>{Esc(p.Title)}</title>
            <link>{site.Url}/blog/{p.Slug}</link>
            <guid isPermaLink="false">{site.Url}/#post-{p.Id}</guid>
            <pubDate>{p.PublishedAt:R}</pubDate>
            <description>{Esc(posts.Summary(p))}</description>
            {string.Concat(p.Tags.Select(t => $"<category>{Esc(t)}</category>"))}
            <content:encoded><![CDATA[{Absolute(p)}]]></content:encoded>
            </item>
            """);
        return $"""
            <?xml version="1.0" encoding="UTF-8"?>
            <rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
            <channel>
            <title>{SiteOptions.Author}</title>
            <link>{site.Url}/blog</link>
            <description>Writing by {SiteOptions.Author}</description>
            <language>en-za</language>
            <atom:link href="{site.Url}/blog/feed.xml" rel="self" type="application/rss+xml"/>
            {string.Join('\n', items)}
            </channel>
            </rss>
            """;
    }

    static string Sitemap(List<Post> live, SiteOptions site)
    {
        static DateTimeOffset? Changed(Post p) => p.UpdatedAt > p.PublishedAt ? p.UpdatedAt : p.PublishedAt;
        // File dates in a container are the build's, not the content's, so pages without a real date go without one.
        List<(string Path, DateTimeOffset? At)> urls = [("/", null)];
        if (live.Count > 0) urls.Add(("/blog", live.Max(Changed)));
        urls.AddRange(live.Select(p => ($"/blog/{p.Slug}", Changed(p))));
        urls.AddRange(Content.Apps.Where(t => !t.Hidden).Select(t => (t.Path, (DateTimeOffset?)null)));
        urls.Add(("/Stephan-Bredenhann-CV.pdf", null));
        return $"""
            <?xml version="1.0" encoding="UTF-8"?>
            <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
            {string.Join('\n', urls.Select(u => $"<url><loc>{site.Url}{Esc(u.Path)}</loc>{(u.At is { } at ? $"<lastmod>{at:yyyy-MM-dd}</lastmod>" : "")}</url>"))}
            </urlset>
            """;
    }
}
