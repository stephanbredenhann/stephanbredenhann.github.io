using System.Buffers.Binary;
using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using DnsClient;
using DnsClient.Protocol;
using Microsoft.Extensions.Caching.Memory;

namespace Site;

/// <summary>One record as it would stand in a zone file, and what it means.</summary>
public sealed record DnsEntry(string Type, string Name, int Ttl, string Value, string? Note = null);
public sealed record DnsReply(string Code, bool Secure, IReadOnlyList<DnsEntry> Records)
{
    public static readonly DnsReply Silent = new("Timeout", false, []);
}
public sealed record DnsGroup(string Id, string Title, string About, List<DnsEntry> Entries);
public enum DnsOutcome { Found, NoSuchName, NoAnswer }
public sealed record DnsReport(string Name, string Shown, string? Zone, DnsOutcome Outcome, List<DnsGroup> Groups, List<DnsEntry> Signatures, string[] Absent, List<string> Warnings, int Asked, int Unanswered, long Ms, DateTimeOffset At)
{
    public int Count => Groups.Sum(g => g.Entries.Count) + Signatures.Count;
    /// <summary>Everything as lines of a zone file.</summary>
    public string Text => string.Join('\n', Groups.SelectMany(g => g.Entries).Concat(Signatures).Select(e => $"{e.Name}. {e.Ttl} IN {Dns.ZoneType(e.Type)} {e.Value}").Distinct());
}

public interface IResolver { Task<DnsReply> Ask(string name, int type, CancellationToken stop); }

/// <summary>
/// Asks public resolvers, never the network this server is in. A visitor chooses the name, so this must not become a way
/// to look around behind the firewall.
/// </summary>
public sealed class PublicResolver : IResolver, IDisposable
{
    readonly LookupClient _client = new(new LookupClientOptions(IPAddress.Parse("1.1.1.1"), IPAddress.Parse("8.8.8.8"))
    {
        UseCache = false, Timeout = TimeSpan.FromSeconds(2.5), Retries = 1, ThrowDnsErrors = false, ContinueOnDnsError = true, RequestDnsSecRecords = true, ExtendedDnsBufferSize = 1232,
    });
    // All visitors together.
    readonly SemaphoreSlim _line = new(120);

    public async Task<DnsReply> Ask(string name, int type, CancellationToken stop)
    {
        try
        {
            await _line.WaitAsync(stop);
            try
            {
                var r = await _client.QueryAsync(name, (QueryType)type, QueryClass.IN, stop);
                return new(r.Header.ResponseCode.ToString(), r.Header.IsAuthenticData, [.. r.Answers.Select(DnsWire.Read)]);
            }
            finally { _line.Release(); }
        }
        catch (Exception e) when (e is DnsResponseException or OperationCanceledException or SocketException or ArgumentException or InvalidOperationException) { return DnsReply.Silent; }
    }

    public void Dispose() => _line.Dispose();
}

/// <summary>Records as text, including the types the library hands over as raw bytes.</summary>
public static class DnsWire
{
    static readonly Dictionary<int, string> Names = new()
    {
        [1] = "A", [2] = "NS", [5] = "CNAME", [6] = "SOA", [12] = "PTR", [13] = "HINFO", [15] = "MX", [16] = "TXT", [17] = "RP", [18] = "AFSDB", [28] = "AAAA", [29] = "LOC", [33] = "SRV", [35] = "NAPTR", [37] = "CERT", [39] = "DNAME", [43] = "DS",
        [44] = "SSHFP", [46] = "RRSIG", [47] = "NSEC", [48] = "DNSKEY", [50] = "NSEC3", [51] = "NSEC3PARAM", [52] = "TLSA", [59] = "CDS", [60] = "CDNSKEY", [62] = "CSYNC", [63] = "ZONEMD", [64] = "SVCB", [65] = "HTTPS", [99] = "SPF", [256] = "URI", [257] = "CAA",
    };
    public static string TypeName(int type) => Names.GetValueOrDefault(type, $"TYPE{type}");

