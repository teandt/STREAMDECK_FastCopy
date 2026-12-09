using System.Text.RegularExpressions;

internal static partial class FastCopyResult
{
    private const string JobNamePrefix = "<JobName> ";

    [GeneratedRegex(@"^fcp\(ver[^)]+\) start at ", RegexOptions.CultureInvariant)]
    private static partial Regex StartMarker();

    [GeneratedRegex(@"^Result\s*:\s*\(ErrFiles\s*:\s*(?<files>[0-9]+)\s*/\s*ErrDirs\s*:\s*(?<dirs>[0-9]+)\) at [0-9]{4}/[0-9]{2}/[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}$",
        RegexOptions.CultureInvariant)]
    private static partial Regex EndMarker();

    public static bool? ReadSuccess(string path, string jobName)
    {
        try
        {
            using var stream = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var reader = new StreamReader(stream);
            bool started = false;
            bool matchingJob = false;
            bool aborted = false;
            while (reader.ReadLine() is { } line)
            {
                if (StartMarker().IsMatch(line))
                {
                    // The first report belongs to the CLI invocation. A GUI may be reused later.
                    if (started) return null;
                    started = true;
                }
                else if (started && line.StartsWith(JobNamePrefix, StringComparison.Ordinal))
                {
                    matchingJob = line[JobNamePrefix.Length..].Equals(jobName, StringComparison.OrdinalIgnoreCase);
                }
                else if (matchingJob)
                {
                    aborted |= line.Trim().Equals("Aborted by User", StringComparison.Ordinal);
                    var end = EndMarker().Match(line);
                    if (end.Success)
                        return !aborted && end.Groups["files"].Value == "0" && end.Groups["dirs"].Value == "0";
                }
            }
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            // FastCopy can be starting or writing the file. The exit code remains available on exit.
        }
        return null;
    }
}
