// Who is asking? Bots by name, people by browser, system and device.
const BOTS = [
    ['Googlebot', 'search', /googlebot|google-inspectiontool|googleother|storebot-google/i],
    ['Bingbot', 'search', /bingbot|bingpreview/i],
    ['DuckDuckBot', 'search', /duckduckbot/i],
    ['Applebot', 'search', /applebot/i],
    ['YandexBot', 'search', /yandex/i],
    ['Baiduspider', 'search', /baiduspider/i],
    ['GPTBot', 'ai', /gptbot/i],
    ['ChatGPT', 'ai', /chatgpt-user|oai-searchbot/i],
    ['ClaudeBot', 'ai', /claudebot|claude-user|claude-searchbot|anthropic-ai/i],
    ['PerplexityBot', 'ai', /perplexity/i],
    ['Google AI', 'ai', /google-extended/i],
    ['Meta AI', 'ai', /meta-external/i],
    ['Bytespider', 'ai', /bytespider/i],
    ['Amazonbot', 'ai', /amazonbot/i],
    ['Common Crawl', 'ai', /ccbot/i],
    ['LinkedIn preview', 'social', /linkedinbot/i],
    ['WhatsApp preview', 'social', /whatsapp/i],
    ['Facebook preview', 'social', /facebookexternalhit|facebot/i],
    ['X preview', 'social', /twitterbot/i],
    ['Slack preview', 'social', /slackbot|slack-imgproxy/i],
    ['Discord preview', 'social', /discordbot/i],
    ['Telegram preview', 'social', /telegrambot/i],
    ['Ahrefs', 'seo', /ahrefs/i],
    ['Semrush', 'seo', /semrush/i],
    ['Moz', 'seo', /rogerbot|dotbot/i],
    ['Majestic', 'seo', /mj12bot/i],
    ['Feed reader', 'feed', /feedly|inoreader|newsblur|feedbin|miniflux|freshrss|netnewswire|rss|atom|feed/i],
    ['Uptime monitor', 'monitor', /uptime|pingdom|statuscake|betterstack|healthcheck/i],
    ['Headless browser', 'script', /headlesschrome|phantomjs|puppeteer|playwright|lighthouse/i],
    ['Script', 'script', /curl|wget|python|go-http|java\/|okhttp|node|axios|libwww|ruby|perl|scrapy|httpx|aiohttp/i],
    ['Other bot', 'other', /bot\b|crawl|spider|slurp|scan|archiver|fetch|preview|monitor/i],
];

export function bot(ua) {
    if (!ua) return { name: 'No user agent', kind: 'script' };
    for (const [name, kind, re] of BOTS) if (re.test(ua)) return { name, kind };
    return null;
}

const first = (ua, list) => list.find(([, re]) => re.test(ua))?.[0] ?? 'Other';

export const person = (ua, width) => ({
    browser: first(ua, [
        ['Edge', /edg(e|a|ios)?\//i], ['Opera', /opr\/|opera/i], ['Samsung Internet', /samsungbrowser/i],
        ['Firefox', /firefox|fxios/i], ['Chrome', /chrome|crios/i], ['Safari', /safari/i],
    ]),
    os: first(ua, [
        ['iOS', /iphone|ipad|ipod/i], ['Android', /android/i], ['Windows', /windows/i], ['macOS', /mac os x|macintosh/i],
        ['ChromeOS', /cros/i], ['Linux', /linux/i],
    ]),
    device: /ipad|tablet/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua)) ? 'Tablet'
        : /mobi|iphone|android/i.test(ua) || (width && width < 600) ? 'Phone' : 'Computer',
});

const CHANNELS = [
    ['AI assistant', /(^|\.)(chatgpt\.com|chat\.openai\.com|claude\.ai|perplexity\.ai|gemini\.google\.com|copilot\.microsoft\.com|you\.com|deepseek\.com)$/],
    ['Email', /(^|\.)(mail\.google\.com|outlook\.(live|office|office365)\.com|mail\.yahoo\.com|proton\.me)$/],
    ['Search', /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|ecosia\.org|yahoo\.com|yandex\.[a-z]+|baidu\.com|brave\.com|startpage\.com|kagi\.com|qwant\.com)$/],
    ['Social', /(^|\.)(linkedin\.com|lnkd\.in|facebook\.com|instagram\.com|t\.co|x\.com|twitter\.com|reddit\.com|youtube\.com|whatsapp\.com|wa\.me|news\.ycombinator\.com|bsky\.app|threads\.net|tiktok\.com|discord\.com|t\.me|mastodon\.[a-z]+)$/],
];

export function channel(host, medium) {
    if (medium) {
        if (/email|newsletter/i.test(medium)) return 'Email';
        if (/social/i.test(medium)) return 'Social';
        return 'Campaign';
    }
    if (!host) return 'Direct';
    return CHANNELS.find(([, re]) => re.test(host))?.[0] ?? 'Other sites';
}

/** Paths only attackers ask for. Counted, but kept out of the broken-links list. */
export const isProbe = (path) =>
    /\.(php|aspx?|jsp|cgi|env|sql|bak|ini|ya?ml|zip|tar|gz|old)\b|wp-|\/\.|phpmyadmin|xmlrpc|cgi-bin|vendor\/|actuator|\/config|boaform|autodiscover|owa\/|solr|telescope/i.test(path);
