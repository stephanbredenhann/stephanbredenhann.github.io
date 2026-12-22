using System.Text.Json;
using System.Text.RegularExpressions;

namespace Site.Tests;

public class BlogTests(SiteApp app) : IClassFixture<SiteApp>
{
    static readonly DateTimeOffset Now = DateTimeOffset.UtcNow;
    Posts Posts => app.Get<Posts>();

    async Task<Post> Write(PostPatch patch) => (await Posts.Save((await Posts.Create(Now)).Id, patch, Now))!;
    async Task<Post> Change(Post p, PostPatch patch) => (await Posts.Save(p.Id, patch, Now))!;

    [Fact]
    public async Task A_piece_of_art_shows_on_the_page_in_the_feed_and_when_shared()
    {
        var cookie = (await app.Login(SiteApp.Password, "8.8.4.5")).Header("Set-Cookie")!.Split(';')[0];
        Task<Answer> Upload(byte[] bytes) => app.Ask("/admin/api/art", HttpMethod.Post, content: new ByteArrayContent(bytes), headers: [("Cookie", cookie), ("Origin", app.Base)]);
        // 30 by 20 cells, a character being two thirds as wide as it is high.
        var piece = new byte[10 + 30 * 20 * 2];
        foreach (var (i, v) in ((ushort[])[30, 20, 400, 600, 50]).Index()) BitConverter.TryWriteBytes(piece.AsSpan(i * 2), v);
        piece.AsSpan(10, 600).Fill(200);
        Assert.Equal(415, (await Upload(piece[..^1])).Status);
        Assert.Equal(415, (await Upload(System.Text.Encoding.UTF8.GetBytes("<script>alert(1)</script>"))).Status);
        Assert.Equal(401, (await app.Ask("/admin/api/art", HttpMethod.Post, content: new ByteArrayContent(piece), headers: ("Origin", app.Base))).Status);
        var url = (await Upload(piece)).Json.GetProperty("url").GetString()!;
        Assert.EndsWith("-1200x1200.art", url);
        Assert.Equal(piece, (await app.Ask(url)).Bytes);

        var now = DateTimeOffset.UtcNow;
        var posts = app.Get<Posts>();
        var post = await posts.Create(now);
        await posts.Save(post.Id, new("With a piece of art", Body: $"Look:\n\n![A square]({url})", Published: true), now);
        var before = (await app.Ask("/og/with-a-piece-of-art.png")).Bytes;
        // Only our own pieces can be used, and an empty text takes one away.
        Assert.Null((await posts.Save(post.Id, new(Art: "https://evil.example/x.art"), now))!.Art);
        Assert.Equal(url, (await posts.Save(post.Id, new(Art: url), now))!.Art);
        Assert.Equal(url, (await posts.Save(post.Id, new(Title: "With a piece of art"), now))!.Art);

        var flat = url.Replace("/media/", "/art/").Replace(".art", ".png");
        var html = await app.Text("/blog/with-a-piece-of-art");
        Assert.Equal(3, html.Split($"data-art=\"{url}\"").Length);
        Assert.Contains("alt=\"A square\"", html);
        Assert.Contains($"{app.Base}{flat}", await app.Text("/blog/feed.xml"));
        var picture = await app.Ask(flat);
        Assert.Equal((200, "image/png"), (picture.Status, picture.Header("Content-Type")));
        Assert.Equal(404, (await app.Ask("/art/2026/0000000000000000-1200x1200.png")).Status);
        Assert.NotEqual(before, (await app.Ask("/og/with-a-piece-of-art.png")).Bytes);
        Assert.Null((await posts.Save(post.Id, new(Art: ""), now))!.Art);
    }

    /// <summary>The worker with the models may fetch them and run them. Everything else keeps the strict policy.</summary>
    [Fact]
    public async Task Only_the_model_worker_gets_the_wider_policy()
    {
        Assert.Contains("wasm-unsafe-eval", (await app.Ask("/assets/models.worker-xxxxxxxx.js")).Header("Content-Security-Policy"));
        foreach (var path in (string[])["/", "/admin", "/blog"]) Assert.DoesNotContain("wasm", (await app.Ask(path)).Header("Content-Security-Policy"));
    }

    [Fact]
    public async Task The_address_follows_the_title_until_the_post_is_public_then_leaves_a_redirect()
    {
        var p = await Write(new(Title: "Héllo, wêreld! It’s me", Body: "Hi"));
        Assert.Equal("hello-wereld-its-me", p.Slug);
        p = await Change(p, new(Published: true));
        Assert.NotNull(p.PublishedAt);
        p = await Change(p, new(Title: "New title"));
        Assert.Equal("hello-wereld-its-me", p.Slug);

        p = await Change(p, new(Slug: "second"));
        p = await Change(p, new(Slug: "third"));
        foreach (var old in (string[])["hello-wereld-its-me", "second"])
        {
            var r = await app.Ask($"/blog/{old}");
            Assert.Equal((301, "/blog/third"), (r.Status, r.Header("Location")));
        }
        // Back to an address it had before: no circle.
        await Change(p, new(Slug: "second"));
        Assert.Equal(200, (await app.Ask("/blog/second")).Status);
        Assert.Equal("/blog/second", (await app.Ask("/blog/third")).Header("Location"));

        Assert.Equal("second-2", (await Write(new(Slug: "second"))).Slug);
        Assert.Equal("tag-post", (await Write(new(Slug: "tag"))).Slug);
    }

