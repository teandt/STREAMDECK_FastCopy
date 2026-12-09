using System.Text.Json;

internal sealed record JobState(Guid RunId, string Phase, string JobId)
{
    public DateTimeOffset UpdatedAt { get; init; }
    public DateTimeOffset? StartedAt { get; init; }
    public DateTimeOffset? FinishedAt { get; init; }
    public int? ProcessId { get; init; }
    public long? ProcessCreatedFileTime { get; init; }
    public double? ProgressPercent { get; init; }
    public int? ExitCode { get; init; }
    public string? FailureKind { get; init; }
}

internal sealed class StateStore
{
    internal static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly string runtimeDirectory;
    private readonly string directory;
    private readonly string statusPath;

    public StateStore(string runtimeDirectory, string jobKey)
    {
        this.runtimeDirectory = runtimeDirectory;
        directory = Path.Combine(runtimeDirectory, "jobs", jobKey);
        Directory.CreateDirectory(directory);
        statusPath = Path.Combine(directory, "status.json");
    }

    public JobState? Read() => ReadJson<JobState>(statusPath);

    public string? CreateFastCopyLogPath(Guid runId)
    {
        string logDirectory = Path.Combine(runtimeDirectory, "fastcopy");
        string path = Path.Combine(logDirectory, $"{runId:N}-{Guid.NewGuid():N}.log");
        // FastCopy truncates its output path at MAX_PATH.
        if (path.Length >= 260) return null;
        try
        {
            Directory.CreateDirectory(logDirectory);
            return path;
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    public static T? ReadJson<T>(string path)
    {
        try
        {
            using var stream = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            return JsonSerializer.Deserialize<T>(stream, Json);
        }
        catch (Exception error) when (error is FileNotFoundException or DirectoryNotFoundException) { return default; }
    }

    public void Write(JobState state)
    {
        string temporary = statusPath + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllText(temporary, JsonSerializer.Serialize(state with { UpdatedAt = DateTimeOffset.UtcNow }, Json));
            for (int attempt = 0; ; attempt++)
            {
                try
                {
                    File.Move(temporary, statusPath, overwrite: true);
                    return;
                }
                catch (IOException) when (attempt < 5)
                {
                    Thread.Sleep(25);
                }
            }
        }
        finally
        {
            File.Delete(temporary);
        }
    }

    public void Log(JobState state)
    {
        try
        {
            File.AppendAllText(Path.Combine(directory, "run-log.jsonl"), JsonSerializer.Serialize(new
            {
                state.RunId,
                state.JobId,
                Time = state.FinishedAt,
                state.ExitCode,
                state.FailureKind,
            }, Json) + Environment.NewLine);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            Console.Error.WriteLine("run-log");
        }
    }
}
