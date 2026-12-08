using System.Globalization;
using System.Text;

internal static class FastCopySettings
{
    private const string IniFileName = "FastCopy2.ini";

    public static IReadOnlyList<string>? ReadJobNames(string? executable)
    {
        if (string.IsNullOrWhiteSpace(executable) || !Path.IsPathFullyQualified(executable)) return null;
        string? directory = Path.GetDirectoryName(Path.GetFullPath(executable));
        if (directory is null) return null;

        // FastCopy uses the roaming profile for installations under Program Files.
        if (IsUnderProgramFiles(directory))
        {
            string roaming = Environment.GetEnvironmentVariable("APPDATA")
                ?? Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            if (!Path.IsPathFullyQualified(roaming)) return null;
            directory = Path.Combine(roaming, "FastCopy");
        }

        try
        {
            using var stream = File.Open(Path.Combine(directory, IniFileName), FileMode.Open,
                FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var reader = new StreamReader(stream, new UTF8Encoding(false, true), detectEncodingFromByteOrderMarks: true);
            return ReadTitles(reader);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or DecoderFallbackException)
        {
            // An older installation or temporarily unavailable settings can still use configured jobs.
            return null;
        }
    }

    private static bool IsUnderProgramFiles(string directory)
    {
        string[] roots = [
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
        ];
        string path = Path.TrimEndingDirectorySeparator(directory) + Path.DirectorySeparatorChar;
        return roots.Any(root => root.Length != 0 && path.StartsWith(
            Path.TrimEndingDirectorySeparator(root) + Path.DirectorySeparatorChar,
            StringComparison.OrdinalIgnoreCase));
    }

    private static IReadOnlyList<string> ReadTitles(TextReader reader)
    {
        var titles = new Dictionary<int, string>();
        int? jobIndex = null;
        while (reader.ReadLine() is { } rawLine)
        {
            ReadOnlySpan<char> line = rawLine.AsSpan().Trim();
            if (line.IsEmpty || line[0] is ';' or '#') continue;

            if (line[0] == '[')
            {
                jobIndex = null;
                int close = line.IndexOf(']');
                if (close < 0) continue;
                var section = line[1..close].Trim();
                if (section.StartsWith("job_", StringComparison.OrdinalIgnoreCase)
                    && int.TryParse(section[4..], NumberStyles.None, CultureInfo.InvariantCulture, out int index))
                    jobIndex = index;
                continue;
            }

            if (jobIndex is not int current) continue;
            int equals = line.IndexOf('=');
            if (equals < 0 || !line[..equals].Trim().Equals("title", StringComparison.OrdinalIgnoreCase)) continue;
            var title = line[(equals + 1)..].Trim();
            if (title.Length >= 2 && title[0] == '"' && title[^1] == '"') title = title[1..^1];
            if (!title.IsEmpty && !title.IsWhiteSpace() && !title.Contains('\0'))
                titles.TryAdd(current, title.ToString());
        }

        // FastCopy reads the consecutively numbered job sections starting with job_0.
        var registered = new List<string>();
        for (int index = 0; titles.TryGetValue(index, out var title); index++) registered.Add(title);
        return registered;
    }
}
