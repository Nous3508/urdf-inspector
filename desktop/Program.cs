using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace UrdfInspector
{
    internal static class Program
    {
        private const string AppUrl = "https://urdf.local/index.html";
        private static string LogPath;
        private static string UserData;
        private static Mutex InstanceMutex;

        private static void Log(string text)
        {
            var line = DateTime.Now.ToString("HH:mm:ss.fff") + " " + text + Environment.NewLine;
            try
            {
                File.AppendAllText(LogPath, line);
                return;
            }
            catch { }
            try
            {
                File.AppendAllText(Path.Combine(Path.GetTempPath(), "urdf-inspector-host.log"), line);
            }
            catch { }
        }

        private static string PickWritable(string[] candidates)
        {
            foreach (var directory in candidates)
            {
                try
                {
                    Directory.CreateDirectory(directory);
                    var probe = Path.Combine(directory, ".write-probe");
                    File.WriteAllText(probe, "ok");
                    File.Delete(probe);
                    return directory;
                }
                catch { }
            }
            return candidates[candidates.Length - 1];
        }

        [STAThread]
        private static void Main(string[] arguments)
        {
            var pendingPackage = arguments.Length > 0 ? arguments[0] : null;
            bool createdNew;
            InstanceMutex = new Mutex(true, "URDFInspector.WebView2", out createdNew);
            if (!createdNew)
            {
                MessageBox.Show("URDF Inspector 已经在运行。", "URDF Inspector", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }

            var appData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var candidates = new[]
            {
                Path.Combine(appData, "URDFInspector", "WebView2"),
                Path.Combine(Path.GetTempPath(), "URDFInspector", "WebView2"),
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "user-data", "WebView2"),
            };
            UserData = PickWritable(candidates);
            LogPath = Path.Combine(Path.GetDirectoryName(UserData), "host.log");
            Log("main-start");
            Log("user-data=" + UserData);
            Log("log=" + LogPath);

            var distIndex = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "dist", "index.html");
            if (!File.Exists(distIndex))
            {
                MessageBox.Show("缺少 dist/index.html。\n请把压缩包完整解压后再运行，不要只复制 exe。", "URDF Inspector", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            try
            {
                var runtimeVersion = CoreWebView2Environment.GetAvailableBrowserVersionString();
                Log("webview2=" + runtimeVersion);
            }
            catch (Exception runtimeError)
            {
                Log("webview2-missing: " + runtimeError.Message);
                var answer = MessageBox.Show(
                    "未检测到 WebView2 Runtime。\n\nWindows 11 和较新的 Windows 10 一般已自带；没有的话需要安装 Microsoft Edge WebView2 Runtime。\n\n是否打开下载页面？",
                    "URDF Inspector",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Warning);
                if (answer == DialogResult.Yes)
                {
                    try { Process.Start(new ProcessStartInfo("https://go.microsoft.com/fwlink/p/?LinkId=2124703") { UseShellExecute = true }); }
                    catch { }
                }
                return;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            var form = new Form
            {
                Text = "URDF Inspector",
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
                    var extraArgs = Environment.GetEnvironmentVariable("URDF_WEBVIEW2_ARGS");
                    var browserArgs = "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";
                    if (!string.IsNullOrEmpty(extraArgs)) browserArgs += " " + extraArgs;
                    var options = new CoreWebView2EnvironmentOptions(browserArgs);
                    Log("creating environment");
                    var environment = await CoreWebView2Environment.CreateAsync(null, UserData, options);
                    Log("environment ready");
                    await web.EnsureCoreWebView2Async(environment);
                    Log("webview ready");

                    var core = web.CoreWebView2;
                    core.Settings.AreDefaultContextMenusEnabled = false;
                    core.Settings.IsStatusBarEnabled = false;
                    core.Settings.AreDevToolsEnabled = Environment.GetEnvironmentVariable("URDF_DEVTOOLS") == "1";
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

                    core.WebMessageReceived += (sender, args) =>
                    {
                        // Wait until React has subscribed. Navigation completion can precede the listener.
                        if (string.IsNullOrEmpty(pendingPackage) || args.Source != AppUrl ||
                            args.WebMessageAsJson != "\"urdf-inspector-ready\"")
                        {
                            return;
                        }
                        var package = pendingPackage;
                        pendingPackage = null;
                        SendInitialPackage(core, package);
                    };

                    web.Source = new Uri(AppUrl);
                    Log("source set");
                }
                catch (Exception error)
                {
                    Log("error: " + error);
                    MessageBox.Show(
                        form,
                        "无法启动 WebView2：\n" + error.Message +
                        "\n\n数据目录：" + UserData +
                        "\n日志：" + LogPath,
                        "URDF Inspector",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error);
                    form.Close();
                }
            };

            Application.Run(form);
        }

        // Studio passes a path on first launch. Read only that local package, once.
        private static void SendInitialPackage(CoreWebView2 core, string path)
        {
            try
            {
                var file = new FileInfo(path);
                var extension = file.Extension.ToLowerInvariant();
                if (extension != ".zip" && extension != ".urdf" && extension != ".xacro")
                {
                    return;
                }

                // Keep the Base64 message bounded. Larger models can be opened directly in the viewer.
                const long maxBytes = 80L * 1024 * 1024;
                byte[] bytes;
                using (var stream = file.OpenRead())
                {
                    if (stream.Length == 0 || stream.Length > maxBytes)
                    {
                        Log("initial-package-empty-or-too-large");
                        return;
                    }
                    using (var reader = new BinaryReader(stream))
                    {
                        bytes = reader.ReadBytes((int)stream.Length);
                    }
                }
                var name = file.Name.Replace("\\", "\\\\").Replace("\"", "\\\"");
                var payload = "{\"type\":\"urdf-studio-open\",\"name\":\"" +
                              name + "\",\"data\":\"" + Convert.ToBase64String(bytes) + "\"}";
                core.PostWebMessageAsJson(payload);
            }
            catch (Exception error)
            {
                Log("initial-package-error: " + error.Message);
            }
        }

        private static Icon LoadIcon()
        {
            var path = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "icon.ico");
            return File.Exists(path) ? new Icon(path) : null;
        }
    }
}