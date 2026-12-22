using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using SkiaSharp;

namespace Site;

/// <summary>Share images: the title, next to the portrait made of characters.</summary>
public sealed class ShareImage(SiteOptions site)
{
    const int Width = 1200, Height = 630;
    const float Tight = .035f;
    static string Asset(string file) => Path.Combine(AppContext.BaseDirectory, "Assets", file);
    static readonly SKTypeface Strong = SKTypeface.FromFile(Asset("fonts/Hanken-SemiBold.ttf")), Text = SKTypeface.FromFile(Asset("fonts/Hanken-Regular.ttf"));
    static readonly Lazy<SKImage> Portrait = new(DrawPortrait);

    readonly ConcurrentDictionary<string, byte[]> _made = new();

    public byte[] Make(string title)
    {
        if (_made.Count > 200) _made.Clear();
        return _made.GetOrAdd(title, Draw);
    }

    byte[] Draw(string title)
    {
        using var surface = SKSurface.Create(new SKImageInfo(Width, Height));
        var c = surface.Canvas;
        using var paint = new SKPaint { IsAntialias = true, Color = new SKColor(0xFFF5F5F7) };
        c.Clear(SKColors.Black);
        c.DrawImage(Portrait.Value, 0, 0, SKSamplingOptions.Default);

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

    /// <summary>The same grid as shapes.ts reads: size, then a tone per cell (0 is empty), then a depth, not needed here.</summary>
    static SKImage DrawPortrait()
    {
        var bytes = File.ReadAllBytes(Asset("face.bin"));
        var head = MemoryMarshal.Cast<byte, ushort>(bytes.AsSpan(0, 10));
        var (cols, rows, narrow) = ((int)head[0], (int)head[1], head[2] / (float)head[3]);
        const float line = 6.4f, middle = 885, above = -28;

        using var surface = SKSurface.Create(new SKImageInfo(Width, Height));
        using var paint = new SKPaint { IsAntialias = true };
        using var mono = SKTypeface.FromFile(Asset("fonts/JetBrainsMono-Bold.ttf"));
        using var font = new SKFont(mono, line * 1.3f);
        // Light to heavy, as this font draws them.
        const string ramp = ".:-=+*/<(){}[]?1s%ae0m#&$@";
        for (var row = 0; row < rows; row++)
        for (var col = 0; col < cols; col++)
        {
            var tone = (bytes[10 + row * cols + col] - 1) / 254f;
            var edge = Math.Min(1, Math.Min(col, cols - 1 - col) / (cols * .16f));
            if (tone * edge < .02f) continue;
            tone *= edge;
            paint.Color = new SKColor(0xF5, 0xF5, 0xF7, (byte)(255 * (.35f + .65f * Math.Min(1, tone * 1.6f))));
            surface.Canvas.DrawText(ramp[Math.Min(ramp.Length - 1, (int)(tone * ramp.Length))].ToString(), middle + (col - cols / 2f) * line * narrow, above + row * line, SKTextAlign.Center, font, paint);
        }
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
