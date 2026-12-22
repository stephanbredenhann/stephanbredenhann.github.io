using System.Text.RegularExpressions;
using Markdig;
using Markdig.Helpers;
using Markdig.Renderers.Html;
using Markdig.Syntax;
using Markdig.Syntax.Inlines;

namespace Site;

public sealed record Heading(string Id, int Level, string Text);
public sealed record Rendered(string Html, string Text, IReadOnlyList<Heading> Toc, int Words, string? FirstImage, int Images, int MissingAlt, int InternalLinks, IReadOnlyList<string> GraphProblems)
{
    public int Minutes => Math.Max(1, (int)Math.Round(Words / 220.0));
}

/// <summary>Markdown to HTML, plus everything derived from it: contents list, word count, first image.</summary>
public static partial class PostMarkdown
{
    static readonly MarkdownPipeline Pipeline = new MarkdownPipelineBuilder().UsePipeTables().UseEmphasisExtras().UseAutoLinks().UseTaskLists().UseFootnotes().Build();

    [GeneratedRegex(@"[\p{L}\p{N}][\p{L}\p{N}'’-]*")] private static partial Regex Word { get; }
    [GeneratedRegex(@"^\s*(javascript|data|vbscript):", RegexOptions.IgnoreCase)] private static partial Regex Unsafe { get; }
    /// <summary>Uploads carry their size in the name, so the page can reserve the space before the image arrives.</summary>
    [GeneratedRegex(@"^/media/.+-(\d+)x(\d+)\.\w+$")] private static partial Regex Sized { get; }

    public static Rendered Render(string markdown, Uri site)
    {
        var doc = Markdown.Parse(markdown, Pipeline);
        var toc = new List<Heading>();
        var used = new Dictionary<string, int>();
        string? firstImage = null;
        int images = 0, missingAlt = 0, internalLinks = 0;

        foreach (var link in doc.Descendants<LinkInline>().ToList())
        {
            var url = link.Url ?? "";
            if (Unsafe.IsMatch(url)) { link.Url = "#"; continue; }
            if (link.IsImage)
            {
                var flat = Art.Flat(url);
                firstImage ??= flat?.Url ?? url;
                if (!link.Descendants<LiteralInline>().Any(t => t.Content.Length > 0)) missingAlt++;
                var a = link.GetAttributes();
                if (flat is { } piece)
                {
                    // The page's script puts the living piece in place of its picture.
                    a.AddClass("art");
                    a.AddProperty("data-art", url);
                    link.Url = piece.Url;
                }
                if (Sized.Match(url) is { Success: true } size)
                {
                    a.AddProperty("width", size.Groups[1].Value);
                    a.AddProperty("height", size.Groups[2].Value);
                }
                // The first picture may be the largest thing on screen, so it should not wait.
                a.AddProperty(images++ == 0 ? "fetchpriority" : "loading", images == 1 ? "high" : "lazy");
                a.AddProperty("decoding", "async");
            }
            else if (Uri.TryCreate(url, UriKind.Absolute, out var to) && to.Scheme != "file" && to.Authority != site.Authority) link.GetAttributes().AddProperty("rel", "noopener");
            else if (url.StartsWith('/') || Uri.IsWellFormedUriString(url, UriKind.Absolute)) internalLinks++;
        }
        var problems = new List<string>();
        foreach (var block in doc.Descendants<FencedCodeBlock>().Where(b => b.Info is "graph" or "chart").ToList())
        {
            var (html, problem) = Graph.Draw(block.Arguments?.Trim().ToLowerInvariant() is { Length: > 0 } kind ? kind : "line", block.Lines.ToString());
            if (problem is not null) problems.Add(problem);
            var parent = block.Parent!;
            parent[parent.IndexOf(block)] = new HtmlBlock(null) { Lines = new StringLineGroup(html) };
        }
        foreach (var code in doc.Descendants<CodeBlock>()) code.GetAttributes().AddPropertyIfNotExist("tabindex", "0");
        foreach (var h in doc.Descendants<HeadingBlock>())
        {
            // The page title is the only h1.
            h.Level = Math.Max(2, h.Level);
            var text = PlainText(h.Inline);
            var root = Posts.Slugify(text) is { Length: > 0 } s ? s : "section";
            var n = used[root] = used.GetValueOrDefault(root) + 1;
            var id = n > 1 ? $"{root}-{n}" : root;
            h.GetAttributes().Id = id;
            if (h.Level <= 3) toc.Add(new(id, h.Level, text));
            // The heading links to itself, unless it already holds a link.
            if (h.Inline is not { } inline || inline.Descendants<LinkInline>().Any()) continue;
            var anchor = new LinkInline($"#{id}", "");
            anchor.GetAttributes().AddClass("anchor");
            foreach (var child in inline.ToList())
            {
                child.Remove();
                anchor.AppendChild(child);
            }
            inline.AppendChild(anchor);
        }
        var plain = string.Join('\n', doc.Descendants<LeafBlock>().Where(b => b is not CodeBlock and not HtmlBlock).Select(b => PlainText(b.Inline)));
        return new(doc.ToHtml(Pipeline), plain, toc, Word.Count(plain), firstImage, images, missingAlt, internalLinks, problems);
    }

    static string PlainText(ContainerInline? inline) => inline is null ? "" : string.Concat(inline.Descendants().Select(x => x switch
    {
        LiteralInline t when t.Parent is not LinkInline { IsImage: true } => t.Content.ToString(),
        CodeInline c => c.Content,
        LineBreakInline => " ",
        HtmlEntityInline e => e.Transcoded.ToString(),
        _ => "",
    }));
}
