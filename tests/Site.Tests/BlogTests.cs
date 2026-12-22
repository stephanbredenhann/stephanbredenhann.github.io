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
