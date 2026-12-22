using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Net.Mail;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;

namespace Site;

/// <summary>Someone who wants to read the source of a private project. Stored first, then mailed, so a mail problem loses nothing.</summary>
public sealed partial class Access(IDbContextFactory<AppDb> dbs, IHttpClientFactory http, SiteOptions site, ILogger<Access> log)
{
    public sealed record Result(bool Ok, string Message);
    const int MailsPerDay = 60;

    [GeneratedRegex(@"^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$", RegexOptions.IgnoreCase)] private static partial Regex UserName { get; }
    [GeneratedRegex(@"^[^\s@<>""]+@[^\s@<>""]+\.[^\s@<>"".]+$")] private static partial Regex Address { get; }

    static string Cut(string? s, int max) => (s ?? "").Replace("\0", "").Trim() is var t && t.Length > max ? t[..max] : t;

    public static Project? Find(string id) => Content.Work.FirstOrDefault(p => p.Id == id && p.Private.Length > 0);

    public async Task<Result> Request(Project project, string? email, string? github, string? why, DateTimeOffset now)
    {
        var from = Cut(email, 200);
        // People paste the link to their profile as often as the name.
        var user = Cut(github, 200).Split("github.com/")[^1].Trim('/', '@');
        if (!Address.IsMatch(from) || !MailAddress.TryCreate(from, out _)) return new(false, "That email address does not look right.");
        if (!UserName.IsMatch(user)) return new(false, "That is not a GitHub username. It is the part after github.com/ in your profile's address.");

        await using var db = await dbs.CreateDbContextAsync();
        var thanks = new Result(true, $"Request sent. If it is approved, GitHub sends {user} an invitation.");
        if (await db.AccessRequests.AnyAsync(r => r.Project == project.Id && r.GitHub.ToLower() == user.ToLower() && r.Ts > now.AddDays(-7))) return thanks;
        var asked = new AccessRequest { Ts = now, Project = project.Id, Email = from, GitHub = user, Why = Cut(why, 1000) };
        db.AccessRequests.Add(asked);
        await db.SaveChangesAsync();
        await Mail(db, asked, now);
        return thanks;
    }

    /// <summary>Another try for whatever did not go out.</summary>
    public async Task Retry(DateTimeOffset now)
    {
        await using var db = await dbs.CreateDbContextAsync();
        foreach (var r in await db.AccessRequests.Where(r => r.MailedAt == null && r.Ts > now.AddDays(-3)).OrderBy(r => r.Ts).Take(20).ToListAsync()) await Mail(db, r, now);
    }

    async Task Mail(AppDb db, AccessRequest r, DateTimeOffset now)
    {
        if (site.ResendKey.Length == 0 || Find(r.Project) is not { } project) return;
        if (await db.AccessRequests.CountAsync(x => x.MailedAt > now.AddDays(-1)) >= MailsPerDay) return;
        try
        {
            using var client = http.CreateClient();
            client.Timeout = TimeSpan.FromSeconds(10);
            using var request = new HttpRequestMessage(HttpMethod.Post, site.ResendUrl) { Content = JsonContent.Create(Message(r, project)) };
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", site.ResendKey);
            // The same request never arrives twice, even when the first answer got lost.
            request.Headers.Add("Idempotency-Key", $"access-{r.Id}-{r.Ts.ToUnixTimeSeconds()}");
            using var answer = await client.SendAsync(request);
            if (!answer.IsSuccessStatusCode) { log.LogError("Resend answered {Status}: {Body}", (int)answer.StatusCode, await answer.Content.ReadAsStringAsync()); return; }
            r.MailedAt = now;
            await db.SaveChangesAsync();
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { log.LogError(e, "Access request {Id} was stored but not mailed", r.Id); }
    }

    Dictionary<string, object> Message(AccessRequest r, Project project) => new()
    {
        ["from"] = site.ResendFrom,
        ["to"] = new[] { SiteOptions.Email },
        ["reply_to"] = r.Email,
        ["subject"] = $"{r.GitHub} asks for access to {project.Name}",
        // Plain text: nothing a stranger types can turn into a link or a picture.
        ["text"] = $"""
            {r.GitHub} would like to see the source of {project.Name}.

            Profile: https://github.com/{r.GitHub}
            Email: {r.Email}
            Why: {(r.Why.Length > 0 ? r.Why : "not given")}

            To say yes, add {r.GitHub} here with read access:
            {string.Join('\n', project.Private.Select(Settings))}

            Reply to this message to answer them.
            All requests: {site.Url}/admin/access
            """,
    };

    public static string Settings(string repo) => $"https://github.com/{repo}/settings/access";
}
