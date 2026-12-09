using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

internal sealed class WindowsJobProcess(
    SafeFileHandle job, SafeFileHandle process, SafeFileHandle thread, SafeFileHandle? output, int pid) : IDisposable
{
    private bool waitOnDispose = true;
    public int Pid { get; } = pid;
    public long CreatedFileTime => CreationTime(process);

    public static WindowsJobProcess Create(string executable, string[] arguments, bool captureProgress)
    {
        var job = Native.CreateJobObject(0, null);
        SafeFileHandle? readOutput = null;
        SafeFileHandle? writeOutput = null;
        try
        {
            Ensure(!job.IsInvalid);
            SetKillOnClose(job, enabled: true);

            var security = new Native.SecurityAttributes
            {
                Size = Marshal.SizeOf<Native.SecurityAttributes>(),
                Inherit = 1,
            };
            using var nullDevice = Native.CreateFile("NUL", 0xC0000000, 3, ref security, 3, 0, 0);
            Ensure(!nullDevice.IsInvalid);
            if (captureProgress)
            {
                Ensure(Native.CreatePipe(out readOutput, out writeOutput, ref security, 0));
                Ensure(Native.SetHandleInformation(readOutput, 1, 0));
            }

            nint outputHandle = (writeOutput ?? nullDevice).DangerousGetHandle();
            nint inputHandle = nullDevice.DangerousGetHandle();
            using var attributes = new ProcessAttributes(job.DangerousGetHandle(), inputHandle, outputHandle);
            var startup = new Native.StartupInfoEx
            {
                Info = new()
                {
                    Size = Marshal.SizeOf<Native.StartupInfoEx>(),
                    Flags = 0x100, // STARTF_USESTDHANDLES
                    Input = inputHandle,
                    Output = outputHandle,
                    Error = inputHandle,
                },
                Attributes = attributes.Pointer,
            };
            var command = new StringBuilder(string.Join(" ", arguments.Prepend(executable).Select(QuoteArgument)));
            const uint createFlags = 0x00080000 | 0x08000000 | 0x00000004;
            Ensure(Native.CreateProcess(executable, command, 0, 0, true, createFlags, 0,
                Path.GetDirectoryName(executable)!, ref startup, out var child));
            return new WindowsJobProcess(job, new SafeFileHandle(child.Process, true),
                new SafeFileHandle(child.Thread, true), readOutput, child.Pid);
        }
        catch
        {
            job.Dispose();
            readOutput?.Dispose();
            throw;
        }
        finally
        {
            writeOutput?.Dispose();
        }
    }

    public FileStream? OpenOutput() => output is null ? null : new FileStream(output, FileAccess.Read);

    private static string QuoteArgument(string argument)
    {
        var quoted = new StringBuilder().Append('"');
        int slashes = 0;
        foreach (char character in argument)
        {
            if (character == '\\')
            {
                slashes++;
                continue;
            }
            // The Windows parser treats backslashes as escapes only before a quote.
            if (character == '"') quoted.Append('\\', slashes + 1);
            quoted.Append('\\', slashes).Append(character);
            slashes = 0;
        }
        return quoted.Append('\\', slashes * 2).Append('"').ToString();
    }

    public void Start() => Ensure(Native.ResumeThread(thread) != uint.MaxValue);

    public bool Wait(uint milliseconds)
    {
        var result = Native.WaitForSingleObject(process, milliseconds);
        Ensure(result is 0 or 258);
        return result == 0;
    }

    public int ExitCode()
    {
        Ensure(Native.GetExitCodeProcess(process, out uint code));
        return unchecked((int)code);
    }

    public void LeaveCompletedProcessOpen()
    {
        SetKillOnClose(job, enabled: false);
        waitOnDispose = false;
    }

    private static void SetKillOnClose(SafeFileHandle handle, bool enabled)
    {
        var limits = new Native.JobLimits { Basic = new() { Flags = enabled ? 0x2000u : 0 } }; // KILL_ON_JOB_CLOSE
        Ensure(Native.SetInformationJobObject(handle, 9, ref limits, (uint)Marshal.SizeOf<Native.JobLimits>()));
    }

    public static bool MatchesRunningProcess(int pid, long creationTime)
    {
        using var existing = Native.OpenProcess(0x101000, false, pid); // SYNCHRONIZE | QUERY_LIMITED_INFORMATION
        if (existing.IsInvalid && Marshal.GetLastWin32Error() == 87) return false;
        Ensure(!existing.IsInvalid);
        var result = Native.WaitForSingleObject(existing, 0);
        Ensure(result is 0 or 258);
        return result == 258 && CreationTime(existing) == creationTime;
    }

    public void Dispose()
    {
        job.Dispose();
        if (waitOnDispose) Native.WaitForSingleObject(process, uint.MaxValue);
        output?.Dispose();
        thread.Dispose();
        process.Dispose();
    }

    private static long CreationTime(SafeFileHandle handle)
    {
        Ensure(Native.GetProcessTimes(handle, out long created, out _, out _, out _));
        return created;
    }

    private static void Ensure(bool success)
    {
        if (!success) throw new Win32Exception(Marshal.GetLastWin32Error());
    }

    private sealed class ProcessAttributes : IDisposable
    {
        private nint list;
        private nint jobs;
        private nint handles;
        private bool initialized;

        public nint Pointer => list;

        public ProcessAttributes(nint job, nint input, nint output)
        {
            try
            {
                nuint size = 0;
                Native.InitializeProcThreadAttributeList(0, 2, 0, ref size);
                Ensure(size > 0);
                list = Marshal.AllocHGlobal((nint)size);
                Ensure(Native.InitializeProcThreadAttributeList(list, 2, 0, ref size));
                initialized = true;

                jobs = Marshal.AllocHGlobal(IntPtr.Size);
                Marshal.WriteIntPtr(jobs, job);
                Ensure(Native.UpdateProcThreadAttribute(list, 0, 0x2000D, jobs, (nuint)IntPtr.Size, 0, 0));

                nint[] inherited = input == output ? [input] : [input, output];
                handles = Marshal.AllocHGlobal(IntPtr.Size * inherited.Length);
                Marshal.Copy(inherited, 0, handles, inherited.Length);
                Ensure(Native.UpdateProcThreadAttribute(list, 0, 0x20002, handles,
                    (nuint)(IntPtr.Size * inherited.Length), 0, 0));
            }
            catch
            {
                Dispose();
                throw;
            }
        }

        public void Dispose()
        {
            if (initialized) Native.DeleteProcThreadAttributeList(list);
            Marshal.FreeHGlobal(handles);
            Marshal.FreeHGlobal(jobs);
            Marshal.FreeHGlobal(list);
        }
    }

    private static class Native
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct SecurityAttributes { public int Size; public nint Descriptor; public int Inherit; }

        [StructLayout(LayoutKind.Sequential)]
        public struct BasicJobLimits
        {
            public long ProcessTime, JobTime;
            public uint Flags;
            public nuint MinWorkingSet, MaxWorkingSet;
            public uint ActiveProcessLimit;
            public nuint Affinity;
            public uint Priority, Scheduling;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct IoCounters
        {
            public ulong ReadOperations, WriteOperations, OtherOperations, ReadBytes, WriteBytes, OtherBytes;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct JobLimits
        {
            public BasicJobLimits Basic;
            public IoCounters Io;
            public nuint ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct StartupInfo
        {
            public int Size;
            public nint Reserved, Desktop, Title;
            public uint X, Y, XSize, YSize, XChars, YChars, Fill, Flags;
            public ushort ShowWindow, ReservedSize;
            public nint ReservedBytes, Input, Output, Error;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct StartupInfoEx { public StartupInfo Info; public nint Attributes; }

        [StructLayout(LayoutKind.Sequential)]
        public struct ProcessInfo { public nint Process, Thread; public int Pid, ThreadId; }

        [DllImport("kernel32.dll", EntryPoint = "CreateJobObjectW", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern SafeFileHandle CreateJobObject(nint attributes, string? name);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool SetInformationJobObject(SafeFileHandle job, int kind, ref JobLimits limits, uint size);

        [DllImport("kernel32.dll", EntryPoint = "CreateFileW", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern SafeFileHandle CreateFile(string path, uint access, uint share, ref SecurityAttributes attributes,
            uint disposition, uint flags, nint template);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool CreatePipe(out SafeFileHandle read, out SafeFileHandle write, ref SecurityAttributes attributes, uint size);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool SetHandleInformation(SafeFileHandle handle, uint mask, uint flags);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool InitializeProcThreadAttributeList(nint list, uint count, uint flags, ref nuint size);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool UpdateProcThreadAttribute(nint list, uint flags, nuint attribute, nint value, nuint size,
            nint previousValue, nint returnSize);

        [DllImport("kernel32.dll")]
        public static extern void DeleteProcThreadAttributeList(nint list);

        [DllImport("kernel32.dll", EntryPoint = "CreateProcessW", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool CreateProcess(string application, StringBuilder command, nint processAttributes,
            nint threadAttributes, bool inherit, uint flags, nint environment, string directory,
            ref StartupInfoEx startup, out ProcessInfo info);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern SafeFileHandle OpenProcess(uint access, bool inherit, int pid);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern uint ResumeThread(SafeFileHandle thread);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern uint WaitForSingleObject(SafeFileHandle process, uint timeout);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool GetExitCodeProcess(SafeFileHandle process, out uint code);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool GetProcessTimes(SafeFileHandle process, out long creation, out long exit, out long kernel, out long user);
    }
}
