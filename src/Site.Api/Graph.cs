using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Site;

/// <summary>
/// Draws the numbers in a ```graph block of a post. Everything is placed in percentages, so text keeps its size on a phone.
/// The numbers themselves always come along as a table: for screen readers, search engines and feeds.
/// </summary>
public static partial class Graph
{
    public static readonly string[] Kinds = ["line", "bars", "points", "table"];
    const int MostSeries = 4, MostRows = 500, MostBars = 60;
    sealed class Bad(string why) : Exception(why);
    sealed record Data(string Title, string Unit, string Note, string[] Head, List<string[]> Rows);

    [GeneratedRegex(@"^\s*(title|unit|note):\s*(.*?)\s*$", RegexOptions.IgnoreCase)] private static partial Regex Setting { get; }
    [GeneratedRegex(@"[\sR$€£%]")] private static partial Regex Dressing { get; }
    [GeneratedRegex(@"\d,(\d{1,2}|\d{4,})$")] private static partial Regex DecimalComma { get; }
    [GeneratedRegex(@"<!--plot-->.*?<!--/plot-->", RegexOptions.Singleline)] private static partial Regex Plot { get; }

    /// <summary>What feed readers get: they drop styles, so only the numbers are left.</summary>
    public static string NumbersOnly(string html) => Plot.Replace(html, "");

    public static (string Html, string? Problem) Draw(string kind, string text)
    {
        try
        {
            if (!Kinds.Contains(kind)) throw new Bad($"write one of these after \"graph\": {string.Join(", ", Kinds)}");
            var data = Read(text);
            var plot = kind switch { "line" => Line(data), "bars" => Bars(data), "points" => Points(data), _ => "" };
            var table = Table(data);
            return ($"""
                <figure class="graph graph--{kind}">{(data.Title.Length > 0 ? $"<figcaption>{Esc(data.Title)}</figcaption>" : "")}
                {(kind == "table" ? table : $"<!--plot--><div class=\"graph__draw\" aria-hidden=\"true\">{plot}</div><!--/plot-->\n<details><summary>Show the numbers</summary>{table}</details>")}
                {(data.Note.Length > 0 ? $"<p class=\"graph__note\">{Esc(data.Note)}</p>" : "")}</figure>
                """, null);
        }
        catch (Bad e)
        {
            return ($"<div class=\"graph graph--bad\"><p>This graph cannot be drawn yet: {Esc(e.Message)}.</p><pre>{Esc(text)}</pre></div>", e.Message);
        }
    }

    // ---- reading

    static Data Read(string text)
    {
        var set = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var lines = new List<string>();
        foreach (var line in text.Split('\n').Select(l => l.TrimEnd('\r')).Where(l => l.Trim().Length > 0))
            if (lines.Count == 0 && Setting.Match(line) is { Success: true } m) set[m.Groups[1].Value] = m.Groups[2].Value; else lines.Add(line);
        if (lines.Count < 2) throw new Bad("it needs a first row with names and at least one row with numbers");
        if (lines.Count > MostRows + 1) throw new Bad($"it can have at most {MostRows} rows");
        // A spreadsheet pastes tabs. A South African CSV has semicolons, because the comma is in the numbers.
        var by = lines.Any(l => l.Contains('\t')) ? '\t' : lines[0].Contains(';') ? ';' : ',';
        var rows = lines.Select(l => Cells(l, by)).ToList();
        var head = rows[0];
        if (head.Length < 2) throw new Bad("it needs at least two columns, with a comma or a tab between them");
        for (var i = 1; i < rows.Count; i++)
        {
            if (rows[i].Length > head.Length) throw new Bad($"row {i + 1} has {rows[i].Length} values and the first row has {head.Length}. Put quotes around text or a number with a comma in it");
            if (rows[i].Length < head.Length) rows[i] = [.. rows[i], .. Enumerable.Repeat("", head.Length - rows[i].Length)];
        }
        return new(set.GetValueOrDefault("title", ""), set.GetValueOrDefault("unit", ""), set.GetValueOrDefault("note", ""), head, rows[1..]);
    }

    static string[] Cells(string line, char by)
    {
        var cells = new List<string>();
        var cell = new StringBuilder();
        var quoted = false;
        for (var i = 0; i < line.Length; i++)
        {
            var c = line[i];
            if (c == '"' && quoted && i + 1 < line.Length && line[i + 1] == '"') { cell.Append('"'); i++; }
            else if (c == '"' && (quoted || cell.ToString().Trim().Length == 0)) quoted = !quoted;
            else if (c == by && !quoted) { cells.Add(cell.ToString().Trim()); cell.Clear(); }
            else cell.Append(c);
        }
        cells.Add(cell.ToString().Trim());
        return [.. cells];
    }

