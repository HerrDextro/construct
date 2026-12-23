using Microsoft.Win32;

namespace Construct.Shell;

/// <summary>Whether Construct opens when the user logs in. The values are those of Element's own setting for this.</summary>
internal static class AutoLaunch
{
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

    /// <summary>Where Windows keeps which of those the user switched off, in its own settings or Task Manager.</summary>
    private const string ApprovedKey = @"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";

    /// <summary>A copy on a port of its own, as for development, leaves the real one's entry alone.</summary>
    private static readonly string Name =
        Environment.GetEnvironmentVariable("CONSTRUCT_PORT") is { Length: > 0 } port ? $"Construct.{port}" : "Construct";

    public static string Get()
    {
        using var run = Registry.CurrentUser.OpenSubKey(RunKey);
        if (run?.GetValue(Name) is not string command) return "disabled";
        using var approved = Registry.CurrentUser.OpenSubKey(ApprovedKey);
        if (approved?.GetValue(Name) is byte[] { Length: > 0 } state && (state[0] & 1) == 1) return "disabled";
        return command.EndsWith(" --background", StringComparison.Ordinal) ? "minimised" : "enabled";
    }

    public static void Set(string mode)
    {
        using var run = Registry.CurrentUser.CreateSubKey(RunKey);
        using var approved = Registry.CurrentUser.OpenSubKey(ApprovedKey, writable: true);
        approved?.DeleteValue(Name, throwOnMissingValue: false);
        var command = $"\"{Application.ExecutablePath}\"";
        if (mode == "enabled") run.SetValue(Name, command);
        else if (mode == "minimised") run.SetValue(Name, $"{command} --background");
        else run.DeleteValue(Name, throwOnMissingValue: false);
    }
}
