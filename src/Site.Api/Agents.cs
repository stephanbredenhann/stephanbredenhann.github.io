using System.Text.RegularExpressions;

namespace Site;

/// <summary>Who is asking? Bots by name, people by browser, system and device.</summary>
public static partial class Agents
{
    public sealed record Bot(string Name, string Kind);
    public sealed record Person(string Browser, string Os, string Device);

    static Regex Re(string pattern) => new(pattern, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled);

    static readonly (Bot Bot, Regex Match)[] Bots =
    [
        (new("Googlebot", "search"), Re("googlebot|google-inspectiontool|googleother|storebot-google")),
        (new("Bingbot", "search"), Re("bingbot|bingpreview")),
        (new("DuckDuckBot", "search"), Re("duckduckbot")),
        (new("Applebot", "search"), Re("applebot")),
        (new("YandexBot", "search"), Re("yandex")),
        (new("Baiduspider", "search"), Re("baiduspider")),
        (new("GPTBot", "ai"), Re("gptbot")),
        (new("ChatGPT", "ai"), Re("chatgpt-user|oai-searchbot")),
        (new("ClaudeBot", "ai"), Re("claudebot|claude-user|claude-searchbot|anthropic-ai")),
        (new("PerplexityBot", "ai"), Re("perplexity")),
        (new("Google AI", "ai"), Re("google-extended")),
        (new("Meta AI", "ai"), Re("meta-external")),
        (new("Bytespider", "ai"), Re("bytespider")),
        (new("Amazonbot", "ai"), Re("amazonbot")),
        (new("Common Crawl", "ai"), Re("ccbot")),
        (new("LinkedIn preview", "social"), Re("linkedinbot")),
        (new("WhatsApp preview", "social"), Re("whatsapp")),
        (new("Facebook preview", "social"), Re("facebookexternalhit|facebot")),
        (new("X preview", "social"), Re("twitterbot")),
        (new("Slack preview", "social"), Re("slackbot|slack-imgproxy")),
        (new("Discord preview", "social"), Re("discordbot")),
        (new("Telegram preview", "social"), Re("telegrambot")),
        (new("Ahrefs", "seo"), Re("ahrefs")),
        (new("Semrush", "seo"), Re("semrush")),
        (new("Moz", "seo"), Re("rogerbot|dotbot")),
        (new("Majestic", "seo"), Re("mj12bot")),
        (new("Feed reader", "feed"), Re("feedly|inoreader|newsblur|feedbin|miniflux|freshrss|netnewswire|rss|atom|feed")),
        (new("Uptime monitor", "monitor"), Re("uptime|pingdom|statuscake|betterstack|healthcheck")),
        (new("Headless browser", "script"), Re("headlesschrome|phantomjs|puppeteer|playwright|lighthouse")),
        (new("Script", "script"), Re("curl|wget|python|go-http|java/|okhttp|node|axios|libwww|ruby|perl|scrapy|httpx|aiohttp")),
        (new("Other bot", "other"), Re(@"bot\b|crawl|spider|slurp|scan|archiver|fetch|preview|monitor")),
    ];

    public static Bot? FindBot(string ua) => ua.Length == 0
        ? new("No user agent", "script")
        : Bots.FirstOrDefault(b => b.Match.IsMatch(ua)).Bot;

    static readonly (string Name, Regex Match)[] Browsers =
    [
        ("Edge", Re("edg(e|a|ios)?/")), ("Opera", Re("opr/|opera")), ("Samsung Internet", Re("samsungbrowser")),
        ("Firefox", Re("firefox|fxios")), ("Chrome", Re("chrome|crios")), ("Safari", Re("safari")),
    ];
    static readonly (string Name, Regex Match)[] Systems =
    [
        ("iOS", Re("iphone|ipad|ipod")), ("Android", Re("android")), ("Windows", Re("windows")), ("macOS", Re("mac os x|macintosh")),
        ("ChromeOS", Re("cros")), ("Linux", Re("linux")),
    ];

    public static Person Describe(string ua, int width)
    {
        static string First((string Name, Regex Match)[] list, string ua) => list.FirstOrDefault(x => x.Match.IsMatch(ua)).Name ?? "Other";
        bool Has(string s) => ua.Contains(s, StringComparison.OrdinalIgnoreCase);
        var device = Has("ipad") || Has("tablet") || (Has("android") && !Has("mobile")) ? "Tablet"
            : Has("mobi") || Has("iphone") || Has("android") || width is > 0 and < 600 ? "Phone" : "Computer";
        return new(First(Browsers, ua), First(Systems, ua), device);
    }

    static readonly (string Name, Regex Match)[] Channels =
    [
        ("AI assistant", Re(@"(^|\.)(chatgpt\.com|chat\.openai\.com|claude\.ai|perplexity\.ai|gemini\.google\.com|copilot\.microsoft\.com|you\.com|deepseek\.com)$")),
        ("Email", Re(@"(^|\.)(mail\.google\.com|outlook\.(live|office|office365)\.com|mail\.yahoo\.com|proton\.me)$")),
        ("Search", Re(@"(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|ecosia\.org|yahoo\.com|yandex\.[a-z]+|baidu\.com|brave\.com|startpage\.com|kagi\.com|qwant\.com)$")),
        ("Social", Re(@"(^|\.)(linkedin\.com|lnkd\.in|facebook\.com|instagram\.com|t\.co|x\.com|twitter\.com|reddit\.com|youtube\.com|whatsapp\.com|wa\.me|news\.ycombinator\.com|bsky\.app|threads\.net|tiktok\.com|discord\.com|t\.me|mastodon\.[a-z]+)$")),
    ];

    public static string Channel(string? host, string? medium)
    {
        if (medium is not null)
            return medium.Contains("mail", StringComparison.OrdinalIgnoreCase) || medium.Contains("newsletter", StringComparison.OrdinalIgnoreCase) ? "Email"
                : medium.Contains("social", StringComparison.OrdinalIgnoreCase) ? "Social" : "Campaign";
        return host is null ? "Direct" : Channels.FirstOrDefault(c => c.Match.IsMatch(host)).Name ?? "Other sites";
    }

    /// <summary>Paths only attackers ask for. Counted, but kept out of the broken-links list.</summary>
    [GeneratedRegex(@"\.(php|aspx?|jsp|cgi|env|sql|bak|ini|ya?ml|zip|tar|gz|old)\b|wp-|/\.|phpmyadmin|xmlrpc|cgi-bin|vendor/|actuator|/config|boaform|autodiscover|owa/|solr|telescope", RegexOptions.IgnoreCase)]
    public static partial Regex Probe { get; }
}
