using System.Collections.Concurrent;
using SkiaSharp;

namespace Site;

/// <summary>Share images: the title next to the sky over Pretoria at the moment that matters.</summary>
public sealed class ShareImage(SiteOptions site)
{
    static SKTypeface Face(string file) => SKTypeface.FromFile(Path.Combine(AppContext.BaseDirectory, "Assets/fonts", file));
    static readonly SKTypeface Display = Face("Fraunces-SemiBold.ttf"), Text = Face("PlexSans-Regular.ttf"), Strong = Face("PlexSans-Medium.ttf");
    static readonly SKColor[] StarColours = [new(0xCF, 0xE0, 0xF5), new(0xF4, 0xEE, 0xE0), new(0xE9, 0xC2, 0x7C)];

    readonly ConcurrentDictionary<(string, long), byte[]> _made = new();

    public byte[] Make(string title, DateTimeOffset at)
    {
        if (_made.Count > 200) _made.Clear();
        return _made.GetOrAdd((title, at.ToUnixTimeSeconds() / 60), _ => Draw(title, at));
    }

    byte[] Draw(string title, DateTimeOffset at)
    {
        using var surface = SKSurface.Create(new SKImageInfo(1200, 630));
        var c = surface.Canvas;
        using var paint = new SKPaint { IsAntialias = true };
        void Fill(uint rgb) { paint.Style = SKPaintStyle.Fill; paint.Color = new SKColor(0xFF000000 | rgb); }
        void Stroke(uint rgb, float width) { paint.Style = SKPaintStyle.Stroke; paint.StrokeWidth = width; paint.Color = new SKColor(0xFF000000 | rgb); }

        c.Clear(new SKColor(0xFF0E1621));
        var chart = Sky.At(at, 4.6);
        c.Save();
        c.Translate(905, 315);
        c.Scale(2.62f);
        Fill(0x0A111A);
        c.DrawCircle(0, 0, 98, paint);
        Stroke(0x3A4A60, 0.8f);
        c.DrawCircle(0, 0, 98, paint);
        Stroke(0x54708F, 0.45f);
        foreach (var (x1, y1, x2, y2) in chart.Lines) c.DrawLine((float)x1, (float)y1, (float)x2, (float)y2, paint);
        paint.Style = SKPaintStyle.Fill;
        void Dot(Sky.Dot d, SKColor colour) { paint.Color = colour; c.DrawCircle((float)d.X, (float)d.Y, (float)d.R, paint); }
        foreach (var s in chart.Stars) Dot(s, StarColours[s.Tint]);
        foreach (var p in chart.Planets) Dot(p, StarColours[2]);
        if (chart.Moon is { } moon) Dot(moon, StarColours[1]);
        if (chart.Sun is { } sun) { Stroke(0xE9C27C, 1.2f); c.DrawCircle((float)sun.X, (float)sun.Y, (float)sun.R, paint); }
        c.Restore();

        var (size, lines) = Fit(title, 555, 4);
        using var display = new SKFont(Display, size);
        var step = size * 1.08f;
        var top = 292 - (lines.Count - 1) * step / 2 + size * 0.3f;
        Fill(0xD9B871);
        for (var i = 0; i < lines.Count; i++) c.DrawText(lines[i], 64, top + i * step, SKTextAlign.Left, display, paint);
        using var strong = new SKFont(Strong, 26);
        Fill(0xE6ECF4);
        c.DrawText(site.Uri.Authority, 64, 556, SKTextAlign.Left, strong, paint);
        using var small = new SKFont(Text, 21);
        Fill(0x97A6BA);
        c.DrawText($"Sky over Pretoria, {Dates.Long(at)}, {Dates.Clock(at)}", 64, 590, SKTextAlign.Left, small, paint);

        using var image = surface.Snapshot();
        using var png = image.Encode(SKEncodedImageFormat.Png, 90);
        return png.ToArray();
    }

    static (float Size, List<string> Lines) Fit(string text, float width, int most)
    {
        for (var size = 76f; ; size -= 6)
        {
            using var font = new SKFont(Display, size);
            var lines = new List<string> { "" };
            foreach (var word in text.Split(' ', StringSplitOptions.RemoveEmptyEntries))
            {
                var line = $"{lines[^1]} {word}".Trim();
                if (lines[^1].Length > 0 && font.MeasureText(line) > width) lines.Add(word);
                else lines[^1] = line;
            }
            if (lines.Count <= most || size <= 40) return (size, [.. lines.Take(6)]);
        }
    }
}