    public static DnsEntry Read(DnsResourceRecord r)
    {
        var type = TypeName((int)r.RecordType);
        var name = r.DomainName.Value.TrimEnd('.').ToLowerInvariant();
        string value;
        try
        {
            value = r switch
            {
                TxtRecord t => string.Join(' ', t.EscapedText.Select(s => $"\"{s}\"")),
                UnknownRecord u => Unknown((int)r.RecordType, [.. u.Data]),
                // "RRSIG 65 ..." says HTTPS elsewhere on the page, so it does here too.
                RRSigRecord s => Regex.Replace(Tail(r), @"^(TYPE)?(\d+)\b", m => TypeName(int.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture))),
                _ => Tail(r),
            };
        }
        catch (Exception e) when (e is IndexOutOfRangeException or ArgumentException or OverflowException) { value = "could not be read"; }
        return new(type, name, r.InitialTimeToLive, value);
    }

    /// <summary>The library prints "name ttl IN TYPE data"; only the data is wanted.</summary>
    static string Tail(DnsResourceRecord r) => r.ToString().Split(' ', 5) is { Length: 5 } parts ? parts[4].Trim() : r.ToString();

    public static string Unknown(int type, byte[] d) => type switch
    {
        64 or 65 => Service(d),
        43 or 59 => $"{BinaryPrimitives.ReadUInt16BigEndian(d)} {d[2]} {d[3]} {Convert.ToHexString(d[4..])}",
        60 => $"{BinaryPrimitives.ReadUInt16BigEndian(d)} {d[2]} {d[3]} {Convert.ToBase64String(d[4..])}",
        29 => Location(d),
        63 => $"{BinaryPrimitives.ReadUInt32BigEndian(d)} {d[4]} {d[5]} {Convert.ToHexString(d[6..])}",
        39 => Name(d, 0).Name + ".",
        99 => Strings(d),
        13 => Strings(d),
        // How RFC 3597 writes a type nobody taught the program.
        _ => $"\\# {d.Length} {Convert.ToHexString(d)}",
    };

    static string Strings(byte[] d)
    {
        var parts = new List<string>();
        for (var i = 0; i < d.Length; i += d[i] + 1) parts.Add($"\"{Encoding.Latin1.GetString(d, i + 1, d[i])}\"");
        return string.Join(' ', parts);
    }

    static (string Name, int End) Name(byte[] d, int at)
    {
        var labels = new List<string>();
        while (d[at] > 0) { labels.Add(Encoding.ASCII.GetString(d, at + 1, d[at])); at += d[at] + 1; }
        return (string.Join('.', labels), at + 1);
    }

    /// <summary>HTTPS and SVCB, RFC 9460: priority, target, then parameters.</summary>
    static string Service(byte[] d)
    {
        var (target, at) = Name(d, 2);
        var text = new StringBuilder($"{BinaryPrimitives.ReadUInt16BigEndian(d)} {target}.");
        while (at + 4 <= d.Length)
        {
            var key = BinaryPrimitives.ReadUInt16BigEndian(d.AsSpan(at));
            var v = d.AsSpan(at + 4, BinaryPrimitives.ReadUInt16BigEndian(d.AsSpan(at + 2))).ToArray();
            at += 4 + v.Length;
            text.Append(' ').Append(key switch
            {
                0 => "mandatory=" + string.Join(',', v.Chunk(2).Select(k => (k[0] << 8) | k[1])),
                1 => "alpn=" + string.Join(',', Strings(v).Replace("\"", "").Split(' ')),
                2 => "no-default-alpn",
                3 => $"port={BinaryPrimitives.ReadUInt16BigEndian(v)}",
                4 => "ipv4hint=" + string.Join(',', v.Chunk(4).Select(a => new IPAddress(a))),
                5 => "ech=" + Convert.ToBase64String(v),
                6 => "ipv6hint=" + string.Join(',', v.Chunk(16).Select(a => new IPAddress(a))),
                _ => $"key{key}={Convert.ToHexString(v)}",
            });
        }
        return text.ToString();
    }

    static string Location(byte[] d)
    {
        static string Angle(uint v, char plus, char minus)
        {
            var a = v - 2147483648.0;
            return FormattableString.Invariant($"{Math.Abs(a) / 3600000:0.#####} {(a < 0 ? minus : plus)}");
        }
        uint At(int i) => BinaryPrimitives.ReadUInt32BigEndian(d.AsSpan(i));
        return FormattableString.Invariant($"{Angle(At(4), 'N', 'S')} {Angle(At(8), 'E', 'W')} {At(12) / 100.0 - 100000:0.##}m");
    }
}

/// <summary>Looks up everything a domain will tell, and says what it means.</summary>
public sealed partial class Dns(IResolver resolver, IMemoryCache cache)
{
    // ---- what to ask

    static readonly int[] Direct = [1, 28, 5, 39, 65, 64, 15, 16, 99, 2, 6, 257, 43, 48, 59, 60, 51, 62, 63, 44, 33, 35, 256, 29, 13, 17, 18, 37, 12];
    static readonly string[] Dkim = ["google", "selector1", "selector2", "default", "dkim", "mail", "smtp", "k1", "k2", "k3", "s1", "s2", "resend", "mandrill", "mte1", "mte2", "fm1", "fm2", "fm3", "zoho", "protonmail", "protonmail2", "protonmail3", "sig1", "mxvault", "everlytickey1", "everlytickey2", "x"];
    static readonly string[] Services = ["_autodiscover._tcp", "_sip._tls", "_sip._tcp", "_sip._udp", "_sips._tcp", "_sipfederationtls._tcp", "_xmpp-client._tcp", "_xmpp-server._tcp", "_caldavs._tcp", "_carddavs._tcp", "_imaps._tcp", "_imap._tcp", "_pop3s._tcp", "_submission._tcp", "_submissions._tcp", "_matrix._tcp", "_matrix-fed._tcp", "_minecraft._tcp", "_ldap._tcp", "_kerberos._udp", "_stun._udp", "_turn._udp"];
    internal static readonly string[] Common = ["www", "mail", "webmail", "smtp", "imap", "pop", "ftp", "autodiscover", "autoconfig", "m", "app", "api", "blog", "shop", "store", "docs", "help", "support", "status", "cdn", "static", "portal", "login", "cpanel"];
    static readonly string[] Everything = ["A", "AAAA", "CNAME", "HTTPS", "MX", "SPF", "DMARC", "DKIM", "MTA-STS", "TLS-RPT", "BIMI", "NS", "SOA", "CAA", "DS", "DNSKEY", "TLSA", "SSHFP", "SRV", "TXT"];

