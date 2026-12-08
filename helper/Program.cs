using System.ComponentModel;
using System.Security.Principal;
using System.Text.Json;

internal static class Program
{
    private const int Busy = 2;
    private static readonly string[] FastCopyArguments = ["/job=musicのNASバックアップ", "/no_ui"];

    public static int Main(string[] args)
    {
        bool recover = args is ["recover"];
        Guid runId = default;
        if (!recover && (args is not ["run", _] || !Guid.TryParse(args[1], out runId))) return 64;

        try
        {
            string? localAppData = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(localAppData) || !Path.IsPathFullyQualified(localAppData)) return 1;
            using var identity = WindowsIdentity.GetCurrent();
            string sid = identity.User?.Value ?? throw new InvalidOperationException();
            using var mutex = new Mutex(false, $@"Global\MusicNasBackup-{sid}");
            if (!TryAcquire(mutex)) return Busy;
            try
            {
                var store = new StateStore(Path.Combine(localAppData, "MusicNasBackup"));
                var previous = store.Read();
                if (previous is { Phase: "preparing" or "running" })
                {
                    if (previous is { ProcessId: int pid, ProcessCreatedFileTime: long created }
                        && WindowsJobProcess.MatchesRunningProcess(pid, created)) return Busy;
                    Finish(store, previous, null, "interrupted");
                }
                if (recover) return 0;
                if (previous is { Phase: "success", FinishedAt: DateTimeOffset finished }
                    && DateTimeOffset.UtcNow < finished.AddSeconds(5)) return Busy;
                return Run(store, runId);
            }
            finally
            {
                mutex.ReleaseMutex();
            }
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or JsonException
            or Win32Exception or InvalidOperationException or ArgumentException)
        {
            Console.Error.WriteLine("helper-state");
            return 1;
        }
    }

    private static bool TryAcquire(Mutex mutex)
    {
        try { return mutex.WaitOne(0); }
        catch (AbandonedMutexException) { return true; }
    }

    private static int Run(StateStore store, Guid runId)
    {
        var state = new JobState(runId, "preparing");
        store.Write(state);
        string? failure = null;
        int? exitCode = null;
        try
        {
            var config = store.ReadConfig();
            if (config?.FcpPath is not { Length: > 0 } executable || !Path.IsPathFullyQualified(executable)
                || !string.Equals(Path.GetFileName(executable), "fcp.exe", StringComparison.OrdinalIgnoreCase)
                || !File.Exists(executable)) return Finish(store, state, null, "configuration");

            var progress = ProgressOutput.TryCreate(config.ProgressPattern);
            using var process = WindowsJobProcess.Create(executable, FastCopyArguments, progress is not null);
            state = state with { ProcessId = process.Pid, ProcessCreatedFileTime = process.CreatedFileTime };
            store.Write(state);
            process.Start();
            state = state with { Phase = "running", StartedAt = DateTimeOffset.UtcNow };
            store.Write(state);
            if (progress is not null && process.OpenOutput() is { } output)
                _ = progress.ReadAsync(output);

            while (!process.Wait(1_000))
                store.Write(state with { ProgressPercent = progress?.Latest });
            exitCode = process.ExitCode();
            if (exitCode != 0) failure = "fastcopy-exit";
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or JsonException or Win32Exception)
        {
            failure = error is JsonException ? "configuration" : state.StartedAt is null ? "start-failed" : "interrupted";
        }
        return Finish(store, state, exitCode, failure);
    }

    private static int Finish(StateStore store, JobState state, int? exitCode, string? failure)
    {
        var final = state with
        {
            Phase = failure is null ? "success" : "failure",
            FinishedAt = DateTimeOffset.UtcNow,
            ProgressPercent = null,
            ExitCode = exitCode,
            FailureKind = failure,
        };
        store.Write(final);
        store.Log(final);
        return failure is null ? 0 : 1;
    }
}
