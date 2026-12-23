using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Net;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

static class Program
{
    private static string baseUrl = "http://127.0.0.1:3000";
    private static string mainExe = "";
    private static int lastId = -1;
    private static int failCount = 0;
    private static NotifyIcon tray;
    private static System.Windows.Forms.Timer poll;

    [STAThread]
    static void Main(string[] args)
    {
        bool created;
        Mutex mutex = new Mutex(true, "Local\\NFAHubTray", out created);
        if (!created) return;
        if (args.Length > 0) baseUrl = args[0].TrimEnd('/');
        if (args.Length > 1) mainExe = args[1];
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        var menu = new ContextMenuStrip();
        menu.Items.Add("Открыть NFA Hub", null, OnOpen);
        menu.Items.Add("Остановить NFA Hub", null, OnStop);
        var auto = new ToolStripMenuItem("Автозапуск при входе Windows");
        auto.Checked = IsAutostart();
        auto.Click += OnAuto;
        menu.Items.Add(auto);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Выход", null, OnExit);
        tray = new NotifyIcon();
        try { tray.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { tray.Icon = SystemIcons.Application; }
        tray.Text = "NFA Hub — локальный радар";
        tray.ContextMenuStrip = menu;
        tray.Visible = true;
        tray.BalloonTipClicked += OnOpen;
        tray.DoubleClick += OnOpen;
        poll = new System.Windows.Forms.Timer();
        poll.Interval = 2500;
        poll.Tick += delegate { Poll(); };
        poll.Start();
        Poll();
        Application.Run();
    }

    private static void Poll()
    {
        try
        {
            string path = baseUrl + "/api/tray/notifications" + (lastId < 0 ? "" : "?after=" + lastId);
            using (var wc = new WebClient())
            {
                wc.Encoding = System.Text.Encoding.UTF8;
                string text = wc.DownloadString(path);
                var got = new List<string[]>();
                int latest = lastId;
                foreach (string raw in text.Split(new char[] { '\n' }, StringSplitOptions.RemoveEmptyEntries))
                {
                    string line = raw.TrimEnd('\r');
                    string[] p = line.Split('\t');
                    if (p.Length < 2) continue;
                    if (p[0] == "latest") { int id; if (int.TryParse(p[1], out id)) latest = id; continue; }
                    if (p.Length >= 4) got.Add(p);
                }
                if (got.Count > 0)
                {
                    if (got.Count == 1) Show(got[0][2], got[0][3]);
                    else
                    {
                        var titles = new List<string>();
                        foreach (var g in got) { if (titles.Count < 4) titles.Add(g[2]); }
                        Show("NFA Hub: " + got.Count + " новых уведомлений", string.Join(" · ", titles.ToArray()) + ". Открой NFA Hub, чтобы посмотреть все.");
                    }
                }
                lastId = latest;
            }
            failCount = 0;
        }
        catch {
            failCount += 1;
            if (failCount >= 6)
            {
                try { tray.Visible = false; } catch { }
                Application.Exit();
            }
        }
    }

    private static void Show(string title, string body)
    {
        try
        {
            tray.BalloonTipTitle = title;
            tray.BalloonTipText = body;
            tray.ShowBalloonTip(5500);
            try { System.Media.SystemSounds.Asterisk.Play(); } catch { }
        }
        catch { }
    }

    private static void OnOpen(object sender, EventArgs e)
    {
        try { Process.Start(new ProcessStartInfo(baseUrl) { UseShellExecute = true }); } catch { }
    }

    private static void OnStop(object sender, EventArgs e)
    {
        try
        {
            using (var wc = new WebClient())
            {
                wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                wc.UploadString(baseUrl + "/api/shutdown", "POST", "{}");
            }
            Show("NFA Hub остановлен", "Веб-сервер и сканер выключены.");
        }
        catch { }
    }

    private static void OnExit(object sender, EventArgs e)
    {
        try { tray.Visible = false; } catch { }
        Application.Exit();
    }

    private static bool IsAutostart()
    {
        try { return Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run", "NFAHub", null) != null; }
        catch { return false; }
    }

    private static void OnAuto(object sender, EventArgs e)
    {
        try
        {
            var mi = (ToolStripMenuItem)sender;
            if (IsAutostart()) { using (var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true)) { if (k != null) k.DeleteValue("NFAHub", false); } }
            else if (mainExe.Length > 0) Registry.SetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run", "NFAHub", "\"" + mainExe + "\"", RegistryValueKind.String);
            mi.Checked = IsAutostart();
        }
        catch { }
    }
}