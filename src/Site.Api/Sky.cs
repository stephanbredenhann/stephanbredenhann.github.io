using System.Globalization;
using System.Text;
using System.Text.Json;

namespace Site;

/// <summary>
/// Where things are in the sky over Pretoria, drawn as a round chart: north up, east left, horizon on the rim, like a
/// printed planisphere. Every post gets the chart of its publish minute. The homepage does the same sums in the
/// browser (src/Site.Web/src/sky/astro.ts); both are tested against NASA JPL Horizons.
/// </summary>
public static class Sky
{
    public readonly record struct V(double X, double Y, double Z);
    public readonly record struct Dot(double X, double Y, double R, int Tint);
    public sealed record Chart(List<(double X1, double Y1, double X2, double Y2)> Lines, List<Dot> Stars, List<Dot> Planets, Dot? Moon, Dot? Sun);

    const double D = Math.PI / 180, Lat = -25.7479, Lon = 28.2293, Obliquity = 23.43928 * D;

    static readonly (V At, double Mag, int Tint)[] Stars;
    static readonly V[][] Figures;

    static Sky()
    {
        using var json = JsonDocument.Parse(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "Assets/sky.json")));
        var s = json.RootElement.GetProperty("stars").Deserialize<int[]>()!;
        // Colour index: blue-white, yellowish, orange.
        Stars = [.. s.Chunk(4).Select(q => (Equatorial(q[0] / 100.0, q[1] / 100.0), q[2] / 100.0, q[3] < 30 ? 0 : q[3] < 95 ? 1 : 2))];
        Figures = [.. json.RootElement.GetProperty("constellations").EnumerateArray().SelectMany(c => c[2].Deserialize<int[][]>()!)
            .Select(line => line.Chunk(2).Select(p => Equatorial(p[0] / 100.0, p[1] / 100.0)).ToArray())];
    }

    static double Days(DateTimeOffset t) => t.ToUnixTimeMilliseconds() / 86400000.0 - 10957.5;
    static double SiderealTime(DateTimeOffset t) => (280.46061837 + 360.98564736629 * Days(t) + Lon) % 360 * D;
    static V Equatorial(double ra, double dec) => new(Math.Cos(dec * D) * Math.Cos(ra * D), Math.Cos(dec * D) * Math.Sin(ra * D), Math.Sin(dec * D));

    /// <summary>East, north and up.</summary>
    static V Horizontal(V v, double lst)
    {
        var (s, c) = Math.SinCos(lst);
        var (hx, hy) = (v.X * c + v.Y * s, v.X * s - v.Y * c);
        var (sl, cl) = Math.SinCos(Lat * D);
        return new(-hy, cl * v.Z - sl * hx, sl * v.Z + cl * hx);
    }

    public static (double Altitude, double Azimuth) AltAz(V v, DateTimeOffset t)
    {
        var h = Horizontal(v, SiderealTime(t));
        return (Math.Asin(h.Z) / D, (Math.Atan2(h.X, h.Y) / D + 360) % 360);
    }

    // Approximate Keplerian elements, valid 1800 to 2050 (Standish, JPL): a, e, I, L, longitude of perihelion, node; then
    // rates per century.
    static readonly Dictionary<string, double[]> Orbits = new()
    {
        ["Mercury"] = [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593, 0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
        ["Venus"] = [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, 0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418],
        ["Earth"] = [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0, 0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0],
        ["Mars"] = [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
        ["Jupiter"] = [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
        ["Saturn"] = [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, -0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
    };

    static V Heliocentric(string name, double centuries)
    {
        var p = Orbits[name];
        double At(int i) => p[i] + p[i + 6] * centuries;
        var (a, e, i, l, peri, node) = (At(0), At(1), At(2) * D, At(3), At(4), At(5));
        var m = (l - peri) % 360 * D;
        var ea = m + e * Math.Sin(m);
        for (var k = 0; k < 6; k++) ea -= (ea - e * Math.Sin(ea) - m) / (1 - e * Math.Cos(ea));
        var (x, y) = (a * (Math.Cos(ea) - e), a * Math.Sqrt(1 - e * e) * Math.Sin(ea));
        var (sw, cw) = Math.SinCos((peri - node) * D);
        var (so, co) = Math.SinCos(node * D);
        var (si, ci) = Math.SinCos(i);
        return new((cw * co - sw * so * ci) * x + (-sw * co - cw * so * ci) * y, (cw * so + sw * co * ci) * x + (-sw * so + cw * co * ci) * y, sw * si * x + cw * si * y);
    }

    static V FromEcliptic(V v)
    {
        var r = Math.Sqrt(v.X * v.X + v.Y * v.Y + v.Z * v.Z);
        var (s, c) = Math.SinCos(Obliquity);
        return new(v.X / r, (v.Y * c - v.Z * s) / r, (v.Y * s + v.Z * c) / r);
    }

    public static V Sun(DateTimeOffset t)
    {
        var e = Heliocentric("Earth", Days(t) / 36525);
        return FromEcliptic(new(-e.X, -e.Y, -e.Z));
    }

    public static V Planet(string name, DateTimeOffset t)
    {
        var T = Days(t) / 36525;
        var (p, e) = (Heliocentric(name, T), Heliocentric("Earth", T));
        return FromEcliptic(new(p.X - e.X, p.Y - e.Y, p.Z - e.Z));
    }

    /// <summary>Meeus, largest terms only: good to about a fifth of a degree.</summary>
    public static V Moon(DateTimeOffset t)
    {
        var d = Days(t);
        double l = 218.316 + 13.176396 * d, m = (134.963 + 13.064993 * d) * D, f = (93.272 + 13.22935 * d) * D, e = (297.85 + 12.190749 * d) * D, s = (357.529 + 0.98560028 * d) * D;
        var lon = (l + 6.289 * Math.Sin(m) + 1.274 * Math.Sin(2 * e - m) + 0.658 * Math.Sin(2 * e) + 0.214 * Math.Sin(2 * m) - 0.186 * Math.Sin(s) - 0.114 * Math.Sin(2 * f)) * D;
        var lat = (5.128 * Math.Sin(f) + 0.281 * Math.Sin(m + f) + 0.278 * Math.Sin(m - f) + 0.173 * Math.Sin(2 * e - f)) * D;
        return FromEcliptic(new(Math.Cos(lat) * Math.Cos(lon), Math.Cos(lat) * Math.Sin(lon), Math.Sin(lat)));
    }

    /// <summary>Everything above the horizon, in a circle of radius 96 around 0,0.</summary>
    public static Chart At(DateTimeOffset t, double faintest)
    {
        var lst = SiderealTime(t);
        (double X, double Y)? Place(V v)
        {
            var h = Horizontal(v, lst);
            // Stereographic, looking straight up.
            return h.Z > 0 ? (-96 * h.X / (1 + h.Z), -96 * h.Y / (1 + h.Z)) : null;
        }
        Dot? Body(V v, double r) => Place(v) is { } p ? new(p.X, p.Y, r, 2) : null;

        var lines = new List<(double, double, double, double)>();
        foreach (var figure in Figures)
            for (var i = 1; i < figure.Length; i++)
                if (Place(figure[i - 1]) is { } a && Place(figure[i]) is { } b) lines.Add((a.X, a.Y, b.X, b.Y));
        var stars = new List<Dot>();
        foreach (var s in Stars.TakeWhile(s => s.Mag <= faintest)) // brightest first
            if (Place(s.At) is { } p) stars.Add(new(p.X, p.Y, Math.Max(0.24, 1.6 - 0.33 * s.Mag), s.Tint));
        return new(lines, stars, [.. Orbits.Keys.Where(n => n != "Earth").Select(n => Body(Planet(n, t), 1.9)).OfType<Dot>()], Body(Moon(t), 3.6), Body(Sun(t), 4.4));
    }

    /// <summary>The chart as SVG. Colours come from the page's stylesheet, so it follows the theme.</summary>
    public static string Svg(DateTimeOffset t, double faintest, string? label)
    {
        var c = At(t, faintest);
        var svg = new StringBuilder();
        void Add(FormattableString s) => svg.Append(s.ToString(CultureInfo.InvariantCulture));
        svg.Append("<svg class=\"chart\" viewBox=\"-100 -100 200 200\" ").Append(label is null ? "aria-hidden=\"true\">" : $"role=\"img\" aria-label=\"{label}\">").Append("<circle r=\"98\" class=\"chart__rim\"/><path class=\"chart__lines\" d=\"");
        foreach (var (x1, y1, x2, y2) in c.Lines) Add($"M{x1:0.#} {y1:0.#}L{x2:0.#} {y2:0.#}");
        svg.Append("\"/>");
        foreach (var tint in c.Stars.GroupBy(s => s.Tint))
        {
            Add($"<path class=\"chart__star chart__star--{tint.Key}\" d=\"");
            foreach (var s in tint) Add($"M{s.X - s.R:0.##} {s.Y:0.##}a{s.R:0.##} {s.R:0.##} 0 1 0 {2 * s.R:0.##} 0a{s.R:0.##} {s.R:0.##} 0 1 0 {-2 * s.R:0.##} 0");
            svg.Append("\"/>");
        }
        foreach (var (kind, dots) in new[] { ("planet", c.Planets), ("moon", c.Moon is { } m ? [m] : []), ("sun", c.Sun is { } s ? [s] : []) })
            foreach (var d in dots) Add($"<circle class=\"chart__{kind}\" cx=\"{d.X:0.#}\" cy=\"{d.Y:0.#}\" r=\"{d.R}\"/>");
        return svg.Append("</svg>").ToString();
    }
}
