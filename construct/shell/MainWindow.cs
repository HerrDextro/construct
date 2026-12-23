using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Construct.Shell;

/// <summary>The one window: a WebView2 showing the current build, a tray icon, and the bridge to the engine.</summary>
internal sealed class MainWindow : Form
{
    /// <summary>How long a freshly built client gets to say it started before the previous build is restored.</summary>
    private const int StartupGraceMs = 45_000;

    /// <summary>Seen until the page has drawn something. As dark as the pictures it starts with, instead of white.</summary>
    private static readonly Color Backdrop = Color.FromArgb(0x0b, 0x0f, 0x0d);

    private readonly string origin;
    private readonly string profile = Paths.Profile;
    private readonly WebView2 view = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Backdrop };
    private readonly NotifyIcon tray = new() { Visible = true, Text = "Construct" };
    private readonly System.Windows.Forms.Timer startupTimer = new() { Interval = StartupGraceMs };
    private readonly StaticServer server;
    private readonly Engine engine;
    private readonly Updater updater;
    private CoreWebView2Notification? shownNotification;
    private string activeDir;
    private string? fallbackDir;
    private bool quitting;
    private bool toldAboutTray;
    /// <summary>Started in the tray, and not opened yet.</summary>
    private bool inBackground;

    public MainWindow(int port, string buildDir, bool inBackground)
    {
        this.inBackground = inBackground;
        origin = $"http://localhost:{port}/";
        activeDir = buildDir;
        server = new StaticServer(origin, buildDir);
        engine = new Engine(
            line => Post(line),
            () => Post(new JsonObject { ["event"] = "engine-exit" }.ToJsonString()));
        updater = new Updater(profile, status => Post(new JsonObject { ["event"] = "update", ["data"] = status }.ToJsonString()));

        Text = "Construct";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        MinimumSize = new Size(480, 400);
        BackColor = Backdrop;
        RestoreWindow();
        Controls.Add(view);

        tray.Icon = Icon;
        tray.ContextMenuStrip = new ContextMenuStrip();
        tray.ContextMenuStrip.Items.Add("Open Construct", null, (_, _) => Reveal());
        tray.ContextMenuStrip.Items.Add("Go back to the previous build", null, (_, _) => RollBack(null));
        tray.ContextMenuStrip.Items.Add("Quit", null, (_, _) => Quit());
        tray.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) Reveal(); };
        tray.BalloonTipClicked += (_, _) => { Reveal(); shownNotification?.ReportClicked(); };
        startupTimer.Tick += (_, _) => RollBack("The new build didn't start, so Construct went back to the last one.");

        HandleCreated += OnFirstHandle;
    }

    // Not when loading, which only happens once the window is shown.
    private async void OnFirstHandle(object? sender, EventArgs e)
    {
        HandleCreated -= OnFirstHandle;
        await Task.Yield();
        await StartBrowser();
    }

    protected override void SetVisibleCore(bool value)
    {
        if (inBackground && !IsHandleCreated) CreateHandle();
        base.SetVisibleCore(value && !inBackground);
    }

    private async Task StartBrowser()
    {
        // Messages must keep arriving, and timers firing, while the window is hidden in the tray.
        var arguments = "--disable-background-timer-throttling --disable-renderer-backgrounding "
            + "--disable-backgrounding-occluded-windows --disable-features=IntensiveWakeUpThrottling";
        if (Environment.GetEnvironmentVariable("CONSTRUCT_DEBUG_PORT") is { Length: > 0 } debugPort)
            arguments += $" --remote-debugging-port={int.Parse(debugPort)}";

        try
        {
            var environment = await CoreWebView2Environment.CreateAsync(
                null, Path.Combine(profile, "WebView2"), new CoreWebView2EnvironmentOptions(arguments));
            await view.EnsureCoreWebView2Async(environment);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            MessageBox.Show("Construct needs Microsoft's WebView2, which is missing here. The download page will open now.", "Construct");
            Process.Start(new ProcessStartInfo("https://go.microsoft.com/fwlink/p/?LinkId=2124703") { UseShellExecute = true });
            Quit();
            return;
        }

        var core = view.CoreWebView2;
        core.Settings.IsStatusBarEnabled = false;
        core.WebMessageReceived += OnMessage;
        core.PermissionRequested += OnPermissionRequested;
        core.NotificationReceived += OnNotification;
        core.NewWindowRequested += OnNewWindow;
        core.DocumentTitleChanged += (_, _) =>
        {
            Text = core.DocumentTitle;
            tray.Text = core.DocumentTitle.Length > 60 ? core.DocumentTitle[..60] : core.DocumentTitle;
        };
        core.ProcessFailed += (_, e) =>
        {
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) core.Reload();
        };
        core.Navigate(origin);
    }

    private bool IsOurs(string source) => source.StartsWith(origin, StringComparison.Ordinal);

    /// <summary>Handles window-level requests here and passes everything else to the engine untouched.</summary>
    private void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        // During single sign-on this window shows other sites. Only our own page may talk to the engine.
        if (!IsOurs(e.Source)) return;

        var json = e.WebMessageAsJson;
        string? method;
        try { method = JsonNode.Parse(json)?["method"]?.GetValue<string>(); }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException) { return; }

        switch (method)
        {
            case "shell.ready":
                startupTimer.Stop();
                fallbackDir = null;
                break;
            case "shell.reload":
                LoadCurrentBuild();
                break;
            case "shell.setup":
                RunSetup();
                break;
            case "shell.startUpdater":
                updater.Start();
                break;
            case "shell.checkForUpdate":
                _ = updater.Check();
                break;
            case "shell.installUpdate":
                var unattended = JsonNode.Parse(json)?["params"]?["unattended"]?.GetValue<bool>() ?? false;
                if (updater.Install(unattended, inTray: !Visible)) Quit();
                break;
            case "shell.reveal":
                Reveal();
                break;
            case "shell.askForKey":
                var provider = JsonNode.Parse(json)?["params"]?["provider"]?.GetValue<string>() ?? "anthropic";
                BeginInvoke(() => { if (Keys.Ask(this, provider)) KeysChanged(); });
                break;
            case "shell.forgetKey":
                if (JsonNode.Parse(json)?["params"]?["provider"]?.GetValue<string>() is { } unwanted)
                {
                    Keys.Forget(unwanted);
                    KeysChanged();
                }
                break;
            default:
                if (Paths.Repo == null)
                {
                    Post(new JsonObject { ["event"] = "engine-missing" }.ToJsonString());
                    break;
                }
                try { engine.Send(json); }
                catch (Exception ex) when (ex is IOException or InvalidOperationException or System.ComponentModel.Win32Exception)
                {
                    Post(new JsonObject { ["event"] = "engine-exit", ["data"] = ex.Message }.ToJsonString());
                }
                break;
        }
    }

    private void KeysChanged()
    {
        engine.Restart();
        Post("""{"event":"key-saved"}""");
    }

    private void Post(string json)
    {
        if (quitting || !IsHandleCreated) return;
        BeginInvoke(() =>
        {
            if (view.CoreWebView2 is { } core && IsOurs(core.Source)) core.PostWebMessageAsJson(json);
        });
    }

    /// <summary>Installs what agents need, in a visible console, then loads the build it ends with.</summary>
    private void RunSetup()
    {
        var setup = Process.Start(new ProcessStartInfo("powershell")
        {
            ArgumentList = { "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", Paths.SetupScript, "-Profile", profile, "-Release", Paths.AppVersion.ToString() },
            UseShellExecute = true,
        });
        if (setup == null) return;
        setup.EnableRaisingEvents = true;
        setup.Exited += (_, _) => BeginInvoke(() =>
        {
            engine.Restart(); // it may be from before the setup changed its source
            Paths.Locate([]);
            if (Paths.Repo != null) LoadCurrentBuild();
            else Post(new JsonObject { ["event"] = "engine-missing" }.ToJsonString());
        });
    }

    private void LoadCurrentBuild()
    {
        if (Paths.CurrentBuild() is { } latest && latest != activeDir)
        {
            fallbackDir = activeDir;
            activeDir = latest;
            server.Serve(latest);
            startupTimer.Start();
        }
        view.CoreWebView2.Reload();
    }

    private void RollBack(string? reason)
    {
        startupTimer.Stop();
        var previous = Paths.ReadPointer().Previous;
        var target = fallbackDir ?? (previous == null ? null : Paths.BuildDir(previous));
        fallbackDir = null;
        if (target == null || target == activeDir || !Directory.Exists(target))
        {
            if (reason == null) tray.ShowBalloonTip(5000, "Construct", "There is no earlier build to go back to.", ToolTipIcon.None);
            return;
        }
        Paths.WritePointer(Path.GetFileName(target));
        activeDir = target;
        server.Serve(target);
        view.CoreWebView2.Navigate(origin);
        if (reason != null) tray.ShowBalloonTip(10_000, "Construct", reason, ToolTipIcon.Warning);
    }

    private void OnPermissionRequested(object? sender, CoreWebView2PermissionRequestedEventArgs e)
    {
        // Our own page gets what a desktop client needs. Widgets and sign-in pages keep the browser's usual prompt.
        if (IsOurs(e.Uri) && e.PermissionKind is CoreWebView2PermissionKind.Notifications
                or CoreWebView2PermissionKind.Microphone or CoreWebView2PermissionKind.Camera
                or CoreWebView2PermissionKind.ClipboardRead)
        {
            e.State = CoreWebView2PermissionState.Allow;
        }
    }

    private void OnNotification(object? sender, CoreWebView2NotificationReceivedEventArgs e)
    {
        if (!IsOurs(e.SenderOrigin.TrimEnd('/') + "/")) return;
        e.Handled = true;
        shownNotification = e.Notification;
        var body = e.Notification.Body;
        tray.ShowBalloonTip(8000, e.Notification.Title, string.IsNullOrEmpty(body) ? " " : body, ToolTipIcon.None);
        e.Notification.ReportShown();
    }

    private void OnNewWindow(object? sender, CoreWebView2NewWindowRequestedEventArgs e)
    {
        if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri)) return;
        if (IsOurs(e.Uri) || uri.Scheme is "blob" or "about") return; // our own popups open as normal
        e.Handled = true;
        if (uri.Scheme is "https" or "http" or "mailto")
            Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
    }

    public void Reveal()
    {
        inBackground = false;
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    }

    private void Quit()
    {
        quitting = true;
        Close();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        SaveBounds();
        if (!quitting && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true; // keep receiving messages in the tray
            Hide();
            if (!toldAboutTray)
            {
                toldAboutTray = true;
                SaveBounds();
                tray.ShowBalloonTip(8000, "Construct is still running",
                    "It stays by the clock so that messages keep arriving. Right-click it there to quit.", ToolTipIcon.None);
            }
            return;
        }
        quitting = true;
        tray.Visible = false;
        updater.Dispose();
        server.Dispose();
        base.OnFormClosing(e);
    }

    private string BoundsFile => Path.Combine(profile, "window.json");

    private void RestoreWindow()
    {
        Size = new Size(1280, 820);
        StartPosition = FormStartPosition.CenterScreen;
        try
        {
            var saved = JsonNode.Parse(File.ReadAllText(BoundsFile))!;
            toldAboutTray = saved["toldAboutTray"]?.GetValue<bool>() ?? false;
            var bounds = new Rectangle((int)saved["x"]!, (int)saved["y"]!, (int)saved["w"]!, (int)saved["h"]!);
            if (!Screen.AllScreens.Any(s => s.WorkingArea.IntersectsWith(bounds))) return;
            StartPosition = FormStartPosition.Manual;
            Bounds = bounds;
            if ((bool)saved["max"]!) WindowState = FormWindowState.Maximized;
        }
        catch (Exception e) when (e is IOException or JsonException or NullReferenceException or InvalidOperationException) { }
    }

    private void SaveBounds()
    {
        var bounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
        Directory.CreateDirectory(profile);
        File.WriteAllText(BoundsFile, new JsonObject
        {
            ["x"] = bounds.X, ["y"] = bounds.Y, ["w"] = bounds.Width, ["h"] = bounds.Height,
            ["max"] = WindowState == FormWindowState.Maximized,
            ["toldAboutTray"] = toldAboutTray,
        }.ToJsonString());
    }
}
