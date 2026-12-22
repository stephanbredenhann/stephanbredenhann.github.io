namespace Site;

/// <summary>Everything the dashboard shows, computed from the raw tables on request.</summary>
public sealed class Reports(Sql sql, Posts posts)
{
    const string Tz = "'Africa/Johannesburg'";

    static readonly Dictionary<string, string> Filters = new()
    {
        ["channel"] = "s.channel = {0}", ["referrer"] = "s.referrer = {0}", ["country"] = "s.country = {0}", ["lang"] = "s.lang = {0}", ["device"] = "s.device = {0}",
        ["browser"] = "s.browser = {0}", ["os"] = "s.os = {0}", ["theme"] = "s.theme = {0}", ["campaign"] = "s.campaign = {0}",
        ["path"] = "exists (select 1 from views f where f.session_id = s.id and f.path = {0})",
        ["event"] = "exists (select 1 from events f where f.session_id = s.id and f.name = {0})",
    };

    /// <summary>The visits a report is about. Only known filter names reach the SQL; values are always bound.</summary>
    sealed record Scope(string Where, string Page, object?[] Args)
    {
        public string Sessions => $"from sessions s where {Where}";
        public string Views => $"from views v join sessions s on s.id = v.session_id where {Where}{Page}";
        public string Events => $"from events e join sessions s on s.id = e.session_id where {Where}";
    }

    static Scope Pick(DateTimeOffset from, DateTimeOffset to, IReadOnlyDictionary<string, string> filters)
    {
        var args = new List<object?> { from, to };
        var where = "s.started >= $1 and s.started < $2";
        var page = "";
        foreach (var (name, value) in filters)
        {
            if (!Filters.TryGetValue(name, out var condition)) continue;
            args.Add(value);
            where += " and " + string.Format(condition, $"${args.Count}");
            // A page filter narrows page-level numbers to that page, not to every page those visitors saw.
            if (name == "path") page = $" and v.path = ${args.Count}";
        }
        return new(where, page, [.. args]);
    }

    static string Bucket(DateTimeOffset from, DateTimeOffset to) => (to - from).TotalDays switch { <= 2 => "hour", <= 120 => "day", _ => "week" };

    Task<Row> Totals(Scope s) => sql.One(
        $"""
        with s as (select s.id, s.visitor {s.Sessions}),
             v as (select v.engaged {s.Views})
        select (select count(*) from s) as visits, (select count(distinct visitor) from s) as visitors,
          (select count(*) from v) as views, (select coalesce(sum(engaged), 0)::float8 from v) as engaged,
          -- Left almost at once: one page, under ten seconds of attention, nothing clicked.
          (select count(*) from s where (select count(*) = 1 and sum(engaged) < 10000 from views x where x.session_id = s.id)
             and not exists (select 1 from events e where e.session_id = s.id)) as bounced,
          (select count(distinct e.session_id) from events e join s on s.id = e.session_id where e.name = 'CV opened') as cv,
          (select count(distinct e.session_id) from events e join s on s.id = e.session_id where e.name in ('Email clicked', 'Phone clicked')) as contact
        """, s.Args);

    Task<List<Row>> Series(Scope s, string bucket) => sql.Rows(
        $"""
        select g as t, coalesce(a.n, 0) as visitors, coalesce(b.n, 0) as views
        from generate_series(date_trunc('{bucket}', $1::timestamptz, {Tz}), $2::timestamptz - interval '1 ms', interval '1 {bucket}') g
        left join (select date_trunc('{bucket}', s.started, {Tz}) as t, count(distinct s.visitor) as n {s.Sessions} group by 1) a on a.t = g
        left join (select date_trunc('{bucket}', v.ts, {Tz}) as t, count(*) as n {s.Views} group by 1) b on b.t = g
        order by 1
        """, s.Args);