    [GeneratedRegex(@"^(?=.{1,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.)*[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")] private static partial Regex Host { get; }

    /// <summary>A name out of whatever was pasted: an address with https and a path, an email address, or just the name. Null when there is none.</summary>
    public static string? Parse(string? typed)
    {
        var s = (typed ?? "").Trim().Trim('"', '\'', '<', '>');
        if (s.Length is 0 or > 2000) return null;
        if (IPAddress.TryParse(s.Trim('[', ']'), out var ip) && (s.Contains(':') || s.Count(c => c == '.') == 3)) return ip.ToString();
        if (s.IndexOf("://", StringComparison.Ordinal) is >= 0 and var scheme) s = s[(scheme + 3)..];
        s = s.Split('/', '?', '#', '\\')[0];
        s = s[(s.LastIndexOf('@') + 1)..];
        if (s.StartsWith('[')) return IPAddress.TryParse(s.Split(']')[0].Trim('['), out ip) ? ip.ToString() : null;
        s = s.Split(':')[0].Trim().TrimEnd('.').ToLowerInvariant();
        if (IPAddress.TryParse(s, out ip) && s.Count(c => c == '.') == 3) return ip.ToString();
        try { if (s.Any(c => c > 127)) s = new IdnMapping().GetAscii(s); }
        catch (ArgumentException) { return null; }
        return Host.IsMatch(s) ? s : null;
    }

    public static string Reverse(IPAddress ip) => ip.AddressFamily == AddressFamily.InterNetwork
        ? string.Join('.', ip.GetAddressBytes().Reverse()) + ".in-addr.arpa"
        : string.Join('.', Convert.ToHexStringLower(ip.GetAddressBytes()).Reverse()) + ".ip6.arpa";

