using System.Text.RegularExpressions;
using Site;

namespace Site.Tests;

public sealed class GraphTests(SiteApp app) : IClassFixture<SiteApp>
{
    static string Good(string kind, string text)
    {
        var (html, problem) = Graph.Draw(kind, text);
        Assert.Null(problem);
        return html;
    }
    static string Count(string html, string what) => Regex.Count(html, Regex.Escape(what)).ToString();

    [Fact]
    public void A_line_runs_from_the_first_to_the_last_value_and_breaks_where_one_is_missing()
    {
        var html = Good("line", "title: Visits & more\nunit: %\n\nMonth, A\nJan, 0\nFeb, 50\nMar,\nApr, 100");
        Assert.Contains("<figcaption>Visits &amp; more</figcaption>", html);
        // The last value stands alone behind the gap, so it is a dot.
        Assert.Contains("d=\"M0 100L33.33 50M100 0h0\"", html);
        Assert.Contains("<b>100%</b>", html);
        Assert.Contains("<th scope=\"row\">Feb</th><td class=\"num\">50</td>", html);
    }

    [Fact]
    public void Dates_stand_as_far_apart_as_they_are()
    {
        var html = Good("line", "Day, A\n2026-01-01, 1\n2026-01-02, 2\n2026-01-11, 3");
        Assert.Contains("L10 ", html);
        Assert.Contains("1 Jan 2026", html);
    }

    [Theory]
    [InlineData("A\tB\nx\t1,5\ny\t3", "50%")]             // a comma as the decimal sign, pasted from a spreadsheet
    [InlineData("A;B\nx;1,5\ny;3", "50%")]
    [InlineData("A\tB\nx\tR 1,500\ny\t3,000", "50%")]      // a comma between thousands
    [InlineData("A,B\nx,\"1,500\"\ny,3 000", "50%")]
    [InlineData("A,B\nx,-1\ny,1", "50%")]                  // below zero the bar grows the other way
    public void Numbers_are_read_the_way_they_were_meant(string text, string width) => Assert.Contains($"width:{width}", Good("bars", text));

    [Fact]
    public void Bars_and_points_carry_their_values()
    {
        var bars = Good("bars", "unit: R\n\nWhat, Now, Then\nRoad, 1922500, 800\nShed, , 5");
        Assert.Contains("<b>R1\u00a0922\u00a0500</b>", bars.Replace("&#160;", "\u00a0"));
        Assert.Contains("Not known", bars);
        Assert.Equal("1", Count(bars, "<i class=\"s1\" style"));
        Assert.Equal("2", Count(bars, "<i class=\"s2\" style"));
        var points = Good("points", "Who, Hours, Mark\nA, 0, 0\nB, 10, 100");
        Assert.Contains("left:100%;bottom:100%", points);
        Assert.Equal("2", Count(points, "graph__dot"));
    }

    [Theory]
    [InlineData("line", "A,B", "at least one row")]
    [InlineData("line", "A,B\nx,three", "&quot;three&quot; in row 2 is not a number")]
    [InlineData("line", "A,B\nx,1,2", "row 2 has 3 values")]
    [InlineData("line", "A,B,C,D,E,F\nx,1,2,3,4,5", "at most 4")]
    [InlineData("bars", "A,B\nx,", "no numbers")]
    [InlineData("points", "A,B\n1,", "misses a number")]
    [InlineData("pie", "A,B\nx,1", "line, bars, points, table")]
    public void What_is_wrong_is_said_and_the_text_stays(string kind, string text, string says)
    {
        var (html, problem) = Graph.Draw(kind, text);
        Assert.NotNull(problem);
        Assert.Contains(says, html);
        Assert.Contains("<pre>", html);
    }

    [Fact]
    public void Odd_numbers_do_not_break_it()
    {
        foreach (var kind in (string[])["line", "bars", "points"])
            foreach (var rows in (string[])["1,0", "1,-5", "1,0\n2,0", "1,1e15\n2,1", "1,0.0001\n2,0.0002", "1,-3\n2,-900"])
                Assert.DoesNotMatch("NaN|∞|Infinity", Good(kind, "A,B\n" + rows));
    }

    [Fact]
    public async Task A_graph_is_on_the_page_and_the_feed_gets_its_numbers()
    {
        var now = DateTimeOffset.UtcNow;
        var posts = app.Get<Posts>();
        var post = await posts.Create(now);
        await posts.Save(post.Id, new("With a graph", Body: "Look:\n\n```graph bars\ntitle: <b>Speed</b>\n\nWay, Time\n<script>alert(1)</script>, 13\nNew, 5\n```\n\nDone.", Published: true), now);
        var html = await app.Text("/blog/with-a-graph");
        Assert.Contains("graph--bars", html);
        Assert.Contains("&lt;b&gt;Speed", html);
        Assert.DoesNotContain("<script>alert", html);
        var feed = await app.Text("/blog/feed.xml");
        Assert.Contains("<td class=\"num\">13</td>", feed);
        Assert.DoesNotContain("graph__bar", feed);
        // Numbers are not words.
        Assert.Equal(2, posts.Render("Look:\n\n```graph\nA,B\nx,1\n```\n\nDone.").Words);
        Assert.Single(posts.Render("```graph\nnothing\n```").GraphProblems);
    }
}
