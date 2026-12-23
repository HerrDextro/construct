using System.Diagnostics;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Construct.Shell;

/// <summary>
/// Finds newer releases on GitHub and downloads them in the background, so that installing one takes seconds. The page
/// decides what to tell the user: every change is reported to it as `{ status, current, version?, notes?, detail? }`.
/// </summary>
internal sealed class Updater(string profile, Action<JsonObject> report) : IDisposable
{
    private const string Asset = "ConstructSetup.exe";
    private static readonly TimeSpan FirstCheck = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan Interval = TimeSpan.FromHours(1);

    /// <summary>Where releases are looked up. Overridable so that tests do not need a real one.</summary>
    private static readonly string Source =
        Environment.GetEnvironmentVariable("CONSTRUCT_RELEASE_URL")
        ?? "https://api.github.com/repos/HerrDextro/construct/releases/latest";

    private static readonly Version Current = Paths.AppVersion;

    private readonly HttpClient http = NewClient();
    private readonly SemaphoreSlim checking = new(1, 1);
    private System.Threading.Timer? timer;
    private JsonObject status = Status("idle");
    private string? installer;

    /// <summary>Copies built from source have no version: `pnpm construct` and agents keep those up to date.</summary>
    private static bool IsRelease => Current > new Version(0, 0, 0);

    /// <summary>Called whenever the page loads. Tells it how things stand, and starts looking if this is the first time.</summary>
    public void Start()
    {
        Report(IsRelease ? status : Status("unsupported"));
        if (IsRelease) timer ??= new System.Threading.Timer(_ => _ = Check(), null, FirstCheck, Interval);
    }

    public async Task Check()
    {
        if (!IsRelease || !await checking.WaitAsync(0)) return;
        try
        {
            Report(Status("checking"));
            var release = JsonNode.Parse(await http.GetStringAsync(Source))!;
            var version = Version.Parse(release["tag_name"]!.GetValue<string>().TrimStart('v'));
            if (version <= Current)
            {
                Report(Status("none"));
                return;
            }

            var asset = release["assets"]!.AsArray().First(a => a!["name"]!.GetValue<string>() == Asset)!;
            var notes = release["body"]?.GetValue<string>();
            Report(Status("downloading", version, notes));
            installer = await Download(asset, version);
            Report(Status("ready", version, notes));
        }
        // Being offline, a release still being uploaded, a full disk: all of them are fine to try again in an hour.
        catch (Exception e)
        {
            Report(Status("error", detail: e.Message));
        }
        finally { checking.Release(); }
    }

    /// <summary>
    /// Starts the downloaded installer, which replaces this app and opens the new one. False if there is none. When
    /// nobody asked for it, nothing of it is seen, and an app that was in the tray goes back there.
    /// </summary>
    public bool Install(bool unattended, bool inTray)
    {
        if (installer == null || !File.Exists(installer)) return false;
        var start = new ProcessStartInfo(installer)
        {
            ArgumentList = { unattended ? "/VERYSILENT" : "/SILENT", "/SUPPRESSMSGBOXES", "/NORESTART" },
        };
        if (unattended && inTray) start.ArgumentList.Add("/BACKGROUND=1");
        Process.Start(start);
        return true;
    }

    /// <summary>Fetches the installer unless it is there already, and makes sure it is the file GitHub says it is.</summary>
    private async Task<string> Download(JsonNode asset, Version version)
    {
        var digest = asset["digest"]?.GetValue<string>();
        if (digest?.StartsWith("sha256:") != true) throw new InvalidDataException("The release has no checksum.");

        var folder = Directory.CreateDirectory(Path.Combine(profile, "updates"));
        var target = Path.Combine(folder.FullName, $"ConstructSetup-{version}.exe");
        if (File.Exists(target) && await Matches(target, digest)) return target;

        foreach (var old in folder.GetFiles()) old.Delete();
        var partial = target + ".partial";
        await using (var download = await http.GetStreamAsync(asset["browser_download_url"]!.GetValue<string>()))
        await using (var file = File.Create(partial))
            await download.CopyToAsync(file);
        if (!await Matches(partial, digest)) throw new InvalidDataException("The download is damaged.");
        File.Move(partial, target, true);
        return target;
    }

    private static async Task<bool> Matches(string path, string digest)
    {
        await using var file = File.OpenRead(path);
        return $"sha256:{Convert.ToHexStringLower(await SHA256.HashDataAsync(file))}" == digest;
    }

    private void Report(JsonObject next)
    {
        status = next;
        var told = (JsonObject)next.DeepClone();
        told["workshopIsBehind"] = Paths.WorkshopIsBehind; // may have changed since
        report(told);
    }

    private static JsonObject Status(string name, Version? version = null, string? notes = null, string? detail = null) => new()
    {
        ["status"] = name,
        ["current"] = Current.ToString(3),
        ["version"] = version?.ToString(3),
        ["notes"] = notes,
        ["detail"] = detail,
    };

    private static HttpClient NewClient()
    {
        var client = new HttpClient { Timeout = TimeSpan.FromMinutes(20) };
        client.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("Construct", Current.ToString(3))); // GitHub insists on one
        return client;
    }

    public void Dispose()
    {
        timer?.Dispose();
        http.Dispose();
    }
}
