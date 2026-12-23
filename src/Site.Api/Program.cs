using System.Diagnostics;
using System.Net;
using System.Text.RegularExpressions;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.FileProviders;
using Npgsql;
using Site;

if (args is ["totp"])
{
    var secret = Doorman.NewSecret();
    Console.WriteLine($"ADMIN_TOTP_SECRET={secret}\n\nAdd it to your authenticator app by hand, or as a QR code of this line:\notpauth://totp/Website%20admin?secret={secret}&issuer=stephanbredenhann.dev");
    return;
}

var demo = args is ["demo"];
var builder = WebApplication.CreateBuilder(demo ? ["--environment", "Development"] : args);
if (demo) builder.Configuration.AddInMemoryCollection(Demo.Settings(builder.Configuration.GetConnectionString("Default")!));
builder.WebHost.ConfigureKestrel(o => o.AddServerHeader = false);

builder.Services.AddSingleton(sp => SiteOptions.From(sp.GetRequiredService<IConfiguration>(), sp.GetRequiredService<IHostEnvironment>()));
builder.Services.AddSingleton(sp => NpgsqlDataSource.Create(sp.GetRequiredService<IConfiguration>().GetConnectionString("Default") ?? throw new InvalidOperationException("ConnectionStrings:Default is missing")));
builder.Services.AddDbContextFactory<AppDb>((sp, o) => o.UseNpgsql(sp.GetRequiredService<NpgsqlDataSource>()).UseSnakeCaseNamingConvention());
builder.Services.AddSingleton<Sql>().AddSingleton<Live>().AddSingleton<Analytics>().AddSingleton<Posts>().AddSingleton<Reports>().AddSingleton<Art>().AddSingleton<ShareImage>().AddSingleton<Doorman>()
    .AddSingleton<WebAssets>().AddSingleton<Head>().AddSingleton<HitLog>().AddSingleton<Demo>()
    .AddSingleton<Access>().AddSingleton<RoadFund>().AddSingleton<Site.Dns>().AddSingleton<Subdomains>().AddSingleton<IResolver, PublicResolver>();
builder.Services.AddHttpClient();
builder.Services.AddMemoryCache(o => o.SizeLimit = 1000);
builder.Services.AddHostedService(sp => sp.GetRequiredService<HitLog>());
builder.Services.AddHostedService(sp => sp.GetRequiredService<RoadFund>());
builder.Services.AddHostedService<Housekeeper>();
builder.Services.AddRazorComponents();
builder.Services.AddAuthentication("admin").AddScheme<AuthenticationSchemeOptions, AdminCookie>("admin", null);
builder.Services.AddAuthorization();
builder.Services.AddRateLimiter(o =>
{
    void PerVisitor(string name, int permits, TimeSpan window) => o.AddPolicy(name, ctx => RateLimitPartition.GetFixedWindowLimiter(PublicApi.Household(ctx.Connection.RemoteIpAddress), _ => new() { PermitLimit = permits, Window = window }));
    PerVisitor("pulse", 120, TimeSpan.FromMinutes(1));
    PerVisitor("dns", 30, TimeSpan.FromMinutes(1));
    PerVisitor("names", 10, TimeSpan.FromMinutes(1));
    PerVisitor("access", 8, TimeSpan.FromHours(1));
    o.RejectionStatusCode = 429;
    o.OnRejected = (c, _) => new(c.HttpContext.Request.Path.StartsWithSegments("/api") ? Task.CompletedTask : c.HttpContext.Response.WriteAsync("That was a lot of requests in a short time. Try again in a while.", CancellationToken.None));
});

var app = builder.Build();
var site = app.Services.GetRequiredService<SiteOptions>();
Directory.CreateDirectory(site.Uploads);

// Before the first request, so /healthz only answers once the tables are there.
await using (var db = await app.Services.GetRequiredService<IDbContextFactory<AppDb>>().CreateDbContextAsync())
{
    if (demo) await db.Database.EnsureDeletedAsync();
    await db.Database.MigrateAsync();
}
if (demo) await app.Services.GetRequiredService<Demo>().Fill();

