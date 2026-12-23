using System.Net;

namespace Construct.Shell;

/// <summary>
/// Serves one build of the web app on localhost. A real HTTP origin, rather than a WebView2 folder mapping, because
/// Element's service worker (which authenticates media downloads) only works on one. It serves static files only: the
/// engine is reachable solely through the window's own message channel, never over HTTP.
/// </summary>
internal sealed class StaticServer : IDisposable
{
    private static readonly Dictionary<string, string> MimeTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".html"] = "text/html; charset=utf-8", [".js"] = "text/javascript; charset=utf-8",
        [".mjs"] = "text/javascript; charset=utf-8", [".css"] = "text/css; charset=utf-8",
        [".json"] = "application/json", [".wasm"] = "application/wasm", [".svg"] = "image/svg+xml",
        [".png"] = "image/png", [".jpg"] = "image/jpeg", [".gif"] = "image/gif", [".ico"] = "image/x-icon",
        [".webp"] = "image/webp", [".woff"] = "font/woff", [".woff2"] = "font/woff2", [".ttf"] = "font/ttf",
        [".mp3"] = "audio/mpeg", [".ogg"] = "audio/ogg", [".pdf"] = "application/pdf",
    };

    private readonly HttpListener listener = new();
    private volatile string root;

    /// <summary>The build that is served now.</summary>
    public string Root => root;

    public StaticServer(string origin, string root)
    {
        this.root = root;
        listener.Prefixes.Add(origin);
        listener.Start();
        _ = Task.Run(Loop);
    }

    /// <summary>Switch builds. Only call this when about to reload: an open page still wants its own old chunks.</summary>
    public void Serve(string newRoot) => root = newRoot;

    private async Task Loop()
    {
        while (listener.IsListening)
        {
            HttpListenerContext context;
            try { context = await listener.GetContextAsync(); }
            catch (Exception e) when (e is HttpListenerException or ObjectDisposedException) { return; }
            _ = Task.Run(() => Respond(context));
        }
    }

    private async Task Respond(HttpListenerContext context)
    {
        var response = context.Response;
        try
        {
            var requested = Uri.UnescapeDataString(context.Request.Url!.AbsolutePath).TrimStart('/');
            if (requested == "" || requested.EndsWith('/')) requested += "index.html";

            var baseDir = Path.GetFullPath(root) + Path.DirectorySeparatorChar;
            var file = Path.GetFullPath(Path.Combine(baseDir, requested));
            var allowed = file.StartsWith(baseDir, StringComparison.OrdinalIgnoreCase);
            if (context.Request.HttpMethod is not ("GET" or "HEAD") || !allowed || !File.Exists(file))
            {
                response.StatusCode = 404;
                return;
            }

            response.ContentType = MimeTypes.GetValueOrDefault(Path.GetExtension(file), "application/octet-stream");
            // Bundle paths contain a hash of their content; everything else can change with the next build.
            response.Headers["Cache-Control"] =
                requested.StartsWith("bundles/") ? "public, max-age=31536000, immutable" : "no-cache";
            // Stop widgets from framing the client itself, where they would run with its permissions.
            response.Headers["Content-Security-Policy"] = "frame-ancestors 'self'";
            response.Headers["X-Content-Type-Options"] = "nosniff";

            await using var stream = File.OpenRead(file);
            response.ContentLength64 = stream.Length;
            if (context.Request.HttpMethod == "GET") await stream.CopyToAsync(response.OutputStream);
        }
        catch (Exception e) when (e is HttpListenerException or IOException or UriFormatException or ArgumentException)
        {
            // The page went away mid-request, or asked for something that cannot be a file.
        }
        finally
        {
            try { response.Close(); } catch (Exception e) when (e is HttpListenerException or InvalidOperationException) { }
        }
    }

    public void Dispose() => listener.Close();
}
