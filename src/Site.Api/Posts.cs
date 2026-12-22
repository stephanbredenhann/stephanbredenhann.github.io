using System.Collections.Concurrent;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;

namespace Site;

public sealed record PostPatch(string? Title = null, string? Description = null, string? Body = null, string? Slug = null, string[]? Tags = null, bool? Published = null, DateTimeOffset? PublishedAt = null, string? Art = null);

/// <summary>Posts: storage and publishing rules.</summary>
public sealed partial class Posts(IDbContextFactory<AppDb> dbs, SiteOptions site)
{
    readonly ConcurrentDictionary<int, (DateTimeOffset At, Rendered Out)> _cache = new();

    public async Task<List<Post>> Live(DateTimeOffset now)
    {
        await using var db = await dbs.CreateDbContextAsync();
        return await db.Posts.AsNoTracking().Where(p => p.Published && p.PublishedAt <= now).OrderByDescending(p => p.PublishedAt).ToListAsync();
    }

    public async Task<Post?> LiveOne(string slug, DateTimeOffset now)
    {
        await using var db = await dbs.CreateDbContextAsync();
        return await db.Posts.AsNoTracking().FirstOrDefaultAsync(p => p.Slug == slug && p.Published && p.PublishedAt <= now);
    }

    public async Task<Post?> Find(int id)
    {
        await using var db = await dbs.CreateDbContextAsync();
        return await db.Posts.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id);
    }

    public async Task<Post> Create(DateTimeOffset now)
    {
        await using var db = await dbs.CreateDbContextAsync();
        var post = new Post { Slug = await FreeSlug(db, "untitled", 0), CreatedAt = now, UpdatedAt = now };
        db.Posts.Add(post);
        await db.SaveChangesAsync();
        return post;
    }

    /// <summary>
    /// Saves whatever fields are given. A post that has been public keeps its old address working: renaming the slug
    /// leaves a redirect behind.
    /// </summary>
    public async Task<Post?> Save(int id, PostPatch patch, DateTimeOffset now)
    {
        await using var db = await dbs.CreateDbContextAsync();
        var post = await db.Posts.FindAsync(id);
        if (post is null) return null;
        var (title, body, slug, wasPublic) = (post.Title, post.Body, post.Slug, post.PublishedAt <= now);

        if (patch.Title is { } t) post.Title = t.Length > 200 ? t[..200] : t;
        post.Description = patch.Description ?? post.Description;
        post.Body = patch.Body ?? post.Body;
        // An empty text takes it away.
        if (patch.Art is { } art && (art.Length == 0 || Art.Is(art))) post.Art = art.Length > 0 ? art : null;
        if (patch.Tags is { } tags)
        {
            string[] clean = [.. tags.Select(x => x.Trim().ToLowerInvariant()).Where(x => Slugify(x).Length > 0).Distinct()];
            if (!clean.SequenceEqual(post.Tags)) post.Tags = clean;
        }
        var edited = db.ChangeTracker.Entries<Post>().Any(e => e.State == EntityState.Modified);

        if (patch.Slug is not null) post.Slug = await FreeSlug(db, patch.Slug.Length > 0 ? patch.Slug : post.Title, id);
        // Until it is first published, the address follows the title.
        else if (post.PublishedAt is null && post.Title != title) post.Slug = await FreeSlug(db, post.Title, id);
        post.Published = patch.Published ?? post.Published;
        post.PublishedAt = patch.PublishedAt?.ToUniversalTime() ?? post.PublishedAt;
        if (post.Published) post.PublishedAt ??= now;

        if (edited)
        {
            post.UpdatedAt = now;
            // Autosave runs every few seconds; one snapshot per ten minutes is plenty to go back to.
            if ((title.Length > 0 || body.Length > 0) && !await db.Revisions.AnyAsync(r => r.PostId == id && r.Ts > now.AddMinutes(-10)))
            {
                db.Revisions.Add(new() { PostId = id, Ts = now, Title = title, Body = body });
                db.Revisions.RemoveRange(await db.Revisions.Where(r => r.PostId == id).OrderByDescending(r => r.Ts).Skip(49).ToListAsync());
            }
        }
        if (post.Slug != slug)
        {
            var (from, to) = ($"/blog/{slug}", $"/blog/{post.Slug}");
            if (wasPublic)
            {
                foreach (var r in await db.Redirects.Where(r => r.Target == from).ToListAsync()) r.Target = to;
                if (await db.Redirects.FindAsync(from) is { } old) old.Target = to;
                else db.Redirects.Add(new() { Path = from, Target = to, CreatedAt = now });
            }
            if (await db.Redirects.FindAsync(to) is { } loop) db.Redirects.Remove(loop);
        }
        await db.SaveChangesAsync();
        return post;
    }

    public async Task<bool> Delete(int id)
    {
        await using var db = await dbs.CreateDbContextAsync();
        return await db.Posts.Where(p => p.Id == id).ExecuteDeleteAsync() > 0;
    }

    static async Task<string> FreeSlug(AppDb db, string wanted, int id)
    {
        var root = Slugify(wanted) is { Length: > 0 } s ? s : "untitled";
        // These would be shadowed by the blog's own routes.
        if (root is "tag" or "feed") root += "-post";
        var slug = root;
        for (var n = 2; await db.Posts.AnyAsync(p => p.Slug == slug && p.Id != id); n++) slug = $"{root}-{n}";
        return slug;
    }

    /// <summary>Rendering is cheap but not free; a post's HTML only changes when the post does.</summary>
    public Rendered Rendered(Post post)
    {
        if (_cache.TryGetValue(post.Id, out var hit) && hit.At == post.UpdatedAt) return hit.Out;
        var made = Render(post.Body);
        _cache[post.Id] = (post.UpdatedAt, made);
        return made;
    }
    public Rendered Render(string markdown) => PostMarkdown.Render(markdown, site.Uri);

    /// <summary>What search results show: the written description, or the start of the post.</summary>
    public string Summary(Post post) => Summary(post.Description, Rendered(post));
    public static string Summary(string description, Rendered r)
    {
        if (description.Length > 0) return description;
        var text = Spaces.Replace(r.Text, " ").Trim();
        if (text.Length <= 155) return text;
        var cut = text[..155];
        return cut[..(cut.LastIndexOf(' ') is > 0 and var i ? i : 155)] + "…";
    }
    [GeneratedRegex(@"\s+")] private static partial Regex Spaces { get; }

    public static string Slugify(string s)
    {
        var plain = new StringBuilder();
        foreach (var c in s.Normalize(NormalizationForm.FormKD).ToLowerInvariant())
        {
            if (char.IsAsciiLetterOrDigit(c)) plain.Append(c);
            else if (c is '\'' or '’' || CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark) continue;
            else if (plain.Length > 0 && plain[^1] != '-') plain.Append('-');
        }
        var slug = plain.ToString();
        return (slug.Length > 80 ? slug[..80] : slug).Trim('-');
    }
}
