using System.ComponentModel;
using System.Security.Principal;
using System.Text.Json;

internal static class Program
{
    private const int Busy = 2;

    public static int Main(string[] args)
    {
        try
        {
            string? localAppData = Environment.GetEnvironmentVariable("LOCALAPPDATA");
            if (string.IsNullOrEmpty(localAppData) || !Path.IsPathFullyQualified(localAppData)) return 1;
            string directory = Path.Combine(localAppData, "MusicNasBackup");
            if (args is ["catalog"] or ["catalog", "--status"])
            {
                (LocalConfig.Read(directory) ?? new LocalConfig(null, null)).PrintCatalog(args.Length == 2);
                return 0;
            }

            if (args is ["recover", var recoveryKey] && IsJobKey(recoveryKey))
                return WithJobLock(directory, recoveryKey, null);

            if (args is not ["run", var jobId, var key, var runText, ..] || args.Length > 5 || !IsJobKey(key)
                || !Guid.TryParse(runText, out var runId)) return 64;

            var config = LocalConfig.Read(directory);
            // A config edit after key-down must never start a different executable or registration.
            if (config is null
                || (args.Length == 5 && !string.Equals(config.FcpPath, args[4], StringComparison.Ordinal))) return 1;
            var job = config.FindJob(jobId);
            if (job is null || job.Key != key) return 1;
            return WithJobLock(directory, key, (store) => Run(store, runId, jobId, config.FcpPath, job));
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or JsonException
            or Win32Exception or InvalidOperationException or ArgumentException)
        {
            Console.Error.WriteLine("helper-state");
            return 1;
        }
    }

    private static bool IsJobKey(string key) =>
        key.Length == 64 && key.All(character => character is >= '0' and <= '9' or >= 'a' and <= 'f');

    private static int WithJobLock(string directory, string key, Func<StateStore, int>? run)
    {
        using var identity = WindowsIdentity.GetCurrent();
        string sid = identity.User?.Value ?? throw new InvalidOperationException();
        if (run is not null && Mutex.TryOpenExisting($@"Global\MusicNasBackup-{sid}", out var legacyMutex))
        {
            using (legacyMutex)
            {
                if (!TryAcquire(legacyMutex)) return Busy;
                legacyMutex.ReleaseMutex();
            }
        }
        using var mutex = new Mutex(false, $@"Global\MusicNasBackup-{sid}-{key}");
        if (!TryAcquire(mutex)) return Busy;
        try
        {
            var store = new StateStore(directory, key);
            var previous = store.Read();
            if (previous is { Phase: "preparing" or "running" })
            {
                if (previous is { ProcessId: int pid, ProcessCreatedFileTime: long created }
                    && WindowsJobProcess.MatchesRunningProcess(pid, created)) return Busy;
                Finish(store, previous, null, "interrupted");
            }
            if (run is null) return 0;
            if (previous is { Phase: "success", FinishedAt: DateTimeOffset finished }
                && DateTimeOffset.UtcNow < finished.AddSeconds(5)) return Busy;
            return run(store);
        }
        finally
        {
            mutex.ReleaseMutex();
        }
    }

    private static bool TryAcquire(Mutex mutex)
    {
        try { return mutex.WaitOne(0); }
        catch (AbandonedMutexException) { return true; }
    }

    private static int Run(StateStore store, Guid runId, string jobId, string? fcpPath, ConfiguredJob job)
    {
        var state = new JobState(runId, "preparing", jobId);
        store.Write(state);
        string? failure = null;
        int? exitCode = null;
        try
        {
            if (fcpPath is not { Length: > 0 } executable || !Path.IsPathFullyQualified(executable)
                || !string.Equals(Path.GetFileName(executable), "fcp.exe", StringComparison.OrdinalIgnoreCase)
                || !File.Exists(executable)) return Finish(store, state, null, "configuration");

            var progress = ProgressOutput.TryCreate(job.ProgressPattern);
            string? logPath = store.CreateFastCopyLogPath(runId);
            string[] arguments = logPath is null
                ? [$"/job={job.JobName}", "/no_ui"]
                : [$"/job={job.JobName}", "/no_ui", "/log", $"/logfile={logPath}"];
            using var process = WindowsJobProcess.Create(executable, arguments, progress is not null);
            state = state with { ProcessId = process.Pid, ProcessCreatedFileTime = process.CreatedFileTime };
            store.Write(state);
            process.Start();
            state = state with { Phase = "running", StartedAt = DateTimeOffset.UtcNow };
            store.Write(state);
            if (progress is not null && process.OpenOutput() is { } output)
                _ = progress.ReadAsync(output);

            while (!process.Wait(1_000))
            {
                if (logPath is not null && FastCopyResult.ReadSuccess(logPath, job.JobName!) is bool success)
                {
                    if (process.Wait(0)) break;
                    process.LeaveCompletedProcessOpen();
                    return Finish(store, state, null, success ? null : "fastcopy-result");
                }
                store.Write(state with { ProgressPercent = progress?.Latest });
            }
            exitCode = process.ExitCode();
            if (exitCode != 0) failure = "fastcopy-exit";
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or Win32Exception)
        {
            failure = state.StartedAt is null ? "start-failed" : "interrupted";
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
