using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class Folio
{
    internal const string Title = "Folio";

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr FindWindow(string className, string windowName);

    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr window);

    [DllImport("user32.dll")]
    static extern bool ShowWindowAsync(IntPtr window, int command);

    [DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr window);

    [STAThread]
    static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        int port;
        if (!int.TryParse(Environment.GetEnvironmentVariable("PAPER_PORT") ?? "4317", out port) || port < 1 || port > 65535)
        {
            MessageBox.Show("Invalid local port.\n本地端口设置无效。", Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        bool first;
        using (var instance = new Mutex(true, "Local\\PaperWorkbench.Folio." + port, out first))
        {
            if (!first)
            {
                var window = FindWindow(null, Title);
                if (window != IntPtr.Zero)
                {
                    if (IsIconic(window)) ShowWindowAsync(window, 9);
                    SetForegroundWindow(window);
                }
                return;
            }

            try
            {
                if (IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners().Any(listener => listener.Port == port))
                {
                    MessageBox.Show("The local port is in use. Close the previous instance and reopen Folio.\n本地端口正在使用。若旧版论文工作台正在运行，请关闭旧版启动窗口，再双击打开 Folio。",
                        Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
                    return;
                }
                using (var window = new WorkspaceWindow(port)) Application.Run(window);
            }
            finally { instance.ReleaseMutex(); }
        }
    }
}

sealed class WorkspaceWindow : Form
{
    readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill, Visible = false };
    readonly string origin;
    readonly int port;
    Process server;
    bool chinese;
    bool desktopReady;
    bool closing;
    bool mayClose;
    TaskCompletionSource<bool> saveResult;

    public WorkspaceWindow(int port)
    {
        this.port = port;
        origin = "http://127.0.0.1:" + port;
        Text = Folio.Title;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Dpi;
        MinimumSize = new Size(760, 520);
        var screen = Screen.PrimaryScreen.WorkingArea.Size;
        Size = new Size(Math.Min(screen.Width, 1280), Math.Min(screen.Height, 850));
        BackColor = Color.FromArgb(246, 247, 243);
        Controls.Add(new Label { Text = "Folio", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter,
            ForeColor = Color.FromArgb(23, 43, 59), Font = new Font("Microsoft YaHei UI", 13) });
        Controls.Add(view);
        Shown += OpenWorkspace;
    }

    async void OpenWorkspace(object sender, EventArgs e)
    {
        try
        {
            await StartServer();
            if (IsDisposed) return;
            var data = Environment.GetEnvironmentVariable("PAPER_DATA_DIR") ??
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PaperWorkbench");
            var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(data, "desktop-webview"));
            if (IsDisposed) return;
            await view.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;
            var web = view.CoreWebView2;
            web.Settings.AreDevToolsEnabled = false;
            web.Settings.AreDefaultContextMenusEnabled = false;
            web.Settings.AreHostObjectsAllowed = false;
            web.NavigationStarting += (source, args) => { args.Cancel = !IsWorkspace(args.Uri); };
            web.SourceChanged += (source, args) => { if (args.IsNewDocument) desktopReady = false; };
            web.NewWindowRequested += OpenExternalLink;
            web.WebMessageReceived += ReceiveMessage;
            await web.AddScriptToExecuteOnDocumentCreatedAsync("Object.defineProperty(window, 'folioDesktop', { value: true });");
            if (IsDisposed) return;
            view.BringToFront();
            view.Visible = true;
            web.Navigate(origin);
        }
        catch (Exception error)
        {
            if (IsDisposed) return;
            var message = error is WebView2RuntimeNotFoundException
                ? "Install Microsoft Edge WebView2 Runtime and reopen Folio.\n需要安装 Microsoft Edge WebView2 Runtime。安装后请重新打开 Folio。"
                : "Unable to open Folio.\n无法打开 Folio。" + Environment.NewLine + error.Message;
            MessageBox.Show(this, message, Folio.Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            mayClose = true;
            Close();
        }
    }

    async Task StartServer()
    {
        var folder = AppDomain.CurrentDomain.BaseDirectory;
        var start = new ProcessStartInfo(Path.Combine(folder, "runtime", "node.exe"), "dist-server/index.mjs")
        {
            WorkingDirectory = folder,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };
        start.EnvironmentVariables["PAPER_PORT"] = port.ToString(CultureInfo.InvariantCulture);
        start.EnvironmentVariables["PAPER_DESKTOP"] = "1";
        var ready = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        server = new Process { StartInfo = start, EnableRaisingEvents = true };
        server.OutputDataReceived += (sender, args) => {
            if (args.Data == "论文工作台 " + origin) ready.TrySetResult(true);
        };
        server.ErrorDataReceived += (sender, args) => { };
        server.Exited += (sender, args) => ready.TrySetResult(false);
        server.Start();
        server.BeginOutputReadLine();
        server.BeginErrorReadLine();
        if (await Task.WhenAny(ready.Task, Task.Delay(12000)) != ready.Task || !await ready.Task)
            throw new InvalidOperationException("Unable to start the local service. Check the installation, data folder and port.\n本地服务启动失败。请检查安装目录、数据目录及端口是否可用。");
    }

    bool IsWorkspace(string address)
    {
        Uri uri;
        return Uri.TryCreate(address, UriKind.Absolute, out uri) && uri.GetLeftPart(UriPartial.Authority) == origin;
    }

    void OpenExternalLink(object sender, CoreWebView2NewWindowRequestedEventArgs args)
    {
        args.Handled = true;
        Uri uri;
        if (!args.IsUserInitiated || !Uri.TryCreate(args.Uri, UriKind.Absolute, out uri) ||
            (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp)) return;
        try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception)
        {
            MessageBox.Show(this, chinese ? "无法打开系统浏览器。" : "Could not open your web browser.", Folio.Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
    }

    void ReceiveMessage(object sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (!IsWorkspace(args.Source)) return;
        switch (args.TryGetWebMessageAsString())
        {
            case "language:zh-CN": chinese = true; break;
            case "language:en": chinese = false; break;
            case "desktop-ready": desktopReady = true; break;
            case "close-ready": if (saveResult != null) saveResult.TrySetResult(true); break;
            case "close-blocked": if (saveResult != null) saveResult.TrySetResult(false); break;
        }
    }

    protected override async void OnFormClosing(FormClosingEventArgs args)
    {
        base.OnFormClosing(args);
        if (mayClose || !desktopReady || args.CloseReason == CloseReason.WindowsShutDown) return;
        args.Cancel = true;
        if (closing) return;
        closing = true;
        saveResult = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        try
        {
            await view.ExecuteScriptAsync("window.dispatchEvent(new Event('folio:close'))");
            mayClose = await Task.WhenAny(saveResult.Task, Task.Delay(8000)) == saveResult.Task && await saveResult.Task;
        }
        catch (InvalidOperationException) { }
        finally { closing = false; saveResult = null; }

        if (mayClose) Close();
        else MessageBox.Show(this, chinese ? "Folio 还没有确认保存。请检查稿件的保存状态后重试关闭。"
            : "Folio could not confirm your changes were saved. Check your draft before closing.",
            Folio.Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && server != null)
        {
            view.Dispose();
            try
            {
                if (!server.HasExited)
                {
                    server.StandardInput.Close();
                    if (!server.WaitForExit(3000)) server.Kill();
                }
            }
            catch (InvalidOperationException) { }
            catch (IOException) { }
            finally { server.Dispose(); server = null; }
        }
        base.Dispose(disposing);
    }
}