// Only Caddy may set X-Forwarded-For, or anyone could pick their own address. Without this setting only loopback is trusted.
var forwarded = new ForwardedHeadersOptions { ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto, ForwardLimit = 1 };
var trusted = (app.Configuration["ForwardedHeaders:KnownNetworks"] ?? "").Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
if (trusted.Length > 0)
{
    forwarded.KnownIPNetworks.Clear();
    forwarded.KnownProxies.Clear();
    foreach (var t in trusted) forwarded.KnownIPNetworks.Add(t.Contains('/') ? System.Net.IPNetwork.Parse(t) : new(IPAddress.Parse(t), t.Contains(':') ? 128 : 32));
}
else if (app.Environment.IsProduction()) throw new InvalidOperationException("ForwardedHeaders:KnownNetworks is missing; set TRUSTED_PROXIES in deploy/.env to Caddy's network.");
app.UseForwardedHeaders(forwarded);

var hits = app.Services.GetRequiredService<HitLog>();
var asset = new Regex(@"\.(css|js|mjs|json|png|jpe?g|webp|avif|gif|svg|ico|woff2|wasm|map|art)$", RegexOptions.Compiled);
app.Use(async (ctx, next) =>
{
    var began = Stopwatch.GetTimestamp();
    var headers = ctx.Response.Headers;
    headers.XContentTypeOptions = "nosniff";
    headers.XFrameOptions = "SAMEORIGIN";
    headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    headers.ContentSecurityPolicy = ctx.Request.Path.Value?.StartsWith("/assets/models.worker") == true ? Head.ModelPolicy : Head.Policy;
    headers.CacheControl = "no-cache";
    await next();
    // Pages, documents, feeds, and anything that went wrong. Not stylesheets, not the admin, not your own visits.
    var path = ctx.Request.Path.Value ?? "/";
    if (path.StartsWith("/admin") || path.StartsWith("/api/") || path == "/healthz" || ctx.User.Identity?.IsAuthenticated == true) return;
    if (ctx.Response.StatusCode >= 400 || !asset.IsMatch(path))
        hits.Add(path, ctx.Response.StatusCode, Stopwatch.GetElapsedTime(began).TotalMilliseconds, ctx.Request.Headers.UserAgent.ToString(), ctx.Request.Headers.Referer, DateTimeOffset.UtcNow);
});
if (!app.Environment.IsDevelopment()) app.UseExceptionHandler(e => e.Run(ctx => ctx.Response.WriteAsync("Something broke on the server.")));
app.Use((ctx, next) =>
{
    if (PublicApi.Canonical(ctx.Request.Path.Value ?? "/") is not { } to) return next(ctx);
    ctx.Response.Headers.CacheControl = "public, max-age=3600";
    ctx.Response.Redirect(to + ctx.Request.QueryString, permanent: true);
    return Task.CompletedTask;
});
app.UseRouting();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

const string forever = "public, max-age=31536000, immutable";
var hashed = new Regex(@"^/(assets/.+-[\w-]{8}\.\w+|radar/.+-[A-Z0-9]{8}\.\w+)$", RegexOptions.Compiled);
var picture = new Regex(@"\.(png|ico|svg|webp|webm|mp4|bin)$", RegexOptions.Compiled);
void Cache(StaticFileResponseContext c)
{
    var path = c.Context.Request.Path.Value!;
    c.Context.Response.Headers.CacheControl = path.StartsWith("/media/") || hashed.IsMatch(path) ? forever : picture.IsMatch(path) ? "public, max-age=86400" : "no-cache";
}
// Nothing in a folder that starts with a dot, such as the build's own manifest.
app.UseWhen(ctx => ctx.Request.Path.Value?.Contains("/.") != true, files => files.UseStaticFiles(new StaticFileOptions { OnPrepareResponse = Cache }));
var types = new FileExtensionContentTypeProvider();
types.Mappings[".art"] = "application/octet-stream";
app.UseStaticFiles(new StaticFileOptions { FileProvider = new PhysicalFileProvider(site.Uploads), RequestPath = "/media", OnPrepareResponse = Cache, ContentTypeProvider = types });
app.Use(async (ctx, next) =>
{
    if (ctx.GetEndpoint() is not null) await next(ctx);
    else await (await PublicApi.Missing(ctx)).ExecuteAsync(ctx);
});

app.MapPublic();
app.MapAdmin();
if (!demo) app.Run();
else
{
    Console.WriteLine($"\n  Site    {site.Url}\n  Admin   {site.Url}/admin   password: {site.AdminPassword}\n");
    app.Run(site.Url);
}

public partial class Program;
