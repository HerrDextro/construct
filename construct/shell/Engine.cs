using System.Diagnostics;
using System.Text;

namespace Construct.Shell;

/// <summary>
/// The Node process that runs agents and builds. Started the first time the page asks for something, and it exits by
/// itself when idle, so it costs nothing while you are just chatting. Speaks one JSON message per line.
/// </summary>
internal sealed class Engine(Action<string> onMessage, Action onExit)
{
    private readonly object gate = new();
    private Process? process;

    public void Send(string json)
    {
        lock (gate)
        {
            if (process is null || process.HasExited) process = Start();
            process.StandardInput.WriteLine(json);
            process.StandardInput.Flush();
        }
    }

    /// <summary>Lets the running engine finish and exit, so that the next request starts one with the new keys.</summary>
    public void Restart()
    {
        lock (gate)
        {
            if (process is { HasExited: false }) process.StandardInput.Close();
            process = null;
        }
    }

    private Process Start()
    {
        var utf8 = new UTF8Encoding(false);
        var started = new Process
        {
            StartInfo = new ProcessStartInfo("node")
            {
                ArgumentList = { Path.Combine(Paths.Repo!, "construct", "engine", "main.ts") },
                WorkingDirectory = Paths.Repo,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                StandardInputEncoding = utf8,
                StandardOutputEncoding = utf8,
            },
            EnableRaisingEvents = true,
        };
        started.StartInfo.Environment["CONSTRUCT_KEYS"] = Keys.Load().ToJsonString();
        started.OutputDataReceived += (_, e) => { if (!string.IsNullOrEmpty(e.Data)) onMessage(e.Data); };
        started.Exited += (_, _) =>
        {
            // One that was replaced and then finished its work has answered everything it was asked. Reporting it would
            // make the page give up on what it has already asked the new one.
            bool replaced;
            lock (gate) replaced = process != started;
            if (!replaced || started.ExitCode != 0) onExit();
        };
        started.Start();
        started.BeginOutputReadLine();
        return started;
    }
}