    static string Bare(string cell) => Dressing.Replace(cell, "").Replace('−', '-');
    static double? Number(string bare, bool comma) =>
        double.TryParse(comma ? bare.Replace(',', '.') : bare.Replace(",", ""), NumberStyles.Float, CultureInfo.InvariantCulture, out var v) && double.IsFinite(v) ? v : null;

    /// <summary>The columns from the given one on, as numbers. An empty cell or a dash means: not known.</summary>
    static List<double?[]> Numbers(Data d, int from)
    {
        var bare = d.Rows.Select(r => r[from..].Select(Bare).ToArray()).ToList();
        // "1,5" anywhere means commas are decimals everywhere; otherwise "1,500" is fifteen hundred.
        var comma = bare.Any(r => r.Any(DecimalComma.IsMatch));
        var all = bare.Select((r, i) => r.Select((c, k) => c is "" or "-" or "–" ? (double?)null : Number(c, comma) ?? throw new Bad($"\"{d.Rows[i][from + k]}\" in row {i + 2} is not a number")).ToArray()).ToList();
        return all.Any(r => r.Any(v => v is not null)) ? all : throw new Bad("there are no numbers in it");
    }

    static void FewSeries(Data d, int series)
    {
        if (series > MostSeries) throw new Bad($"it can show at most {MostSeries} columns of numbers, and this has {series}. Split it over two graphs");
        if (d.Head[1..].Take(series).Any(h => h.Length == 0)) throw new Bad("every column of numbers needs a name in the first row");
    }

    // ---- numbers as text

    static readonly NumberFormatInfo Spaced = new() { NumberGroupSeparator = "\u00a0", NumberDecimalSeparator = ".", NegativeSign = "−" };
    static string Plain(double v) => v.ToString(Math.Abs(v) >= 1000 ? "#,0.##" : "0.####", Spaced);
    static string Dress(string number, string unit) => unit switch
    {
        "" => number,
        "%" => number + "%",
        "R" or "$" or "€" or "£" => number.StartsWith('−') ? $"−{unit}{number[1..]}" : unit + number,
        _ => $"{number}\u00a0{unit}",
    };
    static string Show(double v, string unit) => Dress(Plain(v), unit);
    /// <summary>Longer units are named once above the graph instead of at every line.</summary>
    static string Tick(double v, string unit)
    {
        var (n, s) = Math.Abs(v) >= 1e9 ? (v / 1e9, "bn") : Math.Abs(v) >= 1e6 ? (v / 1e6, "m") : Math.Abs(v) >= 1e4 ? (v / 1e3, "k") : (v, "");
        return Dress(Plain(n) + s, unit is "%" or "R" or "$" or "€" or "£" ? unit : "");
    }
    static string Named(string name, string unit) => unit is "" or "%" or "R" or "$" or "€" or "£" ? name : name.Length > 0 ? $"{name}, in {unit}" : $"In {unit}";

    static string Esc(string s) => WebUtility.HtmlEncode(s);
    static string P(double v) => Math.Round(v, 2).ToString(CultureInfo.InvariantCulture);

    // ---- drawing

    /// <summary>Round values from below the lowest number to above the highest.</summary>
    static double[] Ticks(double low, double high)
    {
        if (high <= low) (low, high) = low == 0 ? (0, 1) : (Math.Min(0, low), Math.Max(0, high));
        double raw = (high - low) / 4, size = Math.Pow(10, Math.Floor(Math.Log10(raw))), step = size * (raw / size) switch { <= 1 => 1, <= 2 => 2, <= 2.5 => 2.5, <= 5 => 5, _ => 10 };
        double from = Math.Floor(low / step + 1e-9), to = Math.Ceiling(high / step - 1e-9);
        return [.. Enumerable.Range(0, (int)(to - from) + 1).Select(i => Math.Round((from + i) * step, 10))];
    }