    [Fact]
    public async Task Drafts_and_scheduled_posts_are_invisible_everywhere()
    {
        var draft = await Write(new(Title: "Secret draft", Body: "x"));
        var later = await Write(new(Title: "Later post", Body: "x", Published: true, PublishedAt: Now.AddHours(1)));
        foreach (var p in (Post[])[draft, later])
        {
            Assert.Equal(404, (await app.Ask($"/blog/{p.Slug}")).Status);
            Assert.Equal(404, (await app.Ask($"/og/{p.Slug}.png")).Status);
            foreach (var page in (string[])["/", "/blog", "/blog/feed.xml", "/sitemap.xml"]) Assert.DoesNotContain(p.Slug, await app.Text(page));
        }
        Assert.Contains(await Posts.Live(Now.AddHours(2)), p => p.Id == later.Id);
    }

    [Fact]
    public async Task What_search_engines_need_is_on_the_page()
    {
        var p = await Write(new(Title: "Quotes \"&\" <tags>", Description: "A \"described\" post & more", Tags: ["JS", "js", "Data"], Published: true,
            Body: "## One\n\ntext </script><b>x</b>\n\n## Two\n\n![cat](/media/a.webp)"));
        Assert.Equal(["js", "data"], p.Tags);

        var html = await app.Text($"/blog/{p.Slug}");
        Assert.Contains($"<link rel=\"canonical\" href=\"{app.Base}/blog/{p.Slug}\"", html);
        Assert.Matches("<title>Quotes &quot;&amp;&quot; &lt;tags&gt;</title>", html);
        Assert.Single(Regex.Matches(html, "<h1"));
        Assert.Contains("id=\"one\"", html);

        var data = JsonDocument.Parse(Regex.Match(html, "<script type=\"application/ld\\+json\">(.*?)</script>", RegexOptions.Singleline).Groups[1].Value).RootElement;
        var post = data.GetProperty("@graph").EnumerateArray().Single(x => x.GetProperty("@type").GetString() == "BlogPosting");
        Assert.Equal(p.Title, post.GetProperty("headline").GetString());
        foreach (var name in (string[])["datePublished", "dateModified", "image", "author"]) Assert.True(post.TryGetProperty(name, out _), name);

        var map = await app.Text("/sitemap.xml");
        Assert.Contains($"/blog/{p.Slug}</loc>", map);
        Assert.Contains("/timetable/", map);
        Assert.DoesNotContain("/benchmark/", map);
        Assert.Contains($"src=\"{app.Base}/media/a.webp\"", await app.Text("/blog/feed.xml"));
        System.Xml.Linq.XDocument.Parse(await app.Text("/blog/feed.xml"));
        System.Xml.Linq.XDocument.Parse(map);

        var picture = await app.Ask($"/og/{p.Slug}.png");
        Assert.Equal("image/png", picture.Header("Content-Type"));
        Assert.True(picture.Bytes.Length > 20000);
        Assert.Contains("noindex", await app.Text("/blog/tag/data"));
        Assert.Equal(404, (await app.Ask("/blog/tag/none")).Status);
    }

    [Fact]
    public void Markdown_has_safe_links_unique_ids_and_image_sizes()
    {
        var r = Posts.Render("# A\n\n## A\n\n[x](javascript:alert(1)) [in](/radar/) [out](https://x.example)\n\n```nope\n<i>\n```\n\n![](/a.png)\n\n![b](/media/2026/abc-640x480.png)");
        Assert.DoesNotContain("javascript:", r.Html);
        Assert.Contains("id=\"a\"", r.Html);
        Assert.Contains("id=\"a-2\"", r.Html);
        Assert.DoesNotContain("<h1", r.Html);
        Assert.Contains("&lt;i&gt;", r.Html);
        Assert.Contains("width=\"640\" height=\"480\"", r.Html);
        Assert.Matches("href=\"https://x.example\" rel=\"noopener\"", r.Html);
        Assert.Equal((1, 1, 2), (r.InternalLinks, r.MissingAlt, r.Images));

        var summary = Posts.Summary("", Posts.Render(string.Concat(Enumerable.Repeat("word ", 100))));
        Assert.True(summary.Length <= 156 && summary.EndsWith('…'));
    }

    [Fact]
    public async Task Earlier_versions_are_kept_but_not_one_per_keystroke()
    {
        var p = await Posts.Create(Now);
        foreach (var (body, seconds) in (ValueTuple<string, int>[])[("one", 0), ("two", 1), ("three", 2), ("four", 700)]) await Posts.Save(p.Id, new(Title: "T", Body: body), Now.AddSeconds(seconds));
        Assert.Equal(2, await app.Count("revisions where post_id = $1", p.Id));
        Assert.Equal("four", (await Posts.Find(p.Id))!.Body);
    }
}
