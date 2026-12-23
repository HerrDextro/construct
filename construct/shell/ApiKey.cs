using System.Security.Cryptography;
using System.Text;

namespace Construct.Shell;

/// <summary>
/// The user's Anthropic API key. It is typed into a native dialog and encrypted for this Windows account, so the web
/// page, and anything that might ever get to run in it, never sees it.
/// </summary>
internal static class ApiKey
{
    private static string FilePath => Path.Combine(Paths.Profile, "anthropic.key");

    public static string? Load()
    {
        try
        {
            return Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(FilePath), null, DataProtectionScope.CurrentUser));
        }
        catch (Exception e) when (e is IOException or CryptographicException)
        {
            return null; // none saved, or saved by another Windows account
        }
    }

    /// <summary>Asks for a key. Returns whether one was saved.</summary>
    public static bool Ask(IWin32Window owner)
    {
        using var dialog = new Form
        {
            Text = "Add your Anthropic API key", ClientSize = new Size(460, 170), StartPosition = FormStartPosition.CenterParent,
            FormBorderStyle = FormBorderStyle.FixedDialog, MinimizeBox = false, MaximizeBox = false, ShowInTaskbar = false,
        };
        var explanation = new Label
        {
            Text = "Agents run on Claude and are billed to this key. It is stored encrypted on this PC.",
            Bounds = new Rectangle(16, 16, 428, 38),
        };
        var link = new LinkLabel { Text = "Get a key from the Claude Console", Bounds = new Rectangle(16, 56, 428, 22) };
        link.LinkClicked += (_, _) => System.Diagnostics.Process.Start(
            new System.Diagnostics.ProcessStartInfo("https://platform.claude.com/settings/keys") { UseShellExecute = true });
        var input = new TextBox { UseSystemPasswordChar = true, Bounds = new Rectangle(16, 86, 428, 26), AccessibleName = "API key" };
        var save = new Button { Text = "Save", DialogResult = DialogResult.OK, Enabled = false, Bounds = new Rectangle(268, 126, 84, 30) };
        var cancel = new Button { Text = "Cancel", DialogResult = DialogResult.Cancel, Bounds = new Rectangle(360, 126, 84, 30) };
        input.TextChanged += (_, _) => save.Enabled = input.Text.Trim().StartsWith("sk-ant-", StringComparison.Ordinal);
        dialog.Controls.AddRange([explanation, link, input, save, cancel]);
        dialog.AcceptButton = save;
        dialog.CancelButton = cancel;

        if (dialog.ShowDialog(owner) != DialogResult.OK) return false;
        Directory.CreateDirectory(Paths.Profile);
        File.WriteAllBytes(FilePath, ProtectedData.Protect(Encoding.UTF8.GetBytes(input.Text.Trim()), null, DataProtectionScope.CurrentUser));
        return true;
    }
}
