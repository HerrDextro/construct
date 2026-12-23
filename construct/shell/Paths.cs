using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Construct.Shell;

/// <summary>Where things live: the source checkout the client is built from, and this machine's profile.</summary>
internal static class Paths
{
    /// <summary>
    /// The checkout agents work in, or null when only the client itself is installed. Found through --repo, by walking
    /// up from the exe, or from where the workshop setup put it.
    /// </summary>
    public static string? Repo { get; private set; }

    /// <summary>Browser profile and window state. Overridable so tests never touch the real session.</summary>
    public static string Profile { get; } =
        Environment.GetEnvironmentVariable("CONSTRUCT_PROFILE_DIR")
        ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Construct");

    /// <summary>The build shipped inside the installer, used until the workshop has made a newer one.</summary>
    private static string Bundled => Path.Combine(AppContext.BaseDirectory, "web");

    /// <summary>Where the workshop setup records the checkout it made.</summary>
    private static string RepoFile => Path.Combine(Profile, "workshop.txt");

    public static string SetupScript => Path.Combine(AppContext.BaseDirectory, "setup-workshop.ps1");

    private static string State => Path.Combine(Repo ?? "", ".construct");
    private static string Pointer => Path.Combine(State, "current.json");

    public static void Locate(string[] args)
    {
        var candidates = new List<string>();
        var flag = Array.IndexOf(args, "--repo");
        if (flag >= 0 && flag + 1 < args.Length) candidates.Add(args[flag + 1]);
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir != null; dir = dir.Parent) candidates.Add(dir.FullName);
        if (File.Exists(RepoFile)) candidates.Add(File.ReadAllText(RepoFile).Trim());
        Repo = candidates.Find(dir => File.Exists(Path.Combine(dir, "construct", "engine", "main.ts")));
    }

    /// <summary>This app's version. Zero for a copy built from source.</summary>
    public static Version AppVersion { get; } = Assembly.GetExecutingAssembly().GetName().Version is { } version
        ? new Version(version.Major, version.Minor, version.Build)
        : new Version(0, 0, 0);

    /// <summary>
    /// The directory to serve: the workshop's current build, else the bundled one, else null. After installing a newer
    /// app, the bundled one is used until the workshop, which has the user's own features, has caught up with it.
    /// </summary>
    public static string? CurrentBuild()
    {
        var bundled = File.Exists(Path.Combine(Bundled, "index.html")) ? Bundled : null;
        return ReadPointer().Build is { } build && (bundled == null || !IsBehind(build)) ? BuildDir(build) : bundled;
    }

    /// <summary>Whether the workshop's build is left aside for being older than this app.</summary>
    public static bool WorkshopIsBehind => ReadPointer().Build is { } build && IsBehind(build);

    private static bool IsBehind(string build)
    {
        if (AppVersion == new Version(0, 0, 0)) return false;
        try { return Version.Parse(File.ReadAllText(Path.Combine(BuildDir(build), "release.txt"))) < AppVersion; }
        catch (Exception e) when (e is IOException or FormatException or ArgumentException) { return true; } // from before builds said this
    }

    /// <summary>The build the engine wants served, and the one to fall back to if that does not start.</summary>
    public static (string? Build, string? Previous) ReadPointer()
    {
        if (Repo == null) return (null, null);
        try
        {
            var json = JsonNode.Parse(File.ReadAllText(Pointer));
            return (Existing(json?["build"]?.GetValue<string>()), Existing(json?["previous"]?.GetValue<string>()));
        }
        catch (Exception e) when (e is IOException or JsonException)
        {
            return (null, null);
        }
    }

    public static void WritePointer(string build) =>
        File.WriteAllText(Pointer, new JsonObject { ["build"] = build, ["previous"] = null }.ToJsonString());

    public static string BuildDir(string build) => Path.Combine(State, "builds", build);

    private static string? Existing(string? build) =>
        build != null && File.Exists(Path.Combine(BuildDir(build), "index.html")) ? build : null;
}
