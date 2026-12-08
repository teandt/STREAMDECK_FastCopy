if (args is not [var job, "/no_ui"]) return 64;
var prefix = Environment.GetEnvironmentVariable("BACKUP_FIXTURE_JOB_PREFIX");
if (job == $"/job={prefix}写真 コピー") return 52;
if (job == $"/job={prefix}写真 \"保管\"\\") return 0;
if (job != $"/job={prefix}musicのNASバックアップ") return 64;

switch (Environment.GetEnvironmentVariable("BACKUP_FIXTURE_MODE"))
{
    case "working":
        Console.WriteLine("whole 0");
        Thread.Sleep(1_600);
        Console.WriteLine("whole 42.9");
        Thread.Sleep(1_600);
        Console.WriteLine("whole invalid");
        Thread.Sleep(1_600);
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
