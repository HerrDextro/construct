namespace Construct.Shell;

internal static class Program
{
    /// <summary>Fixed, because the browser keys your session to the origin: a new port would look logged out.</summary>
    private const int DefaultPort = 47110;

    [STAThread]
    private static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        Application.SetColorMode(SystemColorMode.System);

        var port = int.TryParse(Environment.GetEnvironmentVariable("CONSTRUCT_PORT"), out var custom) ? custom : DefaultPort;
        using var mutex = new Mutex(true, $"Construct.{port}", out var first);
        using var reveal = new EventWaitHandle(false, EventResetMode.AutoReset, $"Construct.{port}.Reveal");
        if (!first)
        {
            reveal.Set();
            return;
        }

        Paths.Locate(args);
        if (Paths.CurrentBuild() is not { } build)
        {
            Fail("Construct hasn't been built yet. In its source folder, run:\n\npnpm construct install");
            return;
        }

        MainWindow window;
        try { window = new MainWindow(port, build, args.Contains("--background")); }
        catch (System.Net.HttpListenerException e) { Fail($"Construct needs port {port}, which is in use.\n\n{e.Message}"); return; }

        var registration = ThreadPool.RegisterWaitForSingleObject(
            reveal, (_, _) => window.BeginInvoke(window.Reveal), null, Timeout.Infinite, false);
        Application.Run(window);
        registration.Unregister(null);
    }

    private static void Fail(string message) =>
        MessageBox.Show(message, "Construct", MessageBoxButtons.OK, MessageBoxIcon.Warning);
}
