using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Site;

/// <summary>What search engines and share previews need to know about a page.</summary>
public sealed record Meta(string Title, string Description, string Path)
{
    /// <summary>Path of the share image.</summary>
    public string? Image { get; init; }
    public string Type { get; init; } = "website";
    public bool Index { get; init; } = true;
    /// <summary>schema.org objects.</summary>
    public object[] Data { get; init; } = [];
    public (string Property, string Value)[] Extra { get; init; } = [];
}

public sealed partial class Head(SiteOptions site, WebAssets assets)
{
    static string Esc(string s) => HtmlEncoder.Default.Encode(s);

    public const string ThemeScript = """try{var d=localStorage.getItem("sb-theme")!=="light",r=document.documentElement;r.dataset.theme=d?"dark":"light"}catch(e){}""";

    /// <summary>Inline scripts are allowed by the hash of their exact text, so an injected one never runs.</summary>
    public static readonly string Policy =
        $"default-src 'self'; script-src 'self' 'sha256-{Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(ThemeScript)))}'; style-src 'self' 'unsafe-inline'; "
        + "img-src 'self' data: blob: https:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'";

    /// <summary>Only for the worker that runs the models behind character art in the admin. The pages themselves stay as strict as ever.</summary>
    public const string ModelPolicy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' https://huggingface.co https://*.huggingface.co https://*.hf.co";

    public string Render(Meta m)
    {
        var url = site.Url + m.Path;
        var h = new StringBuilder();
        void Tag(string attribute, string name, string value) => h.Append($"<meta {attribute}=\"{name}\" content=\"{Esc(value)}\">\n");
        h.Append("<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n");
        h.Append($"<title>{Esc(m.Title)}</title>\n<link rel=\"canonical\" href=\"{Esc(url)}\">\n");
        Tag("name", "description", m.Description);
        Tag("name", "robots", m.Index ? "index, follow, max-image-preview:large" : "noindex, follow");
        Tag("property", "og:type", m.Type);
        Tag("property", "og:site_name", SiteOptions.Author);
        Tag("property", "og:title", m.Title);
        Tag("property", "og:description", m.Description);
        Tag("property", "og:url", url);
        Tag("property", "og:locale", "en_ZA");
        if (m.Image is { } image)
        {
            Tag("property", "og:image", site.Url + image);
            Tag("property", "og:image:width", "1200");
            Tag("property", "og:image:height", "630");
            Tag("name", "twitter:card", "summary_large_image");
        }
        foreach (var (property, value) in m.Extra) Tag("property", property, value);
        // The default JSON encoder escapes "<", so a "</script>" in the data cannot close the block.
        if (m.Data.Length > 0)
            h.Append("<script type=\"application/ld+json\">").Append(JsonSerializer.Serialize(new Dictionary<string, object> { ["@context"] = "https://schema.org", ["@graph"] = m.Data })).Append("</script>\n");
        return h.ToString();
    }

    // ---- schema.org

    public object Me => new Dictionary<string, object> { ["@id"] = $"{site.Url}/#person" };
    public object Writer => new Dictionary<string, object> { ["@type"] = "Person", ["@id"] = $"{site.Url}/#person", ["name"] = SiteOptions.Author, ["url"] = $"{site.Url}/" };
    public object Crumbs(params (string Name, string Path)[] items) => new Dictionary<string, object>
    {
        ["@type"] = "BreadcrumbList",
        ["itemListElement"] = items.Select((x, i) => new Dictionary<string, object> { ["@type"] = "ListItem", ["position"] = i + 1, ["name"] = x.Name, ["item"] = site.Url + x.Path }),
    };

    // ---- tools

    [GeneratedRegex(@"<title>[\s\S]*?</title>\s*|<meta (charset|name=""viewport""|name=""description"")[^>]*>\s*", RegexOptions.IgnoreCase)]
    private static partial Regex Replaced { get; }

    public Meta About(Tool tool) => new(tool.Title, tool.Description, tool.Path)
    {
        Image = $"/og/{tool.Slug}.png",
        Index = !tool.Hidden,
        Data =
        [
            new Dictionary<string, object>
            {
                ["@type"] = "WebApplication", ["@id"] = $"{site.Url}{tool.Path}#app", ["name"] = tool.Name, ["url"] = site.Url + tool.Path, ["description"] = tool.Description,
                ["applicationCategory"] = tool.Category, ["operatingSystem"] = "Any", ["browserRequirements"] = tool.Rendered ? "Any browser" : "Requires JavaScript", ["isAccessibleForFree"] = true,
                ["offers"] = new Dictionary<string, object> { ["@type"] = "Offer", ["price"] = "0", ["priceCurrency"] = "ZAR" }, ["author"] = Writer,
            },
            Crumbs(("Home", "/"), (tool.Name, tool.Path)),
        ],
    };

    /// <summary>A tool's own page, with titles, share previews and statistics added.</summary>
    public string Inject(Tool tool, string html)
    {
        var meta = About(tool);
        var icon = html.Contains("rel=\"icon\"") ? "" : "<link rel=\"icon\" href=\"/icon.png\" type=\"image/png\">";
        html = Replaced.Replace(html, "").Replace("<html lang=\"en\"", "<html lang=\"en-ZA\"");
        var at = html.IndexOf("<head>", StringComparison.OrdinalIgnoreCase) + 6;
        return html.Insert(at, $"\n{Render(meta)}{icon}\n").Replace("</body>", $"{assets.Tags("src/pulse.ts")}\n</body>");
    }
}

/// <summary>Turns a source file name into the tags for what Vite built from it.</summary>
public sealed class WebAssets(IWebHostEnvironment env)
{
    sealed record Chunk(string File, string[]? Css, string[]? Imports, string[]? Assets);
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    readonly string _file = Path.Combine(env.WebRootPath ?? "", ".vite/manifest.json");
    (DateTime At, Dictionary<string, Chunk> Chunks) _read;

    Dictionary<string, Chunk> Manifest()
    {
        // Read again after a rebuild, so `npm run dev` needs no server restart.
        var at = File.GetLastWriteTimeUtc(_file);
        if (_read.Chunks is null || at != _read.At)
            _read = (at, File.Exists(_file) ? JsonSerializer.Deserialize<Dictionary<string, Chunk>>(File.ReadAllText(_file), Json)! : []);
        return _read.Chunks;
    }

    public string Tags(string entry)
    {
        var chunks = Manifest();
        if (!chunks.TryGetValue(entry, out var chunk)) return "<!-- The front end is not built: run npm run build in src/Site.Web -->";
        var css = new List<string>();
        void Collect(Chunk c)
        {
            foreach (var i in c.Imports ?? []) Collect(chunks[i]);
            css.AddRange(c.Css ?? []);
        }
        Collect(chunk);
        return string.Concat(css.Distinct().Select(f => $"<link rel=\"stylesheet\" href=\"/{f}\">")) + $"<script type=\"module\" src=\"/{chunk.File}\"></script>";
    }

    /// <summary>The font is on screen from the first paint, so the browser should not discover it late.</summary>
    public string FontPreload => Manifest().Values.SelectMany(c => c.Assets ?? []).FirstOrDefault(a => a.Contains("/hanken-") && !a.Contains("italic")) is { } font
        ? $"<link rel=\"preload\" href=\"/{font}\" as=\"font\" type=\"font/woff2\" crossorigin>" : "";
}
