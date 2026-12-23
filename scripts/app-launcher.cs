using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

static class Program
{
    [STAThread]
    static int Main()
    {
        try
        {
            string dir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            string exe = Path.Combine(dir, "NFA-Hub.exe");
            if (!File.Exists(exe))
            {
                MessageBox.Show("NFA-Hub.exe должен лежать в той же папке.", "NFA Hub — Приложение", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return 1;
            }
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = exe;
            psi.Arguments = "--app";
            psi.WorkingDirectory = dir;
            psi.UseShellExecute = false;
            Process.Start(psi);
            return 0;
        }
        catch (Exception ex)
        {
            try { MessageBox.Show(ex.Message, "NFA Hub — Приложение", MessageBoxButtons.OK, MessageBoxIcon.Error); } catch { }
            return 1;
        }
    }
}
