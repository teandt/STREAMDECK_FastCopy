if (args is not [var job, "/no_ui", .. var options]) return 64;
const string logFilePrefix = "/logfile=";
var logPath = options is ["/log", var logOption] && logOption.StartsWith(logFilePrefix, StringComparison.Ordinal)
    ? logOption[logFilePrefix.Length..] : null;
if (options.Length > 0 && logPath is null) return 64;
var prefix = Environment.GetEnvironmentVariable("BACKUP_FIXTURE_JOB_PREFIX");
var mode = Environment.GetEnvironmentVariable("BACKUP_FIXTURE_MODE");
if (job == $"/job={prefix}写真 コピー" && mode is "gui-success" or "gui-error" or "gui-aborted" or "foreign-report")
{
    if (logPath is null) return 64;
    string reportedName = mode == "foreign-report" ? "Another job" : job["/job=".Length..];
    File.WriteAllText(logPath, $"fcp(ver5.12.0) start at 2026/12/09 12:00:00\r\n<JobName> {reportedName}\r\n");
    Thread.Sleep(1_700);
    string errors = mode == "gui-error" ? "1" : "0";
    string abort = mode == "gui-aborted" ? " Aborted by User\r\n" : "";
    File.AppendAllText(logPath, $"{abort}Result : (ErrFiles : {errors} / ErrDirs : 0) at 2026/12/09 12:00:01\r\n");
    Thread.Sleep(mode == "foreign-report" ? 1_600 : 15_000);
    return 52;
}
if (job == $"/job={prefix}写真 コピー") return 52;
if (job == $"/job={prefix}写真 \"保管\"\\") return 0;
if (job != $"/job={prefix}musicのNASバックアップ") return 64;

switch (mode)
{
    case "working":
        Console.WriteLine("whole 0");
        Thread.Sleep(1_600);
        Console.WriteLine("whole 42.900000000000006"); // One floating-point step above 42.9.
        Thread.Sleep(1_600);
        Console.WriteLine("whole invalid");
        Thread.Sleep(3_200); // Let both the helper and the plugin observe the elapsed-time fallback.
        Console.WriteLine("whole 98");
        Thread.Sleep(1_600);
        break;
    case "hold":
        Thread.Sleep(60_000);
        break;
    case "fail":
        return 37;
}
return 0;