    static string Key(IEnumerable<string> names) => $"<ul class=\"graph__key\">{string.Concat(names.Select((n, i) => $"<li><i class=\"s{i + 1}\"></i>{Esc(n)}</li>"))}</ul>";

    static string YAxis(double[] ticks, string unit) => string.Concat(ticks.Select((t, i) =>
        $"<span class=\"graph__y{(t == 0 || i == 0 ? " is-base" : "")}\" style=\"bottom:{P(100.0 * i / (ticks.Length - 1))}%\"><b>{Esc(Tick(t, unit))}</b></span>"));
    static int YWidth(double[] ticks, string unit) => ticks.Max(t => Tick(t, unit).Length);

    /// <summary>As many labels as fit: some only where there is room for them.</summary>
    static string XAxis(IReadOnlyList<(double At, string Name)> labels)
    {
        var longest = labels.Max(l => l.Name.Length) + 2;
        var html = new StringBuilder();
        double wide = -999, narrow = -999;
        foreach (var (at, name) in labels)
        {
            if (at - wide < longest * 100.0 / 78) continue;
            wide = at;
            var always = at - narrow >= longest * 100.0 / 36;
            if (always) narrow = at;
            html.Append($"<span class=\"graph__x{(always ? "" : " is-extra")}{(at > 94 ? " is-last" : "")}\" style=\"left:{P(at)}%\">{Esc(name)}</span>");
        }
        return html.ToString();
    }

    /// <summary>Dates and numbers stand as far apart as they are; anything else is spread evenly.</summary>
    static (double[] At, string[] Names) Places(List<string[]> rows)
    {
        var names = rows.Select(r => r[0]).ToArray();
        string[] days = ["yyyy-MM-dd", "yyyy/MM/dd"], months = ["yyyy-MM", "yyyy/MM"];
        DateTime? Date(string s, string[] f) => DateTime.TryParseExact(s, f, CultureInfo.InvariantCulture, DateTimeStyles.None, out var t) ? t : null;
        double?[] at = [.. names.Select(n => (double?)(Date(n, days) ?? Date(n, months))?.Ticks / TimeSpan.TicksPerDay)];
        if (at.All(a => a is not null)) names = [.. names.Select(n => Date(n, days)?.ToString("d MMM yyyy", CultureInfo.InvariantCulture) ?? Date(n, months)!.Value.ToString("MMM yyyy", CultureInfo.InvariantCulture))];
        else at = [.. names.Select(n => double.TryParse(n, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) && double.IsFinite(v) ? v : (double?)null)];
        var ordered = at.All(a => a is not null) && at.Zip(at.Skip(1)).All(p => p.First < p.Second);
        return ([.. at.Select((a, i) => rows.Count == 1 ? 50 : ordered ? (a!.Value - at[0]!.Value) / (at[^1]!.Value - at[0]!.Value) * 100 : 100.0 * i / (rows.Count - 1))], names);
    }

    static string Line(Data d)
    {
        var values = Numbers(d, 1);
        var series = d.Head.Length - 1;
        FewSeries(d, series);
        var known = values.SelectMany(r => r).OfType<double>().ToList();
        double low = known.Min(), high = known.Max();
        // From zero, unless that would flatten everything against the top.
        var ticks = Ticks(low > 0 && low < high * .6 ? 0 : low, low < 0 && high < 0 && high > low * .6 ? 0 : high);
        double Y(double v) => (v - ticks[0]) / (ticks[^1] - ticks[0]) * 100;
        var (at, names) = Places(d.Rows);

        var paths = new StringBuilder();
        for (var s = 0; s < series; s++)
        {
            var path = new StringBuilder();
            for (var i = 0; i < values.Count; i++)
            {
                if (values[i][s] is not { } v) continue;
                var joins = i > 0 && values[i - 1][s] is not null;
                path.Append($"{(joins ? 'L' : 'M')}{P(at[i])} {P(100 - Y(v))}");
                // A lone value between two gaps is a dot.
                if (!joins && (i + 1 == values.Count || values[i + 1][s] is null)) path.Append("h0");
            }
            paths.Append($"<path class=\"s{s + 1}\" d=\"{path}\"/>");
        }

        // Names at the end of the lines, pushed apart where lines end close together.
        var ends = Enumerable.Range(0, series).Select(s => (Name: d.Head[s + 1], At: values.Select(r => r[s]).LastOrDefault(v => v is not null) is { } v ? Y(v) : 0)).OrderBy(e => e.At).ToArray();
        const double apart = 8;
        for (var i = 1; i < ends.Length; i++) ends[i].At = Math.Max(ends[i].At, ends[i - 1].At + apart);
        for (var (i, top) = (ends.Length - 1, 100.0); i >= 0; i--, top -= apart) ends[i].At = Math.Min(ends[i].At, top);
        var many = series > 1;
        var points = JsonSerializer.Serialize(values.Select((r, i) => new object[] { Math.Round(at[i], 2), r.Select(v => v is { } x ? Math.Round(Y(x), 2) : (double?)null) }));
        var axis = Named(many ? "" : d.Head[1], d.Unit);
        return $"{(many ? Key(d.Head[1..]) : "")}{(axis.Length > 0 ? $"<p class=\"graph__axis\">{Esc(axis)}</p>" : "")}"
            + $"<div class=\"graph__frame\" style=\"--y:{YWidth(ticks, d.Unit)}ch;--end:{(many ? Math.Min(20, ends.Max(e => e.Name.Length) + 1) : 0)}ch\"><div class=\"graph__plot\" data-at=\"{Esc(points)}\">{YAxis(ticks, d.Unit)}"
            + $"<svg viewBox=\"0 0 100 100\" preserveAspectRatio=\"none\">{paths}</svg>{(many ? string.Concat(ends.Select(e => $"<span class=\"graph__end\" style=\"bottom:{P(e.At)}%\">{Esc(e.Name)}</span>")) : "")}"
            + $"{XAxis([.. at.Zip(names)])}</div></div>";
    }

    static string Bars(Data d)
    {
        var values = Numbers(d, 1);
        var series = d.Head.Length - 1;
        FewSeries(d, series);
        if (values.Count > MostBars) throw new Bad($"it can have at most {MostBars} rows of bars. A line suits this many better");
        var known = values.SelectMany(r => r).OfType<double>().ToList();
        double low = Math.Min(0, known.Min()), high = Math.Max(0, known.Max()), span = high > low ? high - low : 1;
        var axis = series > 1 ? "" : d.Head[1];
        var html = new StringBuilder(series > 1 ? Key(d.Head[1..]) : "");
        if (axis.Length > 0) html.Append($"<p class=\"graph__axis\">{Esc(axis)}</p>");
        html.Append($"<div class=\"graph__bars\" style=\"--v:{known.Max(v => Show(v, d.Unit).Length) + 1}ch\">");
        for (var i = 0; i < values.Count; i++)
        {
            html.Append($"<span class=\"graph__name\">{Esc(d.Rows[i][0])}</span><span class=\"graph__group\">");
            for (var s = 0; s < series; s++)
                html.Append(values[i][s] is { } v
                    ? $"<span class=\"graph__bar\"><i class=\"s{s + 1}\" style=\"margin-left:{P((Math.Min(0, v) - low) / span * 100)}%;width:{P(Math.Abs(v) / span * 100)}%\"></i><b>{Esc(Show(v, d.Unit))}</b></span>"
                    : "<span class=\"graph__bar\"><b>Not known</b></span>");
            html.Append("</span>");
        }
        return html.Append("</div>").ToString();
    }

    static string Points(Data d)
    {
        // Two columns are across and up; three have a name in front.
        if (d.Head.Length > 3) throw new Bad("points need two columns of numbers, with a column of names in front if you like");
        var first = d.Head.Length - 2;
        var values = Numbers(d, first);
        if (values.FindIndex(r => r.Any(v => v is null)) is >= 0 and var gap) throw new Bad($"row {gap + 2} misses a number");
        double[] Range(int k) { double low = values.Min(r => r[k]!.Value), high = values.Max(r => r[k]!.Value); return Ticks(low > 0 && low < high * .4 ? 0 : low, high); }
        double[] across = Range(0), up = Range(1);
        double At(double v, double[] t) => (v - t[0]) / (t[^1] - t[0]) * 100;
        var spots = values.Select(r => (X: Math.Round(At(r[0]!.Value, across), 2), Y: Math.Round(At(r[1]!.Value, up), 2))).ToList();
        return $"<p class=\"graph__axis\">{Esc(Named(d.Head[first + 1], d.Unit))}</p>"
            + $"<div class=\"graph__frame\" style=\"--y:{YWidth(up, d.Unit)}ch;--end:0ch\"><div class=\"graph__plot\" data-near data-at=\"{Esc(JsonSerializer.Serialize(spots.Select(s => new object[] { s.X, new[] { s.Y } })))}\">{YAxis(up, d.Unit)}"
            + $"{string.Concat(spots.Select(s => $"<i class=\"graph__dot\" style=\"left:{P(s.X)}%;bottom:{P(s.Y)}%\"></i>"))}"
            + $"{XAxis([.. across.Select(t => (At(t, across), Tick(t, "")))])}</div></div><p class=\"graph__axis graph__axis--x\">{Esc(d.Head[first])}</p>";
    }

    static string Table(Data d)
    {
        // Lined up on the right wherever a whole column is numbers.
        var number = d.Head.Select((_, k) => k > 0 && d.Rows.All(r => r[k].Length == 0 || Bare(r[k]) is "-" or "–" || Number(Bare(r[k]), false) is not null)).ToArray();
        string Class(int k) => number[k] ? " class=\"num\"" : "";
        return $"<table><thead><tr>{string.Concat(d.Head.Select((h, k) => $"<th scope=\"col\"{Class(k)}>{Esc(h)}</th>"))}</tr></thead>"
            + $"<tbody>{string.Concat(d.Rows.Select(r => $"<tr>{string.Concat(r.Select((c, k) => k == 0 ? $"<th scope=\"row\">{Esc(c)}</th>" : $"<td{Class(k)}>{Esc(c)}</td>"))}</tr>"))}</tbody></table>";
    }
}
