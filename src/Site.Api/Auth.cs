using System.Buffers.Binary;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace Site;

/// <summary>One admin, one password, optionally a second factor. Logins live in the database, so they survive a deploy.</summary>
public sealed class Doorman(IDbContextFactory<AppDb> dbs, SiteOptions site)
{
    public static readonly TimeSpan Stay = TimeSpan.FromDays(28);
    readonly byte[] _salt = RandomNumberGenerator.GetBytes(16);
    readonly Lock _gate = new();
    readonly Dictionary<string, List<DateTimeOffset>> _failures = [];
    readonly byte[]? _totpKey = site.TotpSecret.Length > 0 ? Base32(site.TotpSecret) : null;
    byte[]? _expected;
    long _lastStep;

    public bool Enabled => site.AdminPassword.Length > 0;
    public bool NeedsCode => _totpKey is not null;

    public async Task<(string? Token, string? Problem)> Enter(string password, string code, string ip, DateTimeOffset now)
    {
        if (!Enabled) return (null, "Set ADMIN_PASSWORD on the server first.");
        lock (_gate)
        {
            if (Locked(ip, now)) return (null, "Too many wrong attempts. Try again in 15 minutes.");
            _expected ??= Derive(site.AdminPassword);
            var right = CryptographicOperations.FixedTimeEquals(Derive(password.Length > 200 ? password[..200] : password), _expected);
            if (!right || !CodeOk(code, now))
            {
                foreach (var key in (string[])[ip, "*"]) (_failures.TryGetValue(key, out var list) ? list : _failures[key] = []).Add(now);
                return (null, NeedsCode ? "Wrong password or code." : "Wrong password.");
            }
            _failures.Remove(ip);
        }
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        await using var db = await dbs.CreateDbContextAsync();
        db.Logins.Add(new() { Token = Hash(token), ExpiresAt = now + Stay });
        await db.SaveChangesAsync();
        return (token, null);
    }

    public async Task<bool> Knows(string token, DateTimeOffset now)
    {
        var hash = Hash(token);
        await using var db = await dbs.CreateDbContextAsync();
        return await db.Logins.AnyAsync(l => l.Token == hash && l.ExpiresAt > now);
    }

    public async Task Leave(string token)
    {
        var hash = Hash(token);
        await using var db = await dbs.CreateDbContextAsync();
        await db.Logins.Where(l => l.Token == hash).ExecuteDeleteAsync();
    }

    /// <summary>Five wrong attempts from one address, or 40 from everywhere, and the door stays shut for 15 minutes.</summary>
    bool Locked(string ip, DateTimeOffset now)
    {
        foreach (var (key, list) in _failures)
        {
            list.RemoveAll(t => now - t > TimeSpan.FromMinutes(15));
            if (list.Count == 0) _failures.Remove(key);
        }
        return _failures.GetValueOrDefault(ip)?.Count >= 5 || _failures.GetValueOrDefault("*")?.Count >= 40;
    }

    bool CodeOk(string code, DateTimeOffset now)
    {
        if (_totpKey is null) return true;
        var step = now.ToUnixTimeSeconds() / 30;
        var typed = code.Replace(" ", "");
        foreach (var s in (long[])[step, step - 1, step + 1])
        {
            // A code works once, even inside its 30 seconds.
            if (s <= _lastStep || Totp(_totpKey, s) != typed) continue;
            _lastStep = s;
            return true;
        }
        return false;
    }

    byte[] Derive(string s) => Rfc2898DeriveBytes.Pbkdf2(s, _salt, 200_000, HashAlgorithmName.SHA256, 32);
    static string Hash(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    public static string Totp(byte[] key, long step)
    {
        Span<byte> counter = stackalloc byte[8];
        BinaryPrimitives.WriteInt64BigEndian(counter, step);
        var mac = HMACSHA1.HashData(key, counter);
        return ((BinaryPrimitives.ReadUInt32BigEndian(mac.AsSpan(mac[19] & 15)) & 0x7fffffff) % 1000000).ToString("D6");
    }

    const string Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    public static byte[] Base32(string s)
    {
        var bytes = new List<byte>();
        int buffer = 0, bits = 0;
        foreach (var c in s.Replace(" ", "").TrimEnd('=').ToUpperInvariant())
        {
            var i = Alphabet.IndexOf(c);
            if (i < 0) throw new InvalidOperationException("ADMIN_TOTP_SECRET is not valid base32.");
            buffer = (buffer << 5 | i) & 0xFFF;
            if ((bits += 5) < 8) continue;
            bits -= 8;
            bytes.Add((byte)(buffer >> bits));
        }
        return [.. bytes];
    }
    public static string NewSecret() => RandomNumberGenerator.GetString(Alphabet, 32);
}

public sealed class AdminCookie(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory log, UrlEncoder encoder, Doorman door)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, log, encoder)
{
    public const string Name = "sb_admin";

    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (Request.Cookies[Name] is not { Length: 64 } token || !await door.Knows(token, DateTimeOffset.UtcNow)) return AuthenticateResult.NoResult();
        return AuthenticateResult.Success(new(new(new ClaimsIdentity([new(ClaimTypes.Name, "admin")], Scheme.Name)), Scheme.Name));
    }

    public static CookieOptions Settings(HttpContext ctx, TimeSpan? age) => new() { HttpOnly = true, SameSite = SameSiteMode.Strict, Secure = ctx.Request.IsHttps, Path = "/", MaxAge = age, IsEssential = true };
}
