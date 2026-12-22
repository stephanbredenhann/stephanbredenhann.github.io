using System.Net;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Site.Tests;

public class AccessTests(SiteApp app) : IClassFixture<SiteApp>
{
    int _visitor;
    async Task<Answer> Send(string github, string email, string project = "inppms", string? origin = null, string website = "", string why = "Curious", string accept = "application/json") =>
        await app.Ask($"/access/{project}", HttpMethod.Post, content: new FormUrlEncodedContent(new Dictionary<string, string> { ["github"] = github, ["email"] = email, ["why"] = why, ["website"] = website }),
            headers: [("Origin", origin ?? app.Base), ("Accept", accept), ("X-Forwarded-For", $"9.{Random.Shared.Next(1, 250)}.{Random.Shared.Next(1, 250)}.{++_visitor}")]);
    int Mails(string about) => app.Outside.Sent.Count(s => s.Request.RequestUri!.Host == "api.resend.com" && s.Body.Contains(about));

    [Fact]
    public async Task A_request_is_stored_and_mailed_once()
    {
        app.Outside.Answers["api.resend.com"] = (HttpStatusCode.OK, "{}");
        var first = await Send("https://github.com/Octo-Cat/", "octo@example.com", why: "Reading <b>code</b>");
        Assert.True(first.Status == 200 && first.Json.GetProperty("ok").GetBoolean(), first.Text);
        Assert.Equal(200, (await Send("octo-cat", "octo@example.com")).Status);
        Assert.Equal(1, await app.Count("access_requests where github = 'Octo-Cat' and mailed_at is not null"));
        Assert.Equal(1, Mails("Octo-Cat"));
        var (request, body) = app.Outside.Sent.Single(s => s.Body.Contains("Octo-Cat"));
        Assert.Equal("Bearer re_test", request.Headers.Authorization!.ToString());
        Assert.StartsWith("access-", request.Headers.GetValues("Idempotency-Key").Single());
        var mail = System.Text.Json.JsonDocument.Parse(body).RootElement;
        Assert.Equal((SiteOptions.Email, "octo@example.com"), (mail.GetProperty("to")[0].GetString(), mail.GetProperty("reply_to").GetString()));
        Assert.Contains("https://github.com/INF-370-2026/EPI-USE_ERP_API/settings/access", mail.GetProperty("text").GetString());
        Assert.False(mail.TryGetProperty("html", out _));
    }

    [Fact]
    public async Task Bad_input_other_sites_and_robots_get_nowhere()
    {
        Assert.Equal(400, (await Send("not a name", "a@example.com")).Status);
        Assert.Equal(400, (await Send("good-name", "not an address")).Status);
        Assert.Equal(400, (await Send("good-name", "a@example.com\nBcc: b@example.com")).Status);
        Assert.Equal(400, (await Send("good-name", "a@example.com", origin: "https://evil.example")).Status);
        // This project is public, so there is nothing to ask for.
        Assert.Equal(404, (await Send("good-name", "a@example.com", project: "local-kanban")).Status);
        Assert.Equal(200, (await Send("good-name", "a@example.com", website: "https://spam.example")).Status);
        Assert.Equal(0, await app.Count("access_requests where github = 'good-name'"));
    }

    [Fact]
    public async Task Without_scripts_the_answer_is_a_page_that_keeps_what_was_typed()
    {
        var page = await Send("bad name", "kept@example.com", accept: "text/html");
        Assert.Equal(400, page.Status);
        Assert.Contains("kept@example.com", page.Text);
        Assert.Contains("That is not a GitHub username", page.Text);
    }

    [Fact]
    public async Task Mail_that_failed_goes_out_later()
    {
        app.Outside.Answers.Remove("api.resend.com");
        Assert.Equal(200, (await Send("later-user", "later@example.com", "road-paving")).Status);
        Assert.Equal(1, await app.Count("access_requests where github = 'later-user' and mailed_at is null"));
        app.Outside.Answers["api.resend.com"] = (HttpStatusCode.OK, "{}");
        await app.Get<Access>().Retry(DateTimeOffset.UtcNow);
        Assert.Equal(1, await app.Count("access_requests where github = 'later-user' and mailed_at is not null"));
    }
}
