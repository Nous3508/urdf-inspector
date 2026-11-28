using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace UrdfInspector
{
    internal static class Program
    {
        private static string LogPath;
        private static string UserData;

        private static void Log(string text)
        {
            try { File.AppendAllText(LogPath, DateTime.Now.ToString("HH:mm:ss.fff") + " " + text + Environment.NewLine); } catch { }
        }

        [STAThread]
        private static void Main()
        {
            var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var appDir = Path.Combine(localAppData, "URDF Inspector");
            LogPath = Environment.GetEnvironmentVariable("URDF_HOST_LOG") ?? Path.Combine(appDir, "host.log");
            UserData = Environment.GetEnvironmentVariable("URDF_WEBVIEW2_USER_DATA") ?? Path.Combine(appDir, "WebView2");
            try { Directory.CreateDirectory(Path.GetDirectoryName(LogPath)); Directory.CreateDirectory(UserData); } catch { }
            Log("main-start");
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            var form = new Form
            {
                Text = "URDF Inspector",
                Width = 1440,
                Height = 900,
                MinimumSize = new Size(1100, 700),
                StartPosition = FormStartPosition.CenterScreen,
                BackColor = Color.FromArgb(16, 16, 18),
                Icon = LoadIcon(),
            };

            form.AutoScaleMode = AutoScaleMode.None;
            form.WindowState = FormWindowState.Maximized;

            var web = new WebView2 { Dock = DockStyle.Fill };
            form.Controls.Add(web);

            form.Load += async delegate
            {
                Log("form-load");
                try
                {
                    var userData = UserData;
                    var extraArgs = Environment.GetEnvironmentVariable("URDF_WEBVIEW2_ARGS");
                    var browserArgs = "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";
                    if (!string.IsNullOrEmpty(extraArgs)) browserArgs += " " + extraArgs;
                    var options = new CoreWebView2EnvironmentOptions(browserArgs);
                    Log("creating environment, args=" + (browserArgs ?? "none"));
                    var environment = await CoreWebView2Environment.CreateAsync(null, userData, options);
                    Log("environment ready");
                    await web.EnsureCoreWebView2Async(environment);
                    Log("webview ready");

                    var core = web.CoreWebView2;
                    core.Settings.AreDefaultContextMenusEnabled = false;
                    core.Settings.IsStatusBarEnabled = false;
                    core.Settings.AreDevToolsEnabled = true;
                    core.Settings.IsZoomControlEnabled = true;

                    var dist = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "dist");
                    core.SetVirtualHostNameToFolderMapping("urdf.local", dist, CoreWebView2HostResourceAccessKind.Allow);

                    core.NewWindowRequested += (sender, args) =>
                    {
                        args.Handled = true;
                        Uri target;
                        if (Uri.TryCreate(args.Uri, UriKind.Absolute, out target) &&
                            (target.Scheme == Uri.UriSchemeHttp || target.Scheme == Uri.UriSchemeHttps))
                        {
                            try { Process.Start(new ProcessStartInfo(target.AbsoluteUri) { UseShellExecute = true }); }
                            catch { }
                        }
                    };

                    core.DownloadStarting += (sender, args) =>
                    {
                        using (var dialog = new SaveFileDialog
                        {
                            FileName = Path.GetFileName(args.ResultFilePath),
                            Filter = "所有文件 (*.*)|*.*",
                            OverwritePrompt = true,
                        })
                        {
                            if (dialog.ShowDialog(form) == DialogResult.OK)
                            {
                                args.ResultFilePath = dialog.FileName;
                            }
                            else
                            {
                                args.Cancel = true;
                            }
                        }
                    };

                    web.Source = new Uri("https://urdf.local/index.html");
                    Log("source set");
                }
                catch (Exception error)
                {
                    Log("error: " + error);
                    MessageBox.Show(
                        form,
                        "无法启动 WebView2：\n" + error.Message,
                        "URDF Inspector",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error);
                    form.Close();
                }
            };

            Application.Run(form);
        }

        private static Icon LoadIcon()
        {
            var path = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "icon.ico");
            return File.Exists(path) ? new Icon(path) : null;
        }
    }
}