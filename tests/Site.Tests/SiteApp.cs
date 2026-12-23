using System.Net;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Site.Tests;

/// <summary>
/// The whole site on its own port with its own empty database, so test classes can run side by side.
/// Needs Postgres: the one in compose.yaml, or ConnectionStrings__Test.
/// </summary>
public sealed class SiteApp : WebApplicationFactory<Program>, IAsyncLifetime
{
    public const string Password = "correct horse battery";
    public const string Chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";

    static readonly string Postgres = Environment.GetEnvironmentVariable("ConnectionStrings__Test") ?? "Host=127.0.0.1;Port=5434;Username=site;Password=site";
    readonly string _uploads = Directory.CreateTempSubdirectory("site-test-").FullName;
    readonly int _port = FreePort();

    public string Base => $"http://localhost:{_port}";
    public HttpClient Http { get; private set; } = null!;
    public T Get<T>() where T : notnull => Services.GetRequiredService<T>();
    public Sql Sql => Get<Sql>();

    static int _lastPort = Random.Shared.Next(20000, 30000);

    /// <summary>Below the range the system gives to outgoing connections, so nothing takes the port before the site does.</summary>
    static int FreePort()
    {
        while (true)
        {
            var port = Interlocked.Increment(ref _lastPort);
            using var listener = new TcpListener(IPAddress.Loopback, port);
            try { listener.Start(); return port; }
            catch (SocketException) { }
        }
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Production");
        foreach (var (key, value) in new Dictionary<string, string>
        {
            ["ConnectionStrings:Default"] = $"{Postgres};Database=site_test_{Guid.NewGuid():N};Maximum Pool Size=20",
            ["SITE_URL"] = Base,
            ["ADMIN_PASSWORD"] = Password,
            ["RESEND_API_KEY"] = "re_test",
            ["RESEND_FROM"] = "Site <site@example.com>",
            // Tests never ask the real services.
            ["ROAD_STATS_URL"] = "",
            ["Uploads:Root"] = _uploads,
            // The test client is the proxy, so tests can pretend to be different visitors.
            ["ForwardedHeaders:KnownNetworks"] = "127.0.0.1,::1",
            ["Logging:LogLevel:Default"] = "Warning",
            // Creating the database starts with a connection that fails, which EF reports as an error.
            ["Logging:LogLevel:Microsoft.EntityFrameworkCore.Database.Connection"] = "None",
        }) builder.UseSetting(key, value);
        builder.ConfigureTestServices(services =>
        {
            services.AddSingleton<IResolver>(Resolver);
            services.ConfigureHttpClientDefaults(client => client.ConfigurePrimaryHttpMessageHandler(() => Outside));
        });
    }

    public FakeResolver Resolver { get; } = new();
    public FakeOutside Outside { get; } = new();

    public ValueTask InitializeAsync()
    {
        UseKestrel(_port);
        StartServer();
        Http = new(new SocketsHttpHandler { AllowAutoRedirect = false, UseCookies = false }) { BaseAddress = new(Base) };
        return ValueTask.CompletedTask;
    }

    public override async ValueTask DisposeAsync()
    {
        await using (var db = await Get<IDbContextFactory<AppDb>>().CreateDbContextAsync()) await db.Database.EnsureDeletedAsync();
        Http.Dispose();
        await base.DisposeAsync();
        Directory.Delete(_uploads, recursive: true);
    }

    /// <summary>One request, as a visitor with Chrome unless told otherwise. A null header value leaves that header out.</summary>
    public async Task<Answer> Ask(string path, HttpMethod? method = null, object? json = null, HttpContent? content = null, params (string Name, string? Value)[] headers)
    {
        // Sent exactly as written, so ../ and %2e reach the server.
        var uri = new Uri(Base + path, new UriCreationOptions { DangerousDisablePathAndQueryCanonicalization = true });
        using var request = new HttpRequestMessage(method ?? HttpMethod.Get, uri);
        if (json is not null)
        {
            content = JsonContent.Create(json);
            await content.LoadIntoBufferAsync();
        }
        request.Content = content;
        foreach (var (name, value) in headers.Prepend(("User-Agent", Chrome)))
        {
            request.Headers.Remove(name);
            if (value is not null) request.Headers.TryAddWithoutValidation(name, value);
        }
        using var response = await Http.SendAsync(request);
        return new(response.StatusCode, await response.Content.ReadAsByteArrayAsync(), response.Headers.Concat(response.Content.Headers).ToDictionary(h => h.Key, h => string.Join(", ", h.Value), StringComparer.OrdinalIgnoreCase));
    }

    public Task<Answer> Login(string password, string ip, string? origin = null) =>
        Ask("/admin/api/login", HttpMethod.Post, new { password }, null, ("Origin", origin ?? Base), ("X-Forwarded-For", ip));

    public async Task<string> Text(string path) => (await Ask(path)).Text;
    public async Task<long> Count(string from, params object?[] args) => (await Sql.One($"select count(*) as n from {from}", args)).Get<long>("n");
}

/// <summary>Answers from a zone written in the test. Everything else does not exist.</summary>
public sealed class FakeResolver : IResolver
{
    public Dictionary<(string Name, string Type), string[]> Zone { get; } = [];
    public Task<DnsReply> Ask(string name, int type, CancellationToken stop)
    {
        var kind = DnsWire.TypeName(type);
        // An alias answers whatever is asked, as it does on the internet.
        if (Zone.ContainsKey((name, "CNAME"))) kind = "CNAME";
        if (Zone.TryGetValue((name, kind), out var values)) return Task.FromResult(new DnsReply("NoError", false, [.. values.Select(v => new DnsEntry(kind, name, 300, v))]));
        return Task.FromResult(new DnsReply(Zone.Keys.Any(k => k.Name == name || k.Name.EndsWith("." + name)) ? "NoError" : "NotExistentDomain", false, []));
    }
}

/// <summary>Every service the server calls. A test says what a host answers, and reads what was sent.</summary>
public sealed class FakeOutside : HttpMessageHandler
{
    public Dictionary<string, (HttpStatusCode Code, string Body)> Answers { get; } = [];
    public System.Collections.Concurrent.ConcurrentQueue<(HttpRequestMessage Request, string Body)> Sent { get; } = [];
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken stop)
    {
        Sent.Enqueue((request, request.Content is null ? "" : await request.Content.ReadAsStringAsync(stop)));
        var (code, body) = Answers.GetValueOrDefault(request.RequestUri!.Host, (HttpStatusCode.ServiceUnavailable, ""));
        return new(code) { Content = new StringContent(body) };
    }
    // The client factory throws handlers away after two minutes; this one is shared.
    protected override void Dispose(bool disposing) { }
}

public sealed record Answer(HttpStatusCode Code, byte[] Bytes, Dictionary<string, string> Headers)
{
    public int Status => (int)Code;
    public string Text => System.Text.Encoding.UTF8.GetString(Bytes);
    public JsonElement Json => JsonDocument.Parse(Bytes).RootElement;
    public string? Header(string name) => Headers.GetValueOrDefault(name);
}
