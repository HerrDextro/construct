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

        // Next to starting the browser engine, which takes longer and does not need this until the end.
        var origin = $"http://localhost:{port}/";
        var starting = Task.Run(() =>
        {
            Paths.Locate(args);
            var build = Paths.CurrentBuild()
                ?? throw new StartException("Construct hasn't been built yet. In its source folder, run:\n\npnpm construct install");
            try { return new StaticServer(origin, build); }
            catch (System.Net.HttpListenerException e)
            {
                throw new StartException($"Construct needs port {port}, which is in use.\n\n{e.Message}");
            }
        });
        var window = new MainWindow(origin, starting, args.Contains("--background"));

        var registration = ThreadPool.RegisterWaitForSingleObject(
            reveal, (_, _) => window.BeginInvoke(window.Reveal), null, Timeout.Infinite, false);
        Application.Run(window);
        registration.Unregister(null);
    }
}

/// <summary>Why Construct can't start, in words for the user.</summary>
internal sealed class StartException(string message) : Exception(message);