    public async Task<object> Report(DateTimeOffset from, DateTimeOffset to, IReadOnlyDictionary<string, string> filters, DateTimeOffset now)
    {
        var bucket = Bucket(from, to);
        var span = to - from;
        var s = Pick(from, to, filters);
        // Today is not over yet, so compare with the same amount of the period before, not all of it.
        var before = Pick(from - span, (to < now ? to : now) - span, filters);
        Task<List<Row>> By(string column, int limit = 50) => sql.Rows(
            $"select {column} as name, count(distinct s.visitor) as n {s.Sessions} and {column} is not null group by 1 order by n desc, 1 limit {limit}", s.Args);

        var totals = Totals(s);
        var beforeTotals = Totals(before);
        var series = Series(s, bucket);
        var previous = Series(Pick(from - span, from, filters), bucket);
        var pages = sql.Rows(
            $"""
            select v.path as name, count(*) as views, count(distinct v.visitor) as n, avg(v.engaged)::float8 as engaged, avg(v.scroll)::float8 as scroll,
              count(*) filter (where first) as entries, count(*) filter (where final) as exits
            from (select v.path, v.engaged, v.scroll, s.visitor, row_number() over (partition by v.session_id order by v.ts, v.id) = 1 as first,
                    row_number() over (partition by v.session_id order by v.ts desc, v.id desc) = 1 as final
                  from views v join sessions s on s.id = v.session_id where {s.Where}) v
            where true{s.Page} group by 1 order by n desc, views desc limit 100
            """, s.Args);
        var hours = sql.Rows($"select extract(isodow from v.ts at time zone {Tz})::int - 1 as day, extract(hour from v.ts at time zone {Tz})::int as hour, count(*) as n {s.Views} group by 1, 2", s.Args);
        var scroll = sql.Rows($"select least(9, v.scroll / 10) as k, count(*) as n {s.Views} group by 1", s.Args);
        var reading = sql.Rows(
            $"""
            select path, section, count(*) as views, avg(ms)::float8 as ms, count(*)::float8 / max(total) as share from (
              select v.path, r.section, r.ms, (select count(*) from views x join sessions s on s.id = x.session_id where {s.Where} and x.path = v.path) as total
              from reading r join views v on v.id = r.view_id join sessions s on s.id = v.session_id where {s.Where}{s.Page} and r.ms >= 1000) q
            group by 1, 2
            """, s.Args);
        var vitals = Task.WhenAll(new[] { ("lcp", 2500.0, 4000.0), ("inp", 200, 500), ("cls", 0.1, 0.25), ("fcp", 1800, 3000), ("ttfb", 800, 1800) }.Select(async m =>
        {
            var (name, good, poor) = m;
            var row = await sql.One(FormattableString.Invariant(
                $"""
                select '{name}' as name, count(v.{name}) as n, percentile_cont(0.75) within group (order by v.{name}) as p75,
                  array[count(*) filter (where v.{name} <= {good}), count(*) filter (where v.{name} > {good} and v.{name} <= {poor}), count(*) filter (where v.{name} > {poor})] as split
                {s.Views}
                """), s.Args);
            return row;
        }));
        var events = sql.Rows($"select e.name, count(*) as total, count(distinct s.visitor) as n {s.Events} and e.name <> 'Script error' group by 1 order by n desc", s.Args);
        var details = sql.Rows(
            $"""
            select e.name as event, e.detail as name, v.path, count(*) as n from events e join views v on v.id = e.view_id join sessions s on s.id = e.session_id
            where {s.Where} and e.detail is not null and e.name <> 'Script error' group by 1, 2, 3 order by n desc limit 15
            """, s.Args);
        var errors = sql.Rows(
            $"""
            select e.detail as name, v.path, count(*) as n, max(e.ts) as last, string_agg(distinct s.browser, ', ') as browsers
            from events e join views v on v.id = e.view_id join sessions s on s.id = e.session_id
            where {s.Where} and e.name = 'Script error' group by 1, 2 order by last desc limit 50
            """, s.Args);
        var flows = sql.Rows(
            $"""
            select a as "from", b as "to", count(*) as n from (
              select v.path as a, lead(v.path) over (partition by v.session_id order by v.ts, v.id) as b from views v join sessions s on s.id = v.session_id where {s.Where}) q
            where b is not null and a <> b group by 1, 2 order by n desc limit 25
            """, s.Args);
        var dimensions = Task.WhenAll(By("s.channel"), By("s.referrer"), By("s.campaign"), By("s.country", 250), By("s.lang"), By("s.device"), By("s.browser"), By("s.os"), By("s.theme"),
            By("case when s.screen < 600 then 'Under 600 px' when s.screen < 1024 then '600 to 1023 px' when s.screen < 1440 then '1024 to 1439 px' when s.screen < 1920 then '1440 to 1919 px' when s.screen >= 1920 then '1920 px and up' end"));
        var visits = Visits(s);
        var stats = PostStats(from, to, now);
        var server = Server(from, to, bucket);

        var d = await dimensions;
        return new
        {
            from, to, bucket, now = await totals, before = await beforeTotals, series = await series, previous = await previous, pages = await pages, hours = await hours, scroll = await scroll,
            reading = await reading, vitals = await vitals, events = await events, details = await details, errors = await errors, flows = await flows, visits = await visits,
            channels = d[0], referrers = d[1], campaigns = d[2], countries = d[3], languages = d[4], devices = d[5], browsers = d[6], systems = d[7], themes = d[8], screens = d[9],
            posts = await stats, server = await server,
        };
    }

    /// <summary>The latest visits, each with its trail of pages and actions in order.</summary>
    async Task<List<Row>> Visits(Scope s)
    {
        var visits = await sql.Rows($"select s.id, s.started, s.channel, s.referrer, s.campaign, s.country, s.device {s.Sessions} order by s.started desc limit 60", s.Args);
        var trail = (await sql.Rows(
            """
            select * from (
              select session_id, ts, path, engaged, scroll, null as name, null as detail from views where session_id = any($1)
              union all select session_id, ts, null, null, null, name, detail from events where session_id = any($1)) q order by ts, path nulls last
            """, visits.Select(v => v.Get<long>("id")).ToArray())).ToLookup(t => t.Get<long>("session_id"));
        foreach (var v in visits) v["trail"] = trail[v.Get<long>("id")].Take(60);
        return visits;
    }

