using System.Collections.Concurrent;
using SkiaSharp;

namespace Site;

/// <summary>Share images: the title, next to the portrait, or the piece of art that belongs to the post.</summary>
public sealed class ShareImage(SiteOptions site, Art art)
{
    const int Width = 1200, Height = 630;
    const float Tight = .035f;
    static string Asset(string file) => Path.Combine(AppContext.BaseDirectory, "Assets", file);
    static readonly SKTypeface Strong = SKTypeface.FromFile(Asset("fonts/Hanken-SemiBold.ttf")), Text = SKTypeface.FromFile(Asset("fonts/Hanken-Regular.ttf"));
    static readonly Lazy<SKImage> Portrait = new(DrawPortrait);

    readonly ConcurrentDictionary<string, byte[]> _made = new();

    public byte[] Make(string title, string? piece = null)
    {
        if (_made.Count > 200) _made.Clear();
        return _made.GetOrAdd($"{piece} {title}", _ => Draw(title, art.Read(piece)));
    }

    byte[] Draw(string title, byte[]? piece)
    {
        using var surface = SKSurface.Create(new SKImageInfo(Width, Height));
        var c = surface.Canvas;
        using var paint = new SKPaint { IsAntialias = true, Color = new SKColor(0xFFF5F5F7) };
        c.Clear(SKColors.Black);
        if (piece is null) c.DrawImage(Portrait.Value, 0, 0, SKSamplingOptions.Default);
        else Art.Draw(c, piece, new SKRect(650, 40, 1160, 590));

        var (size, lines) = Fit(title, 560, 4);
        using var strong = new SKFont(Strong, size);
        var step = size * 1.04f;
        var top = 292 - (lines.Count - 1) * step / 2 + size * 0.3f;
        for (var i = 0; i < lines.Count; i++)
        for (var k = 0; k < lines[i].Length; k++)
            // Set tight, like the headings on the site.
            c.DrawText(lines[i][k].ToString(), 64 + strong.MeasureText(lines[i][..k]) - k * size * Tight, top + i * step, SKTextAlign.Left, strong, paint);
        using var small = new SKFont(Text, 26);
        paint.Color = new SKColor(0xFFA1A1A6);
        c.DrawText(site.Uri.Authority, 64, 574, SKTextAlign.Left, small, paint);

        using var image = surface.Snapshot();
        using var png = image.Encode(SKEncodedImageFormat.Png, 90);
        return png.ToArray();
    }

    static SKImage DrawPortrait()
    {
        using var surface = SKSurface.Create(new SKImageInfo(Width, Height));
        // The shoulders run out of the picture.
        Art.Draw(surface.Canvas, File.ReadAllBytes(Asset("face.bin")), new SKRect(485, -28, 1285, 906), fade: true);
        return surface.Snapshot();
    }

    static (float Size, List<string> Lines) Fit(string text, float width, int most)
    {
        for (var size = 82f; ; size -= 6)
        {
            using var font = new SKFont(Strong, size);
            var lines = new List<string> { "" };
            foreach (var word in text.Split(' ', StringSplitOptions.RemoveEmptyEntries))
            {
                var line = $"{lines[^1]} {word}".Trim();
                if (lines[^1].Length > 0 && font.MeasureText(line) - line.Length * size * Tight > width) lines.Add(word);
                else lines[^1] = line;
            }
            if (lines.Count <= most || size <= 40) return (size, [.. lines.Take(6)]);
        }
    }
}
