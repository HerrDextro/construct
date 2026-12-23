using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Construct.Shell;

/// <summary>
/// The user's keys for the services that run models. They are typed into a native dialog and encrypted for this
/// Windows account, so the web page, and anything that might ever get to run in it, never sees them. The address of
/// another service is asked here too: a page that could change it could have the key sent anywhere.
/// </summary>
internal static class Keys
{
    private sealed record Provider(string Id, string Name, string? Url, string? KeysPage);

    /// <summary>The first version only had this one.</summary>
    private static string OldAnthropicFile => Path.Combine(Paths.Profile, "anthropic.key");
    private static string StoreFile => Path.Combine(Paths.Profile, "keys.dat");

    /// <summary>Everything saved, as the engine wants it: { provider: { key, url } }.</summary>
    public static JsonObject Load()
    {
        if (Read(StoreFile) is { } saved && Parse(saved) is { } keys) return keys;
        return Read(OldAnthropicFile) is { } old ? new JsonObject { ["anthropic"] = new JsonObject { ["key"] = old } } : [];
    }

    public static void Forget(string id)
    {
        var keys = Load();
        if (keys.Remove(id)) Save(keys);
    }

    /// <summary>Asks for the key of one provider. Returns whether one was saved.</summary>
    public static bool Ask(IWin32Window owner, string id)
    {
        if (Find(id) is not { } provider) return false;
        var custom = provider.Url == null;
        var top = 16;
        using var dialog = new Form
        {
            Text = custom ? "Use another service" : $"Add your key for {provider.Name}", StartPosition = FormStartPosition.CenterParent,
            FormBorderStyle = FormBorderStyle.FixedDialog, MinimizeBox = false, MaximizeBox = false, ShowInTaskbar = false,
        };
        Control Add(Control control, int height, int gap = 8)
        {
            control.Bounds = new Rectangle(16, top, 448, height);
            dialog.Controls.Add(control);
            top += height + gap;
            return control;
        }

        Add(new Label
        {
            Text = custom
                ? "Any service that speaks OpenAI's chat format works, such as LM Studio, Groq or Mistral. What you ask agents is sent there."
                : $"Agents that use {provider.Name} are billed to this key. It is stored encrypted on this PC.",
        }, 40);
        if (provider.KeysPage != null)
        {
            var link = new LinkLabel { Text = "Get a key" };
            link.LinkClicked += (_, _) => Process.Start(new ProcessStartInfo(provider.KeysPage) { UseShellExecute = true });
            Add(link, 22);
        }
        TextBox? url = null;
        if (custom)
        {
            Add(new Label { Text = "Address, usually ending in /v1" }, 20, 2);
            url = (TextBox)Add(new TextBox { Text = Load()[id]?["url"]?.GetValue<string>() ?? "https://", AccessibleName = "Address" }, 26);
        }
        Add(new Label { Text = custom ? "Key, if it needs one" : "Key" }, 20, 2);
        var key = (TextBox)Add(new TextBox { UseSystemPasswordChar = true, AccessibleName = "Key" }, 26, 16);
        var save = new Button { Text = "Save", DialogResult = DialogResult.OK, Enabled = false, Bounds = new Rectangle(288, top, 84, 30) };
        var cancel = new Button { Text = "Cancel", DialogResult = DialogResult.Cancel, Bounds = new Rectangle(380, top, 84, 30) };
        dialog.Controls.AddRange([save, cancel]);
        dialog.ClientSize = new Size(480, top + 46);
        dialog.AcceptButton = save;
        dialog.CancelButton = cancel;

        void Validate(object? sender, EventArgs e) => save.Enabled = custom ? IsAddress(url!.Text) : key.Text.Trim().Length >= 8;
        key.TextChanged += Validate;
        if (url != null) url.TextChanged += Validate;
        Validate(null, EventArgs.Empty);

        if (dialog.ShowDialog(owner) != DialogResult.OK) return false;
        var entry = new JsonObject();
        if (key.Text.Trim() is { Length: > 0 } typed) entry["key"] = typed;
        if (url != null) entry["url"] = url.Text.Trim().TrimEnd('/');
        var keys = Load();
        keys[id] = entry;
        Save(keys);
        return true;
    }

    /// <summary>Keys may only travel encrypted, except to a program on this PC.</summary>
    private static bool IsAddress(string text) =>
        Uri.TryCreate(text.Trim(), UriKind.Absolute, out var uri) && uri.UserInfo == "" && uri.Query == ""
        && (uri.Scheme == Uri.UriSchemeHttps || (uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback));

    private static Provider? Find(string id)
    {
        if (Paths.Repo == null) return null;
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var all = JsonSerializer.Deserialize<Provider[]>(File.ReadAllText(Path.Combine(Paths.Repo, "construct", "providers.json")), options);
        return all?.FirstOrDefault(provider => provider.Id == id);
    }

    private static JsonObject? Parse(string text)
    {
        try { return JsonNode.Parse(text) as JsonObject; }
        catch (JsonException) { return null; }
    }

    private static string? Read(string file)
    {
        try
        {
            return Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(file), null, DataProtectionScope.CurrentUser));
        }
        catch (Exception e) when (e is IOException or CryptographicException)
        {
            return null; // none saved, or saved by another Windows account
        }
    }

    private static void Save(JsonObject keys)
    {
        Directory.CreateDirectory(Paths.Profile);
        var text = Encoding.UTF8.GetBytes(keys.ToJsonString());
        File.WriteAllBytes(StoreFile, ProtectedData.Protect(text, null, DataProtectionScope.CurrentUser));
        File.Delete(OldAnthropicFile);
    }
}