    async Task<List<Row>> PostStats(DateTimeOffset from, DateTimeOffset to, DateTimeOffset now)
    {
        var live = await posts.Live(now);
        var rows = await sql.Rows(
            """
            select v.path, count(*) as views, count(distinct s.visitor) as n, avg(v.engaged)::float8 as engaged, mode() within group (order by s.channel) as source,
              count(*) filter (where exists (select 1 from events e where e.view_id = v.id and e.name = 'Finished reading')) as read
            from views v join sessions s on s.id = v.session_id where v.ts >= $1 and v.ts < $2 and v.path = any($3) group by 1
            """, from, to, live.Select(p => $"/blog/{p.Slug}").ToArray());
        return [.. live.Select(p =>
        {
            var row = rows.Find(r => r.Get<string>("path") == $"/blog/{p.Slug}") ?? new Row { ["views"] = 0L, ["n"] = 0L, ["engaged"] = 0.0, ["source"] = null, ["read"] = 0L };
            row["id"] = p.Id;
            row["title"] = p.Title;
            row["minutes"] = posts.Rendered(p).Minutes;
            return row;
        }).OrderByDescending(r => r.Get<long>("views"))];
    }

    /// <summary>From the server's own log, so it includes everything that never runs a script. Filters do not apply here.</summary>
    async Task<object> Server(DateTimeOffset from, DateTimeOffset to, string bucket)
    {
        const string inRange = "from hits where ts >= $1 and ts < $2";
        const string real = $"{inRange} and kind is distinct from 'probe'";
        var speed = sql.One($"select count(*) as requests, percentile_cont(0.5) within group (order by ms) as p50, percentile_cont(0.95) within group (order by ms) as p95 {real}", from, to);
        var counts = sql.One(
            $"""
            select count(*) filter (where kind = 'probe') as probes, count(*) filter (where path = '/blog/feed.xml') as feed,
              count(*) filter (where path like '%.pdf' and status in (200, 304) and bot is null) as people, count(*) filter (where path like '%.pdf' and status in (200, 304) and bot is not null) as bots {inRange}
            """, from, to);
        var crawls = sql.Rows(
            $"""
            select g as t, coalesce(c.n, 0) as n from generate_series(date_trunc('{bucket}', $1::timestamptz, {Tz}), $2::timestamptz - interval '1 ms', interval '1 {bucket}') g
            left join (select date_trunc('{bucket}', ts, {Tz}) as t, count(*) as n {real} and bot is not null group by 1) c on c.t = g order by 1
            """, from, to);
        var statuses = sql.Rows($"select status / 100 as name, count(*) as n {real} group by 1 order by 1", from, to);
        var bots = sql.Rows($"select bot as name, kind, count(*) as n, count(distinct path) as pages, max(ts) as last {real} and bot is not null group by 1, 2 order by n desc limit 50", from, to);
        var crawled = sql.Rows($"select path as name, count(*) as n, max(ts) as last {inRange} and kind in ('search', 'ai') group by 1 order by n desc limit 30", from, to);
        var missing = sql.Rows(
            $"""
            select path as name, count(*) as n, max(ts) as last, max(referrer) as referrer {real} and status = 404 and path not in (select path from redirects)
            group by 1 order by n desc limit 50
            """, from, to);
        return new { speed = await speed, counts = await counts, crawls = await crawls, statuses = await statuses, bots = await bots, crawled = await crawled, missing = await missing };
    }

    public async Task<object> ClickMap(string path, DateTimeOffset from, DateTimeOffset to, string device)
    {
        const string where = "from clicks c join views v on v.id = c.view_id join sessions s on s.id = v.session_id where v.path = $1 and v.ts >= $2 and v.ts < $3 and s.device = $4";
        object?[] args = [path, from, to, device];
        return new
        {
            points = await sql.Rows($"select c.section, c.x, c.y {where} order by c.id desc limit 5000", args),
            labels = await sql.Rows($"select c.label as name, c.section, count(*) as n {where} and c.label is not null group by 1, 2 order by n desc limit 40", args),
            idle = (await sql.One($"select count(*) as n {where} and c.label is null", args))["n"],
            pages = await sql.Rows("select v.path as name, count(*) as n from clicks c join views v on v.id = c.view_id where v.ts >= $1 and v.ts < $2 group by 1 order by n desc limit 60", from, to),
        };
    }

    public Task<List<Row>> Export(DateTimeOffset from, DateTimeOffset to) => sql.Rows(
        """
        select v.ts, v.session_id as visit, v.path, v.engaged as engaged_ms, v.scroll as scroll_percent, s.channel, s.referrer, s.source, s.medium, s.campaign, s.country, s.lang,
          s.device, s.browser, s.os, s.screen, v.lcp, v.inp, v.cls, v.fcp, v.ttfb
        from views v join sessions s on s.id = v.session_id where v.ts >= $1 and v.ts < $2 order by v.ts
        """, from, to);
}
