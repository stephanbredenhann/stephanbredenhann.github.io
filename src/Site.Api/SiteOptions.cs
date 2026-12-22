using System.Globalization;

namespace Site;

public sealed record SiteOptions
{
    public const string Author = "Stephan Bredenhann";

    public required Uri Uri { get; init; }
    public string AdminPassword { get; init; } = "";
    public string TotpSecret { get; init; } = "";
    public required string Uploads { get; init; }
    public int HitsRetentionDays { get; init; } = 90;
    /// <summary>Shown on the contact section and under posts. Left out of the page when empty, and kept out of the repo.</summary>
    public string Email { get; init; } = "";
    public string SecondEmail { get; init; } = "";
    /// <summary>Sample posts and invented visitors.</summary>
    public bool Demo { get; init; }

    /// <summary>The site's address without a slash at the end.</summary>
    public string Url => Uri.GetLeftPart(UriPartial.Authority);

    public static SiteOptions From(IConfiguration c, IHostEnvironment env)
    {
        var options = new SiteOptions
        {
            Uri = new(c["SITE_URL"] ?? "http://localhost:5100"),
            AdminPassword = c["ADMIN_PASSWORD"] ?? "",
            TotpSecret = c["ADMIN_TOTP_SECRET"] ?? "",
            Uploads = Path.GetFullPath(c["Uploads:Root"] ?? "uploads", env.ContentRootPath),
            HitsRetentionDays = c.GetValue("HITS_RETENTION_DAYS", 90),
            Email = c["CONTACT_EMAIL"] ?? "",
            SecondEmail = c["CONTACT_EMAIL_2"] ?? "",
            Demo = c.GetValue("Demo", false),
        };
        if (options.AdminPassword.Length is > 0 and < 12) throw new InvalidOperationException("ADMIN_PASSWORD must be at least 12 characters.");
        return options;
    }
}

/// <summary>Dates as people in Pretoria read them. South Africa has no daylight saving, so it is a fixed offset.</summary>
public static class Dates
{
    public static readonly TimeSpan Offset = TimeSpan.FromHours(2);
    public static string Long(DateTimeOffset t) => t.ToOffset(Offset).ToString("d MMMM yyyy", CultureInfo.InvariantCulture);
    public static string Clock(DateTimeOffset t) => t.ToOffset(Offset).ToString("HH:mm", CultureInfo.InvariantCulture);
    public static string Iso(DateTimeOffset t) => t.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture);
}
