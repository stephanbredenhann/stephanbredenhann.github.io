using System.Net;
using System.Security.Cryptography;
using DnsClient;
using DnsClient.Protocol;

namespace Site.Tests;

public class DnsTests(SiteApp app) : IClassFixture<SiteApp>
{
    void Fill()
    {
        using var rsa = RSA.Create(2048);
        var z = app.Resolver.Zone;
        z[("example.org", "SOA")] = ["ns1.example.org. admin.example.org. 1 7200 900 1209600 300"];
        z[("example.org", "NS")] = ["ns1.example.org."];
        z[("example.org", "A")] = ["192.0.2.10"];
        z[("example.org", "MX")] = ["10 mail.example.org."];
        z[("example.org", "TXT")] = ["\"v=spf1 mx -all\"", "\"<script>alert(1)</script>\""];
        z[("_dmarc.example.org", "TXT")] = ["\"v=DMARC1; p=reject\""];
        z[("google._domainkey.example.org", "TXT")] = [$"\"v=DKIM1; k=rsa; p={Convert.ToBase64String(rsa.ExportSubjectPublicKeyInfo())}\""];
        z[("www.example.org", "A")] = ["192.0.2.10"];
        z[("shop.example.org", "CNAME")] = ["shops.myshopify.com."];
    }

    [Fact]
    public async Task A_lookup_finds_and_explains_the_records()
    {
        Fill();
        var html = await app.Text("/dns/?name=https%3A%2F%2Fexample.org%2Fsome%2Fpage");
        foreach (var part in (string[])["192.0.2.10", "mail.example.org", "Refuse the rest", "Forged email is refused", "2048-bit key", "/api/subdomains?name=example.org"]) Assert.True(html.Contains(part), part);
        // What a domain says about itself is written by strangers.
        Assert.DoesNotContain("<script>alert", html);
    }

    [Fact]
    public async Task Subdomains_come_from_certificates_and_are_checked()
    {
        Fill();
        app.Outside.Answers["crt.sh"] = (HttpStatusCode.OK, """[{"name_value":"shop.example.org\nold.example.org\n*.example.org"},{"name_value":"example.org.evil.example"}]""");
        app.Outside.Answers["api.certspotter.com"] = (HttpStatusCode.OK, """[{"dns_names":["www.example.org","SHOP.example.org","a b.example.org"]}]""");
        var html = await app.Text("/api/subdomains?name=example.org");
        Assert.Contains("data-count=\"2\"", html);
        Assert.Contains("shops.myshopify.com (Shopify)", html);
        Assert.Contains("old.example.org", html);
        Assert.Contains("*.example.org", html);
        Assert.DoesNotContain("evil.example", html);
        Assert.DoesNotContain("a b", html);
        // Someone else's search for the same name asks nobody again.
        var asked = app.Outside.Sent.Count;
        await app.Text("/api/subdomains?name=example.org");
        Assert.Equal(asked, app.Outside.Sent.Count);
    }

    [Fact]
    public async Task Silent_logs_are_admitted_and_nonsense_is_refused()
    {
        app.Resolver.Zone[("www.quiet.example", "A")] = ["192.0.2.1"];
        app.Outside.Answers.Remove("crt.sh"); app.Outside.Answers.Remove("api.certspotter.com");
        Assert.Contains("did not answer", await app.Text("/api/subdomains?name=quiet.example"));
        foreach (var name in (string[])["", "com", "127.0.0.1", "a%20b"]) Assert.True((await app.Ask($"/api/subdomains?name={name}")).Status == 400, name);
    }
}

public class DnsTextTests
{
    [Theory]
    [InlineData("https://user@Example.org:8080/a?b#c", "example.org"), InlineData("me@example.org", "example.org"), InlineData("example.org.", "example.org"), InlineData(" bücher.example ", "xn--bcher-kva.example")]
    [InlineData("1.1.1.1", "1.1.1.1"), InlineData("[2606:4700::1]", "2606:4700::1"), InlineData("_dmarc.example.org", "_dmarc.example.org")]
    [InlineData("", null), InlineData("a b", null), InlineData("-a.example", null), InlineData("a..b", null), InlineData("<me@example.org>", "example.org"), InlineData("<b>x</b>", null)]
    public void Names_are_found_in_what_people_paste(string typed, string? name) => Assert.Equal(name, Dns.Parse(typed));

    [Theory]
    [InlineData("v=spf1 -all", "Nobody may send. Refuse the rest"), InlineData("v=spf1 mx include:_spf.google.com ~all", "May send: its own servers, Google. Treat the rest as suspicious"), InlineData("v=spf1 redirect=_spf.example.org", "Uses the rules of _spf.example.org")]
    public void Spf(string value, string text) => Assert.Equal(text, Dns.Spf(value));

    [Theory]
    [InlineData("v=DMARC1; p=none; rua=mailto:a@example.org", "Only watching: forged email is still delivered. Sends reports"), InlineData("v=DMARC1; p=reject; pct=50", "Forged email is refused, for 50% of messages")]
    public void Dmarc(string value, string text) => Assert.Equal(text, Dns.Dmarc(value));

    [Fact]
    public void Https_records_are_read_from_raw_bytes_and_broken_ones_do_no_harm()
    {
        static string Read(params byte[] data) => DnsWire.Read(new UnknownRecord(new ResourceRecordInfo("example.org.", (ResourceRecordType)65, QueryClass.IN, 300, data.Length), data)).Value;
        Assert.Equal("1 . alpn=h3,h2 ipv4hint=192.0.2.1", Read(0, 1, 0, 0, 1, 0, 6, 2, (byte)'h', (byte)'3', 2, (byte)'h', (byte)'2', 0, 4, 0, 4, 192, 0, 2, 1));
        Assert.Equal("could not be read", Read(0, 1, 9));
    }
}
