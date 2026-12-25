using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net.Sockets;
using System.Reflection;
using System.Threading;

static class Program
{
    private static int Port = 3000;
    private static string appDir;

    [STAThread]
    static int Main(string[] args)
    {
        try
        {
            appDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NFAHub");
            Directory.CreateDirectory(appDir);
            EnsureExtracted();
            PrepareEnv();
            Port = ReadPort();
            if (!IsPortOpen())
            {
                // Запускаем через run-hidden.bat: он перенаправляет вывод в файлы, а не в pipe,
                // иначе после закрытия маленького лаунчера дочерний Node ловит EPIPE и падает.
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = "cmd.exe";
                psi.Arguments = "/c \"\"" + Path.Combine(appDir, "run-hidden.bat") + "\"\"";
                psi.WorkingDirectory = appDir;
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.WindowStyle = ProcessWindowStyle.Hidden;
                Process.Start(psi);
                for (int i = 0; i < 120 && !IsPortOpen(); i++) Thread.Sleep(250);
            }
            StartTray();
            if (args.Length > 0 && (args[0] == "--app" || args[0] == "--app-mode")) StartAppWindow();
            else Process.Start(new ProcessStartInfo("http://127.0.0.1:" + Port) { UseShellExecute = true });
            return 0;
        }
        catch (Exception ex)
        {
            try { File.WriteAllText(Path.Combine(Path.GetTempPath(), "NFA-Hub-launcher-error.txt"), ex.ToString()); } catch { }
            return 1;
        }
    }

