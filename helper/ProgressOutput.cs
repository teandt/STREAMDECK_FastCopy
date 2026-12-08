using System.Globalization;
using System.Text.RegularExpressions;

internal sealed class ProgressOutput
{
    private sealed record Sample(double? Percent, long Time);
    private const int FreshForMilliseconds = 5_000;
    private readonly Regex pattern;
    private volatile Sample? latest;

    private ProgressOutput(Regex pattern) => this.pattern = pattern;

    public double? Latest => latest is { } sample && Environment.TickCount64 - sample.Time < FreshForMilliseconds
        ? sample.Percent
        : null;

    public static ProgressOutput? TryCreate(string? expression)
    {
        if (string.IsNullOrWhiteSpace(expression)) return null;
        try
        {
            var regex = new Regex(expression, RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));
            string[] groups = regex.GetGroupNames();
            return groups.Contains("percent") || (groups.Contains("processed") && groups.Contains("total"))
                ? new ProgressOutput(regex)
                : null;
        }
        catch (ArgumentException) { return null; }
    }

    public async Task ReadAsync(Stream output)
    {
        using var reader = new StreamReader(output);
        try
        {
            while (await reader.ReadLineAsync().ConfigureAwait(false) is { } line)
            {
                try
                {
                    var match = pattern.Match(line);
                    if (match.Success) latest = new Sample(GetPercent(match), Environment.TickCount64);
                }
                catch (RegexMatchTimeoutException)
                {
                    latest = null;
                }
            }
        }
        catch (Exception error) when (error is IOException or ObjectDisposedException)
        {
            // Progress is optional; process exit still determines the backup result.
        }
        finally
        {
            latest = null;
        }
    }

    private static double? GetPercent(Match match)
    {
        double Parse(string name) => double.TryParse(match.Groups[name].Value, NumberStyles.Float,
            CultureInfo.InvariantCulture, out double value) ? value : double.NaN;

        double total = Parse("total");
        double percent = match.Groups["percent"].Success ? Parse("percent")
            : double.IsFinite(total) && total > 0 ? Parse("processed") / total * 100
            : double.NaN;
        return double.IsFinite(percent) && percent is >= 0 and <= 100 ? percent : null;
    }
}
