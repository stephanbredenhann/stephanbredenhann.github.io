using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using SkiaSharp;

namespace Site;

/// <summary>
/// Pictures made of characters: size, then a tone per cell (0 is empty), then a depth per cell. The admin makes them in the
/// browser, Site.Web/src/art draws them there, and this draws them flat for feeds, share images and search engines.
/// </summary>
public sealed partial class Art(SiteOptions site)
{
    const int Longest = 1200;
    static readonly Lazy<SKTypeface> Mono = new(() => SKTypeface.FromFile(Path.Combine(AppContext.BaseDirectory, "Assets", "fonts/JetBrainsMono-Bold.ttf")));
    readonly ConcurrentDictionary<string, byte[]> _made = new();

    [GeneratedRegex(@"^/media/(?<year>\d{4})/(?<name>[0-9a-f]{16}-(?<w>\d{2,4})x(?<h>\d{2,4}))\.art$")] private static partial Regex Address { get; }
    public static bool Is(string? url) => url is not null && Address.IsMatch(url);

    /// <summary>The flat picture of a piece, and its size.</summary>
    public static (string Url, string Width, string Height)? Flat(string? url) =>
        url is not null && Address.Match(url) is { Success: true } m ? ($"/art/{m.Groups["year"].Value}/{m.Groups["name"].Value}.png", m.Groups["w"].Value, m.Groups["h"].Value) : null;

    static (int Cols, int Rows, float Narrow) Head(byte[] b)
    {
        var head = MemoryMarshal.Cast<byte, ushort>(b.AsSpan(0, 10));
        return (head[0], head[1], head[2] / (float)head[3]);
    }

    /// <summary>The name for an upload, or null when it is not a piece of art.</summary>
    public static string? Name(byte[] b, string hash)
    {
        if (b.Length < 10) return null;
        var (cols, rows, narrow) = Head(b);
        if (cols is < 4 or > 600 || rows is < 4 or > 400 || b.Length != 10 + cols * rows * 2 || narrow is not (> .3f and < 1.5f)) return null;
        var (w, h) = (cols * narrow, (float)rows);
        var k = Longest / Math.Max(w, h);
        return $"{hash}-{Math.Max(10, (int)Math.Round(w * k))}x{Math.Max(10, (int)Math.Round(h * k))}.art";
    }

    public byte[]? Read(string? url)
    {
        if (url is null || Address.Match(url) is not { Success: true } m) return null;
        var file = Path.Combine(site.Uploads, m.Groups["year"].Value, $"{m.Groups["name"].Value}.art");
        return File.Exists(file) && File.ReadAllBytes(file) is var b && Name(b, "") is not null ? b : null;
    }

    public byte[]? Png(string url)
    {
        if (_made.TryGetValue(url, out var known)) return known;
        if (Read(url) is not { } bytes) return null;
        var m = Address.Match(url);
        var (w, h) = (int.Parse(m.Groups["w"].Value), int.Parse(m.Groups["h"].Value));
        // The name says the size, and anyone can ask for a name; only files that exist get this far.
        using var surface = SKSurface.Create(new SKImageInfo(w, h));
        surface.Canvas.Clear(SKColors.Black);
        Draw(surface.Canvas, bytes, new SKRect(0, 0, w, h));
        using var image = surface.Snapshot();
        using var png = image.Encode(SKEncodedImageFormat.Png, 90);
        if (_made.Count > 40) _made.Clear();
        return _made[url] = png.ToArray();
    }

    /// <summary>As large as fits in the box. `fade` thins it out towards the sides, for a photo that stops there.</summary>
    public static void Draw(SKCanvas canvas, byte[] bytes, SKRect box, bool fade = false)
    {
        var (cols, rows, narrow) = Head(bytes);
        var line = Math.Min(box.Height / rows, box.Width / (cols * narrow));
        using var paint = new SKPaint { IsAntialias = true };
        using var font = new SKFont(Mono.Value, line * 1.3f);
        // Light to heavy, as this font draws them.
        const string ramp = ".:-=+*/<(){}[]?1s%ae0m#&$@";
        for (var row = 0; row < rows; row++)
        for (var col = 0; col < cols; col++)
        {
            var tone = (bytes[10 + row * cols + col] - 1) / 254f;
            if (fade) tone *= Math.Min(1, Math.Min(col, cols - 1 - col) / (cols * .16f));
            if (tone < .02f) continue;
            paint.Color = new SKColor(0xF5, 0xF5, 0xF7, (byte)(255 * (.35f + .65f * Math.Min(1, tone * 1.6f))));
            canvas.DrawText(ramp[Math.Min(ramp.Length - 1, (int)(tone * ramp.Length))].ToString(), box.MidX + (col + .5f - cols / 2f) * line * narrow, box.MidY + (row + .8f - rows / 2f) * line, SKTextAlign.Center, font, paint);
        }
    }
}