    private static void StartAppWindow()
    {
        try
        {
            string url = "http://127.0.0.1:" + Port;
            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string[] candidates = new string[] {
                Path.Combine(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(pf, "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(pf86, "Google", "Chrome", "Application", "chrome.exe")
            };
            string browser = null;
            foreach (string c in candidates) { if (File.Exists(c)) { browser = c; break; } }
            if (browser == null) { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); return; }
            string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NFAHub", "browser-profile");
            Directory.CreateDirectory(profile);
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = browser;
            psi.Arguments = "--app=" + url + " --user-data-dir=\"" + profile + "\" --no-first-run --no-default-browser-check --window-size=1440,1000";
            psi.UseShellExecute = false;
            psi.WorkingDirectory = appDir;
            Process.Start(psi);
        }
        catch { try { Process.Start(new ProcessStartInfo("http://127.0.0.1:" + Port) { UseShellExecute = true }); } catch { } }
    }

    private static void StartTray()
    {
        try
        {
            string trayPath = Path.Combine(appDir, "NFA-Hub-tray.exe");
            if (!File.Exists(trayPath)) return;
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = trayPath;
            psi.Arguments = "\"" + ("http://127.0.0.1:" + Port) + "\" \"" + Assembly.GetExecutingAssembly().Location + "\"";
            psi.WorkingDirectory = appDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            Process.Start(psi);
        }
        catch { }
    }

    private static void EnsureExtracted()
    {
        string exe = Assembly.GetExecutingAssembly().Location;
        using (FileStream fs = new FileStream(exe, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
        {
            if (fs.Length < 16) throw new Exception("Bad executable");
            long dataEnd = fs.Length;
            long certOffset = GetCertificateTableOffset(fs);
            if (certOffset > 0 && certOffset < fs.Length) dataEnd = certOffset;
            long payloadLen = 0;
            long offset = -1;
            // Authenticode appends its certificate table on an 8-byte boundary, so 0..7
            // padding bytes can sit between the payload trailer and the certificate.
            for (int pad = 0; pad < 8 && offset < 0; pad++)
            {
                long end = dataEnd - pad;
                if (end < 16) break;
                byte[] lenBytes = ReadAt(fs, end - 8, 8);
                long candidate = BitConverter.ToInt64(lenBytes, 0);
                if (candidate <= 0 || candidate > end - 8) continue;
                long candidateOffset = end - 8 - candidate;
                if (IsZipHeader(fs, candidateOffset)) { payloadLen = candidate; offset = candidateOffset; }
            }
            if (offset < 0) throw new Exception("Bad payload length");
            string marker = Path.Combine(appDir, "payload.version");
            string version = payloadLen.ToString() + "-" + offset.ToString();
            bool need = !File.Exists(marker) || File.ReadAllText(marker).Trim() != version
                || !File.Exists(Path.Combine(appDir, "node.exe"))
                || !File.Exists(Path.Combine(appDir, "web", "dist", "index.html"));
            if (!need) return;
            byte[] buf = new byte[payloadLen];
            fs.Seek(offset, SeekOrigin.Begin);
            int read = 0;
            while (read < buf.Length) { int n = fs.Read(buf, read, buf.Length - read); if (n <= 0) throw new Exception("Bad payload"); read += n; }
            using (ZipArchive zip = new ZipArchive(new MemoryStream(buf), ZipArchiveMode.Read))
            {
                foreach (ZipArchiveEntry entry in zip.Entries)
                {
                    if (string.IsNullOrEmpty(entry.Name)) continue;
                    string dest = Path.GetFullPath(Path.Combine(appDir, entry.FullName.Replace('/', Path.DirectorySeparatorChar)));
                    if (!dest.StartsWith(appDir, StringComparison.OrdinalIgnoreCase)) continue;
                    // .env не лежит в архиве — настройки пользователя не затираются; на всякий случай защищаемся
                    if (entry.Name == ".env" && File.Exists(dest)) continue;
                    string dir = Path.GetDirectoryName(dest);
                    if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                    try { if (File.Exists(dest)) File.SetAttributes(dest, FileAttributes.Normal); entry.ExtractToFile(dest, true); } catch (IOException) { }
                }
            }
            File.WriteAllText(marker, version);
        }
    }

    private static int ReadPort()
    {
        try
        {
            string cfg = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "NFAHub", ".env");
            if (File.Exists(cfg)) foreach (string line in File.ReadAllLines(cfg))
            {
                string s = line.Trim();
                if (s.StartsWith("PORT=")) { int p; if (int.TryParse(s.Substring(5).Trim(), out p) && p > 0 && p < 65536) return p; }
            }
        }
        catch { }
        return 3000;
    }

    // Настройки храним в %APPDATA%\NFAHub\.env; старый .env из папки программы переносим.
    private static void PrepareEnv()
    {
        try
        {
            string cfgDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "NFAHub");
            Directory.CreateDirectory(cfgDir);
            string env = Path.Combine(cfgDir, ".env");
            string legacy = Path.Combine(appDir, ".env");
            string example = Path.Combine(appDir, ".env.example");
            if (!File.Exists(env) && File.Exists(legacy)) File.Copy(legacy, env, true);
            if (!File.Exists(env) && File.Exists(example)) File.Copy(example, env, true);
        }
        catch { }
    }


    private static byte[] ReadAt(FileStream fs, long position, int count)
    {
        byte[] data = new byte[count];
        fs.Seek(position, SeekOrigin.Begin);
        int n = 0;
        while (n < count) { int r = fs.Read(data, n, count - n); if (r <= 0) break; n += r; }
        return data;
    }

    private static bool IsZipHeader(FileStream fs, long offset)
    {
        if (offset < 0 || offset + 4 > fs.Length) return false;
        byte[] h = ReadAt(fs, offset, 4);
        return h[0] == 0x50 && h[1] == 0x4B && h[2] == 0x03 && h[3] == 0x04;
    }

    // The Authenticode certificate table is at the end of the file, addressed in the PE
    // optional header's security data directory. The portable payload trailer sits before it.
    private static long GetCertificateTableOffset(FileStream fs)
    {
        try
        {
            byte[] dos = ReadAt(fs, 0x3C, 4);
            int pe = BitConverter.ToInt32(dos, 0);
            if (pe <= 0 || pe + 24 > fs.Length) return 0;
            byte[] sig = ReadAt(fs, pe, 4);
            if (sig[0] != 0x50 || sig[1] != 0x45 || sig[2] != 0 || sig[3] != 0) return 0;
            int magic = BitConverter.ToUInt16(ReadAt(fs, pe + 24, 2), 0);
            int dirOffset = pe + 24 + (magic == 0x20B ? 112 : 96) + 32;
            byte[] dd = ReadAt(fs, dirOffset, 8);
            uint off = BitConverter.ToUInt32(dd, 0);
            uint size = BitConverter.ToUInt32(dd, 4);
            if (off == 0 || size == 0 || (long)off >= fs.Length) return 0;
            return (long)off;
        }
        catch { return 0; }
    }

    private static long ReadInt64(Stream s)
    {
        byte[] b = new byte[8]; int n = 0;
        while (n < 8) { int r = s.Read(b, n, 8 - n); if (r <= 0) throw new Exception("read"); n += r; }
        return BitConverter.ToInt64(b, 0);
    }

    private static bool IsPortOpen()
    {
        try
        {
            using (TcpClient c = new TcpClient())
            {
                IAsyncResult ar = c.BeginConnect("127.0.0.1", Port, null, null);
                if (!ar.AsyncWaitHandle.WaitOne(250)) return false;
                c.EndConnect(ar);
                return true;
            }
        }
        catch { return false; }
    }

    private static void AppendLog(string name, string line)
    {
        try { File.AppendAllText(Path.Combine(appDir, name), line + "\n"); } catch { }
    }
}