    public async Task<DnsReport> Look(string name, DateTimeOffset now)
    {
        if (cache.TryGetValue(("dns", name), out DnsReport? known)) return known!;
        using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(9));
        var report = await Fetch(name, now, limit.Token);
        // Long enough for a shared link or a reload, short enough to watch a change come through.
        if (report.Outcome != DnsOutcome.NoAnswer) cache.Set(("dns", name), report, new MemoryCacheEntryOptions { AbsoluteExpirationRelativeToNow = TimeSpan.FromSeconds(45), Size = 1 });
        return report;
    }

    async Task<DnsReport> Fetch(string name, DateTimeOffset now, CancellationToken stop)
    {
        var began = Stopwatch.GetTimestamp();
        int asked = 0, silent = 0;
        async Task<DnsReply> Ask(string n, int type)
        {
            if (n.Length > 253) return new("NoError", false, []);
            Interlocked.Increment(ref asked);
            var r = await resolver.Ask(n, type, stop);
            if (r.Code == "Timeout") Interlocked.Increment(ref silent);
            return r;
        }
        async Task<List<DnsEntry>> Get(string n, int type) => [.. (await Ask(n, type)).Records.Where(e => e.Type == DnsWire.TypeName(type))];
        DnsReport Done(string? zone, DnsOutcome outcome, List<DnsGroup> groups, List<DnsEntry>? signatures = null, string[]? absent = null, List<string>? warnings = null) =>
            new(name, Pretty(name), zone, outcome, groups, signatures ?? [], absent ?? [], warnings ?? [], asked, silent, (long)Stopwatch.GetElapsedTime(began).TotalMilliseconds, now);

        if (IPAddress.TryParse(name, out var ip))
        {
            var ptr = await Ask(Reverse(ip), 12);
            var hosts = ptr.Records.Select(e => e with { Note = e.Type == "PTR" ? "The name this address gives itself" : null }).ToList();
            return Done(null, ptr.Code switch { "Timeout" or "ServerFailure" => DnsOutcome.NoAnswer, _ when hosts.Count == 0 => DnsOutcome.NoSuchName, _ => DnsOutcome.Found },
                hosts.Count > 0 ? [new("reverse", "Reverse lookup", "From an address back to a name.", hosts)] : []);
        }

        // ---- the first round: everything at the name itself, and which domain it belongs to
        var labels = name.Split('.');
        var parents = Enumerable.Range(0, Math.Min(labels.Length, 8)).Select(i => string.Join('.', labels[i..])).ToArray();
        var direct = Direct.ToDictionary(t => t, t => Ask(name, t));
        var starts = parents.Select(p => p == name ? direct[6] : Ask(p, 6)).ToArray();
        await Task.WhenAll(direct.Values.Concat(starts));
        var codes = direct.Values.Select(t => t.Result.Code).ToList();
        if (codes.All(c => c != "NoError"))
            return Done(null, codes.Contains("NotExistentDomain") ? DnsOutcome.NoSuchName : DnsOutcome.NoAnswer, []);
        var at = Array.FindIndex(starts, s => s.Result.Records.Any(e => e.Type == "SOA"));
        // A reply can carry the start of the zone an alias points to; that is not this name's own domain.
        while (at >= 0 && at < parents.Length && starts[at].Result.Records.All(e => e.Type != "SOA" || e.Name != parents[at])) at++;
        var zone = at >= 0 && at < parents.Length ? parents[at] : name;

        List<DnsEntry> Own(int type) => [.. direct[type].Result.Records.Where(e => e.Type == DnsWire.TypeName(type))];
        var chain = direct[1].Result.Records.Concat(direct[28].Result.Records).Where(e => e.Type == "CNAME").DistinctBy(e => (e.Name, e.Value)).ToList();
        var a = Own(1); var aaaa = Own(28);
        // An alias passes every question on, so what comes back describes its target. Only the addresses are interesting then.
        var alias = chain.Any(e => e.Name == name);
        List<DnsEntry> Here(int type) => [.. Own(type).Where(e => !alias || e.Name == name)];
        var mx = Here(15); var txt = Here(16);

        // ---- the second round: what lives under names of its own
        var nsTask = zone == name ? Task.FromResult(Own(2)) : Get(zone, 2);
        var soa = starts[Math.Clamp(at, 0, parents.Length - 1)].Result;
        var caaTask = Climb(parents.Where(p => p.Length >= zone.Length).ToArray());
        async Task<List<DnsEntry>> Climb(string[] names)
        {
            foreach (var n in names) if ((n == name ? Here(257) : await Get(n, 257)) is { Count: > 0 } found) return found;
            return [];
        }
        var zoned = new[] { 43, 48, 59, 60, 51, 62, 63 }.Select(t => zone == name ? Task.FromResult(Own(t)) : Get(zone, t)).ToArray();
        var dmarcTask = Policy();
        async Task<List<DnsEntry>> Policy()
        {
            var own = await Get($"_dmarc.{name}", 16);
            return own.Any(e => Bare(e.Value).StartsWith("v=DMARC1", StringComparison.OrdinalIgnoreCase)) || zone == name ? own : await Get($"_dmarc.{zone}", 16);
        }
        var dkimTask = Task.WhenAll(Dkim.Select(s => Get($"{s}._domainkey.{name}", 16)));
        var stsTask = Get($"_mta-sts.{name}", 16); var rptTask = Get($"_smtp._tls.{name}", 16); var bimiTask = Get($"default._bimi.{name}", 16); var skyTask = Get($"_atproto.{name}", 16);
        var srvTask = Task.WhenAll(Services.Select(s => Get($"{s}.{name}", 33)));
        var mailHosts = mx.Select(e => Last(e.Value)).Where(h => h.Length > 0).Distinct().Take(6).ToArray();
        var tlsaTask = Task.WhenAll(mailHosts.Take(3).Select(h => $"_25._tcp.{h}").Append($"_443._tcp.{name}").Select(n => Get(n, 52)));
        var mailTask = Addresses(mailHosts);
        var reverseTask = Task.WhenAll(a.Concat(aaaa).Select(e => e.Value).Distinct().Take(8).Select(async v => (v, (await Get(Reverse(IPAddress.Parse(v)), 12)).FirstOrDefault()?.Value.TrimEnd('.'))));
        var wildTask = Ask($"sb-{Guid.NewGuid():N}"[..20] + $".{name}", 1);
        async Task<Dictionary<string, string[]>> Addresses(string[] hosts) =>
            (await Task.WhenAll(hosts.Select(async h => (h, Found: (await Task.WhenAll(Get(h, 1), Get(h, 28))).SelectMany(x => x).Select(e => e.Value).ToArray())))).ToDictionary(x => x.h, x => x.Found);
        var ns = await nsTask;
        var nsHosts = await Addresses([.. ns.Select(e => Last(e.Value)).Distinct().Take(8)]);
        await Task.WhenAll([caaTask, dmarcTask, dkimTask, stsTask, rptTask, bimiTask, skyTask, srvTask, tlsaTask, mailTask, reverseTask, wildTask, .. zoned]);

        // ---- in words
        var reverse = reverseTask.Result.ToDictionary(x => x.v, x => x.Item2);
        string? Address(string v) => reverse.GetValueOrDefault(v) is { } back ? $"Calls itself {back}" : Range(v);
        var warnings = new List<string>();

        List<DnsEntry> web =
        [
            .. chain.Select(e => e with { Note = $"Another name for {e.Value.TrimEnd('.')}{(Provider(e.Value) is { } p ? $", at {p}" : "")}" }),
            .. a.Concat(aaaa).Select(e => e with { Note = Address(e.Value) }),
            .. Here(39).Select(e => e with { Note = "Everything under this name lives under another one" }),
            .. Own(65).Concat(Own(64)).Select(e => e with { Note = Protocols(e.Value) }),
        ];
        if (chain.Any(e => e.Name == zone)) warnings.Add("The domain itself is an alias (CNAME). The standard forbids that next to the domain's other records, and email can break on it.");

        var texts = txt.Concat(Here(99)).ToList();
        var spf = texts.Where(e => Bare(e.Value).StartsWith("v=spf1", StringComparison.OrdinalIgnoreCase)).ToList();
        var dkim = dkimTask.Result.SelectMany(x => x).Where(e => Bare(e.Value) is var v && (v.Contains("p=", StringComparison.Ordinal) || v.StartsWith("v=DKIM1", StringComparison.OrdinalIgnoreCase))).DistinctBy(e => (e.Name, e.Value)).ToList();
        var dmarc = dmarcTask.Result.Where(e => Bare(e.Value).StartsWith("v=DMARC1", StringComparison.OrdinalIgnoreCase)).ToList();
        List<DnsEntry> Only(List<DnsEntry> found, string starts, string type, string note) => [.. found.Where(e => Bare(e.Value).StartsWith(starts, StringComparison.OrdinalIgnoreCase)).Select(e => e with { Type = type, Note = note })];
        var sts = Only(stsTask.Result, "v=STSv1", "MTA-STS", "Asks senders to use encryption only");
        var rpt = Only(rptTask.Result, "v=TLSRPTv1", "TLS-RPT", "Where to report failed encryption");
        var bimi = Only(bimiTask.Result, "v=BIMI1", "BIMI", "The logo inboxes may show next to a message");
        List<DnsEntry> mail =
        [
            .. mx.OrderBy(e => int.TryParse(e.Value.Split(' ')[0], out var n) ? n : 0).Select(e => e with { Note = MailHost(e, mx, mailTask.Result) }),
            .. spf.Select(e => e with { Type = "SPF", Note = Spf(Bare(e.Value)) }),
            .. dmarc.Select(e => e with { Type = "DMARC", Note = Dmarc(Bare(e.Value)) + (e.Name == $"_dmarc.{name}" ? "" : $". Set for all of {zone}") }),
            .. dkim.Select(e => e with { Type = "DKIM", Note = DkimKey(Bare(e.Value)) }), .. sts, .. rpt, .. bimi,
        ];
        var takesMail = mx.Any(e => Last(e.Value).Length > 0);
        if (spf.Count(e => e.Type == "TXT") > 1) warnings.Add("There is more than one SPF record. Receivers treat that as an error, so neither counts.");
        if (spf.Any(e => Bare(e.Value).Contains("+all", StringComparison.OrdinalIgnoreCase))) warnings.Add("The SPF record ends in +all, which lets anyone send email in this domain's name.");
        if (takesMail && dmarc.Count == 0) warnings.Add("No DMARC record, so receivers are not told what to do with forged email.");
        if (takesMail && spf.Count == 0) warnings.Add("No SPF record, so receivers cannot tell which servers may send email for this domain.");

        List<DnsEntry> domain =
        [
            .. ns.Select(e => e with { Note = string.Join(", ", new[] { Provider(e.Value) }.Concat(nsHosts.GetValueOrDefault(Last(e.Value)) ?? []).OfType<string>()) is { Length: > 0 } n ? n : null }),
            .. soa.Records.Where(e => e.Type == "SOA" && e.Name == zone).Select(e => e with { Note = Start(e.Value) }),
        ];
        if (ns.Count == 1) warnings.Add("Only one nameserver. If it is down, so is the domain.");

        var keys = zoned.SelectMany(t => t.Result).ToList();
        List<DnsEntry> security =
        [
            .. caaTask.Result.Select(e => e with { Note = Authority(e.Value) }),
            .. keys.Select(e => e with { Note = Key(e) }),
            .. tlsaTask.Result.SelectMany(x => x).Select(e => e with { Note = "The certificate to expect on this port" }),
            .. Here(44).Select(e => e with { Note = "Fingerprint of the server's SSH key" }),
            .. Here(37),
        ];
        var chained = keys.Any(e => e.Type == "DS");
        if (keys.Any(e => e.Type == "DNSKEY") && !chained) warnings.Add("The domain is signed, but the registry does not know about it (no DS record), so the signatures protect nobody.");

        List<DnsEntry> others =
        [
            .. srvTask.Result.SelectMany(x => x).Concat(Here(33)).Select(e => e with { Note = Service(e) }),
            .. Here(35), .. Here(256), .. Here(29).Select(e => e with { Note = "A place on Earth" }), .. Here(13), .. Here(17).Select(e => e with { Note = "Who to contact" }), .. Here(18), .. Here(12),
        ];
        List<DnsEntry> text = [.. texts.Except(spf).Concat(skyTask.Result).Select(e => e with { Note = Purpose(Bare(e.Value)) })];

        var wild = wildTask.Result.Records.Any(e => e.Type is "A" or "CNAME");
        if (wild) web.AddRange(wildTask.Result.Records.Where(e => e.Type is "A" or "CNAME").Take(1).Select(e => e with { Name = $"*.{name}", Note = "Any name you make up under this one leads here" }));

        List<DnsGroup> groups =
        [
            new("website", "Website", "Where a browser goes.", web), new("email", "Email", "Who receives its email, and who may send it.", mail),
            new("domain", "Nameservers", $"Who answers for {Pretty(zone)}.", domain), new("security", "Security", "Certificates, and signatures that prove these answers are real.", security),
            new("text", "Text", "Notes for other services, mostly proof of who owns the domain.", text), new("services", "Services", "Apps that look up their own server.", others),
        ];
        groups.RemoveAll(g => g.Entries.Count == 0);
        var present = groups.SelectMany(g => g.Entries).Select(e => e.Type).ToHashSet();
        List<DnsEntry> signatures = [.. direct.Values.Concat(starts).SelectMany(t => t.Result.Records).Where(e => e.Type == "RRSIG" && (e.Name == name || e.Name == zone)).DistinctBy(e => (e.Name, e.Value.Split(' ')[0]))];
        return Done(zone, DnsOutcome.Found, groups, signatures, [.. Everything.Where(t => !present.Contains(t))], warnings);
    }

    // ---- what it means

    public static string ZoneType(string type) => type is "SPF" or "DMARC" or "DKIM" or "MTA-STS" or "TLS-RPT" or "BIMI" ? "TXT" : type;

    static string Pretty(string name)
    {
        try { return new IdnMapping().GetUnicode(name); }
        catch (ArgumentException) { return name; }
    }

    /// <summary>A text record without its quotes; long ones come in pieces that belong together.</summary>
    static string Bare(string value) => value.Replace("\" \"", "").Trim('"').Trim();
    static string Last(string value) => value.Split(' ')[^1].TrimEnd('.').ToLowerInvariant();

    public static string Span(int seconds) => seconds switch
    {
        < 120 => $"{seconds} s", < 7200 => $"{seconds / 60} min", < 172800 => $"{seconds / 3600} h", _ => $"{seconds / 86400} days",
    };

    static string? Range(string address)
    {
        var b = IPAddress.Parse(address).GetAddressBytes();
        return b switch
        {
            [10, ..] or [192, 168, ..] or [172, >= 16 and < 32, _, _] or [>= 0xFC and <= 0xFD, _, _, _, _, ..] => "A private address: only reachable inside its own network",
            [127, ..] => "This very computer",
            _ => null,
        };
    }

    static readonly (string Part, string Name)[] Providers =
    [
        ("google.com", "Google"), ("googlemail.com", "Google"), ("googlehosted.com", "Google"), ("googledomains.com", "Google"), ("outlook.com", "Microsoft 365"), ("office.com", "Microsoft 365"), ("office365.us", "Microsoft 365"), ("lync.com", "Microsoft 365"),
        ("azure-dns.", "Microsoft Azure"), ("azurewebsites.net", "Microsoft Azure"), ("azureedge.net", "Microsoft Azure"), ("azurefd.net", "Microsoft Azure"), ("azurestaticapps.net", "Microsoft Azure"), ("trafficmanager.net", "Microsoft Azure"),
        ("cloudflare.com", "Cloudflare"), ("cloudflare.net", "Cloudflare"), ("pages.dev", "Cloudflare"), ("awsdns-", "Amazon Web Services"), ("amazonaws.com", "Amazon Web Services"), ("cloudfront.net", "Amazon CloudFront"), ("amazonses.com", "Amazon SES"),
        ("github.io", "GitHub Pages"), ("vercel-dns", "Vercel"), ("vercel.app", "Vercel"), ("netlify", "Netlify"), ("fly.dev", "Fly.io"), ("herokudns.com", "Heroku"), ("onrender.com", "Render"), ("fastly.net", "Fastly"), ("akamai", "Akamai"), ("edgekey.net", "Akamai"), ("edgesuite.net", "Akamai"),
        ("shopify", "Shopify"), ("wixdns.net", "Wix"), ("squarespace", "Squarespace"), ("wordpress.com", "WordPress.com"), ("wpengine", "WP Engine"), ("domaincontrol.com", "GoDaddy"), ("registrar-servers.com", "Namecheap"), ("porkbun.com", "Porkbun"), ("gandi.net", "Gandi"), ("ovh.", "OVH"),
        ("hetzner", "Hetzner"), ("contabo", "Contabo"), ("digitalocean.com", "DigitalOcean"), ("linode.com", "Linode"), ("nsone.net", "NS1"), ("dnsimple.com", "DNSimple"), ("ultradns", "UltraDNS"), ("your-server.de", "Hetzner"), ("xneelo", "xneelo"), ("host-h.net", "xneelo"), ("dns-h.net", "xneelo"), ("afrihost", "Afrihost"), ("domains.co.za", "Domains.co.za"), ("absolutehosting", "Absolute Hosting"),
        ("mimecast", "Mimecast"), ("pphosted.com", "Proofpoint"), ("messagelabs.com", "Broadcom"), ("protonmail.ch", "Proton Mail"), ("zoho", "Zoho"), ("messagingengine.com", "Fastmail"), ("icloud.com", "iCloud Mail"), ("mailgun.org", "Mailgun"), ("sendgrid.net", "SendGrid"), ("mcsv.net", "Mailchimp"), ("improvmx.com", "ImprovMX"), ("cf-emailsecurity.net", "Cloudflare"), ("zendesk", "Zendesk"), ("statuspage.io", "Statuspage"), ("wikimedia.org", "Wikimedia"),
    ];
    internal static string? Provider(string value) => Providers.FirstOrDefault(p => value.Contains(p.Part, StringComparison.OrdinalIgnoreCase)).Name;

    static string MailHost(DnsEntry e, List<DnsEntry> all, Dictionary<string, string[]> addresses)
    {
        if (Last(e.Value).Length == 0) return "This domain takes no email";
        static string Rank(DnsEntry x) => x.Value.Split(' ')[0];
        var ranks = all.Select(Rank).Where(r => int.TryParse(r, out _)).Select(r => int.Parse(r, CultureInfo.InvariantCulture)).Distinct().Order().ToList();
        var first = ranks.Count > 0 && Rank(e) == ranks[0].ToString(CultureInfo.InvariantCulture);
        var parts = new List<string?> { ranks.Count > 1 ? (first ? "Tried first" : "Backup") : null, Provider(e.Value), string.Join(", ", (addresses.GetValueOrDefault(Last(e.Value)) ?? []).Take(4)) is { Length: > 0 } ip ? ip : "Has no address, so email sent here is lost" };
        return string.Join(". ", parts.OfType<string>());
    }

    static string Protocols(string value) => value.StartsWith("0 ", StringComparison.Ordinal) ? $"Go to {Last(value)} instead"
        : string.Join(", ", new[] { value.Contains("h3") ? "HTTP/3" : null, value.Contains("h2") ? "HTTP/2" : null, value.Contains("ech=") ? "hides the site's name while connecting" : null }.OfType<string>()) is { Length: > 0 } s ? $"The browser can start with {s} right away" : "Connection details for browsers";

    public static string Spf(string value)
    {
        var words = value.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var senders = words.Where(w => w.StartsWith("include:", StringComparison.OrdinalIgnoreCase)).Select(w => Provider(w) ?? w[8..]).Distinct().ToList();
        var own = words.Any(w => Regex.IsMatch(w, @"^\+?(a|mx|ip4|ip6)\b", RegexOptions.IgnoreCase));
        if (own) senders.Insert(0, "its own servers");
        var who = senders.Count > 0 ? $"May send: {string.Join(", ", senders)}" : "Nobody may send";
        var rest = words.LastOrDefault(w => w.EndsWith("all", StringComparison.OrdinalIgnoreCase))?.ToLowerInvariant() switch
        {
            "-all" => "Refuse the rest", "~all" => "Treat the rest as suspicious", "?all" => "No opinion about the rest", "+all" or "all" => "Everyone else may too", _ => null,
        };
        if (rest is null && words.FirstOrDefault(w => w.StartsWith("redirect=", StringComparison.OrdinalIgnoreCase)) is { } to) return $"Uses the rules of {to[9..]}";
        return rest is null ? who : $"{who}. {rest}";
    }

    static Dictionary<string, string> Tags(string value) => value.Split(';', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries).Select(p => p.Split('=', 2)).Where(p => p.Length == 2)
        .GroupBy(p => p[0].Trim().ToLowerInvariant()).ToDictionary(g => g.Key, g => g.First()[1].Trim());

    public static string Dmarc(string value)
    {
        var tags = Tags(value);
        var what = tags.GetValueOrDefault("p")?.ToLowerInvariant() switch { "reject" => "Forged email is refused", "quarantine" => "Forged email goes to spam", "none" => "Only watching: forged email is still delivered", _ => "No valid policy" };
        if (tags.TryGetValue("pct", out var pct) && pct != "100") what += $", for {pct}% of messages";
        return tags.ContainsKey("rua") ? $"{what}. Sends reports" : what;
    }

    static string DkimKey(string value)
    {
        var tags = Tags(value);
        var key = tags.GetValueOrDefault("p", "").Replace(" ", "");
        if (key.Length == 0) return "Withdrawn key";
        if (tags.GetValueOrDefault("k") == "ed25519") return "Ed25519 key that signs outgoing email";
        int bits;
        try
        {
            using var rsa = System.Security.Cryptography.RSA.Create();
            rsa.ImportSubjectPublicKeyInfo(Convert.FromBase64String(key), out _);
            bits = rsa.KeySize;
        }
        catch (Exception e) when (e is FormatException or System.Security.Cryptography.CryptographicException) { return "A key that cannot be read"; }
        return $"{bits}-bit key that signs outgoing email{(bits < 1024 ? ", too short to be safe" : "")}";
    }

    static string? Start(string value)
    {
        var p = value.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (p.Length < 7 || !int.TryParse(p[3], out var refresh) || !int.TryParse(p[5], out var expire) || !int.TryParse(p[6], out var none)) return null;
        var contact = Regex.Replace(p[1].TrimEnd('.'), @"^((?:[^.\\]|\\.)+)\.", m => m.Groups[1].Value.Replace("\\.", ".") + "@");
        return $"Run by {contact}. Version {p[2]}. Copies check for changes every {Span(refresh)} and give up after {Span(expire)}. \"Does not exist\" is remembered for {Span(none)}";
    }

    static string? Authority(string value)
    {
        var p = value.Split(' ', 3);
        if (p.Length < 3) return null;
        var who = p[2].Trim('"').Split(';')[0].Trim();
        return p[1].ToLowerInvariant() switch
        {
            "issue" => who.Length > 0 ? $"{who} may issue certificates" : "Nobody may issue certificates", "issuewild" => who.Length > 0 ? $"{who} may issue wildcard certificates" : "Nobody may issue wildcard certificates",
            "iodef" => "Where to report misuse", "issuemail" => $"{who} may issue email certificates", _ => null,
        };
    }

    static string? Key(DnsEntry e) => e.Type switch
    {
        "DS" => "Held by the registry: links this domain's signatures to the ones above it", "DNSKEY" when e.Value.StartsWith("257", StringComparison.Ordinal) => "The key that signs the other keys", "DNSKEY" => "The key that signs the records",
        "CDS" or "CDNSKEY" => "Tells the registry which key to trust next", "NSEC3PARAM" => "How to prove that a name does not exist", "ZONEMD" => "Fingerprint of the whole zone", "CSYNC" => "Tells the registry what to copy", _ => null,
    };

    static string? Service(DnsEntry e)
    {
        var p = e.Value.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (p.Length < 4) return null;
        var host = Last(e.Value);
        return host.Length == 0 ? "Not offered here" : $"{host}, port {p[2]}{(Provider(host) is { } by ? $", at {by}" : "")}";
    }

    static readonly (string Start, string Name)[] Proofs =
    [
        ("google-site-verification", "Google"), ("MS=", "Microsoft 365"), ("facebook-domain-verification", "Facebook"), ("apple-domain", "Apple"), ("atlassian-domain-verification", "Atlassian"), ("stripe-verification", "Stripe"), ("openai-domain-verification", "OpenAI"),
        ("anthropic-domain-verification", "Anthropic"), ("adobe-idp", "Adobe"), ("docusign", "DocuSign"), ("zoom", "Zoom"), ("webexdomainverification", "Webex"), ("cisco-ci", "Cisco"), ("miro-verification", "Miro"), ("canva-site-verification", "Canva"), ("dropbox-domain-verification", "Dropbox"),
        ("yandex-verification", "Yandex"), ("pinterest-site-verification", "Pinterest"), ("tiktok", "TikTok"), ("shopify-verification", "Shopify"), ("hubspot", "HubSpot"), ("mongodb-site-verification", "MongoDB"), ("docker-verification", "Docker"), ("_github", "GitHub"), ("have-i-been-pwned", "Have I Been Pwned"),
        ("onetrust", "OneTrust"), ("globalsign", "GlobalSign"), ("teamviewer", "TeamViewer"), ("slack-domain-verification", "Slack"), ("notion", "Notion"), ("1password", "1Password"), ("brave-ledger", "Brave"), ("sophos", "Sophos"), ("knowbe4", "KnowBe4"), ("logmein", "LogMeIn"), ("zapier", "Zapier"),
    ];
    static string? Purpose(string value)
    {
        if (value.StartsWith("did=", StringComparison.OrdinalIgnoreCase)) return "The Bluesky account that uses this name";
        if (Proofs.FirstOrDefault(p => value.StartsWith(p.Start, StringComparison.OrdinalIgnoreCase)).Name is { } who) return $"Proof for {who} that this domain is theirs";
        return Regex.IsMatch(value, "verif|validation|challenge", RegexOptions.IgnoreCase) ? "Proof of ownership for another service" : null;
    }
}
