using Microsoft.EntityFrameworkCore;

namespace Site;

public class Post
{
    public int Id { get; set; }
    public string Slug { get; set; } = "";
    public string Title { get; set; } = "";
    public string Description { get; set; } = "";
    public string Body { get; set; } = "";
    public string[] Tags { get; set; } = [];
    /// <summary>A piece of character art for the top of the post, as /media/….art.</summary>
    public string? Art { get; set; }
    public bool Published { get; set; }
    /// <summary>In the future means the post waits until then.</summary>
    public DateTimeOffset? PublishedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    public bool IsLive(DateTimeOffset now) => Published && PublishedAt <= now;
}

public class Revision
{
    public int Id { get; set; }
    public int PostId { get; set; }
    public Post Post { get; set; } = null!;
    public DateTimeOffset Ts { get; set; }
    public string Title { get; set; } = "";
    public string Body { get; set; } = "";
}

public class Redirect
{
    public string Path { get; set; } = "";
    public string Target { get; set; } = "";
    public int Hits { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

public class AccessRequest
{
    public int Id { get; set; }
    public DateTimeOffset Ts { get; set; }
    public string Project { get; set; } = "";
    public string Email { get; set; } = "";
    public string GitHub { get; set; } = "";
    public string Why { get; set; } = "";
    public DateTimeOffset? MailedAt { get; set; }
}

public class Login
{
    /// <summary>SHA-256 of the cookie, so a leaked database does not open the door.</summary>
    public string Token { get; set; } = "";
    public DateTimeOffset ExpiresAt { get; set; }
}

// ---- Statistics. EF owns these tables; Analytics.cs and Reports.cs talk to them in SQL.

public class Salt
{
    public DateOnly Day { get; set; }
    public string Value { get; set; } = "";
}

public class Session
{
    public long Id { get; set; }
    public string Visitor { get; set; } = "";
    public DateTimeOffset Started { get; set; }
    public DateTimeOffset Last { get; set; }
    public string Channel { get; set; } = "";
    public string? Referrer { get; set; }
    public string? Source { get; set; }
    public string? Medium { get; set; }
    public string? Campaign { get; set; }
    public string? Country { get; set; }
    public string? Lang { get; set; }
    public string Device { get; set; } = "";
    public string Browser { get; set; } = "";
    public string Os { get; set; } = "";
    public int? Screen { get; set; }
    public string Theme { get; set; } = "";
}

public class PageView
{
    public string Id { get; set; } = "";
    public long SessionId { get; set; }
    public Session Session { get; set; } = null!;
    public DateTimeOffset Ts { get; set; }
    public string Path { get; set; } = "";
    /// <summary>Milliseconds the page was visible and in use.</summary>
    public int Engaged { get; set; }
    public int Scroll { get; set; }
    public double? Lcp { get; set; }
    public double? Cls { get; set; }
    public double? Inp { get; set; }
    public double? Fcp { get; set; }
    public double? Ttfb { get; set; }
}

public class Reading
{
    public string ViewId { get; set; } = "";
    public PageView View { get; set; } = null!;
    public string Section { get; set; } = "";
    public int Ms { get; set; }
}

public class Happening
{
    public long Id { get; set; }
    public string ViewId { get; set; } = "";
    public PageView View { get; set; } = null!;
    public long SessionId { get; set; }
    public Session Session { get; set; } = null!;
    public DateTimeOffset Ts { get; set; }
    public string Name { get; set; } = "";
    public string? Detail { get; set; }
}

public class Click
{
    public long Id { get; set; }
    public string ViewId { get; set; } = "";
    public PageView View { get; set; } = null!;
    public string Section { get; set; } = "";
    /// <summary>Position inside the section, in thousandths of its width and height.</summary>
    public int X { get; set; }
    public int Y { get; set; }
    public string? Label { get; set; }
}

public class Hit
{
    public long Id { get; set; }
    public DateTimeOffset Ts { get; set; }
    public string Path { get; set; } = "";
    public int Status { get; set; }
    public double Ms { get; set; }
    public string? Bot { get; set; }
    public string? Kind { get; set; }
    public string? Referrer { get; set; }
}

public class AppDb(DbContextOptions<AppDb> options) : DbContext(options)
{
    public DbSet<Post> Posts => Set<Post>();
    public DbSet<Revision> Revisions => Set<Revision>();
    public DbSet<Redirect> Redirects => Set<Redirect>();
    public DbSet<Login> Logins => Set<Login>();
    public DbSet<AccessRequest> AccessRequests => Set<AccessRequest>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<Post>().HasIndex(p => p.Slug).IsUnique();
        b.Entity<Revision>().HasIndex(r => new { r.PostId, r.Ts });
        b.Entity<Redirect>().HasKey(r => r.Path);
        b.Entity<Login>().HasKey(l => l.Token);
        b.Entity<AccessRequest>(e => { e.HasIndex(r => r.Ts); e.Property(r => r.GitHub).HasColumnName("github"); });
        b.Entity<Salt>(e => { e.ToTable("salts"); e.HasKey(s => s.Day); });
        b.Entity<Session>(e => { e.ToTable("sessions"); e.HasIndex(s => s.Started); e.HasIndex(s => new { s.Visitor, s.Last }); });
        b.Entity<PageView>(e => { e.ToTable("views"); e.HasIndex(v => new { v.SessionId, v.Ts }); e.HasIndex(v => new { v.Path, v.Ts }); });
        b.Entity<Reading>(e => { e.ToTable("reading"); e.HasKey(r => new { r.ViewId, r.Section }); });
        b.Entity<Happening>(e => { e.ToTable("events"); e.HasIndex(x => x.SessionId); e.HasIndex(x => x.ViewId); });
        b.Entity<Click>(e => { e.ToTable("clicks"); e.HasIndex(c => c.ViewId); });
        b.Entity<Hit>(e => { e.ToTable("hits"); e.HasIndex(h => h.Ts); });
    }
}
