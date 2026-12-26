// Separate test host for the actual release assembly. Never compiled into Setup.
// Its process-private registry hive lives beside this helper in a disposable directory.
using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

class PackagedInstallTest
{
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode)]
    static extern int RegLoadAppKey(string path, out SafeRegistryHandle handle, int rights, int options, int reserved);
    [DllImport("advapi32.dll")]
    static extern int RegOverridePredefKey(IntPtr key, SafeRegistryHandle replacement);

    static void Check(bool ok, string message)
    {
        if (!ok) throw new InvalidOperationException(message);
    }

    static T Field<T>(Window w, string name)
    {
        return (T)w.GetType().GetField(name, BindingFlags.Instance | BindingFlags.NonPublic).GetValue(w);
    }

    static string Read(string key, string value)
    {
        using (var k = Registry.CurrentUser.OpenSubKey(key))
            return k == null ? null : k.GetValue(value) as string;
    }

    static async Task Run(string source, string version, string target, bool upgrade)
    {
        const string uninstall = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\HalfHarness";
        const string menu = @"Software\Classes\Directory\";
        Check(Read(uninstall, "InstallLocation") == (upgrade ? target : null), "Unexpected install location in test hive");
        // Older released installers do not retry a transient image lock.
        // Wait without truncating the file, before entering their modal UI.
        if (upgrade && !version.Contains("-beta."))
        {
            string image = Path.Combine(target, "Half Harness.exe");
            for (int i = 0; ; i++)
            {
                try { using (File.Open(image, FileMode.Open, FileAccess.Write, FileShare.None)) { } break; }
                catch (IOException) { if (i >= 40) throw; }
                await Task.Delay(200);
            }
        }
        var assembly = Assembly.LoadFile(source);
        var type = assembly.GetType("HalfHarnessSetup.SetupWindow", true);
        var w = (Window)Activator.CreateInstance(type, false, source, null, 0);
        w.ShowInTaskbar = false;
        w.ShowActivated = false;
        w.Opacity = 0;
        w.Show();
        w.UpdateLayout();
        var path = Field<TextBox>(w, "_pathBox");
        if (upgrade) Check(path.Text == target, "Installer did not detect previous location");
        path.Text = target;
        // Shell folder shortcuts are covered by installer-check.cs in temporary folders.
        Field<CheckBox>(w, "_chkDesktop").IsChecked = false;
        Field<CheckBox>(w, "_chkStartMenu").IsChecked = false;
        Field<CheckBox>(w, "_chkContextMenu").IsChecked = true;
        Check(path.Text == target && w.Title.Contains(version), "Unexpected destination or version");
        type.GetMethod("StartInstallAsync", BindingFlags.NonPublic | BindingFlags.Instance).Invoke(w, null);
        while (Field<bool>(w, "_busy")) await Task.Delay(100);
        string exe = Path.Combine(target, "Half Harness.exe");
        string remove = Path.Combine(target, "Uninstall.exe");
        Check(File.Exists(exe) && File.Exists(remove), "Missing app or uninstaller");
        Check(Read(uninstall, "DisplayVersion") == version, "Wrong registered version");
        Check(Read(uninstall, "InstallLocation") == target, "Wrong registered folder");
        Check(Read(uninstall, "UninstallString") == "\"" + remove + "\" --uninstall", "Unexpected uninstall command");
        foreach (var folder in new [] { "", @"Background\" })
        {
            string key = menu + folder + @"shell\HalfHarness";
            Check(Read(key, "Icon") == exe, "Incorrect menu icon");
            Check(Read(key + @"\command", "") == "\"" + exe + "\" \"" + (folder == "" ? "%1" : "%V") + "\"", "Incorrect menu command");
        }
        w.Close();
        Console.WriteLine("Setup " + version + " passed: install, private registry, uninstaller and both menu commands.");
    }

    [STAThread]
    public static int Main(string[] args)
    {
        string dir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        Check(dir == Directory.GetCurrentDirectory() && Path.GetFileName(dir).StartsWith("hh-installed-"), "Use the separate test runner");
        string target = Path.Combine(dir, "安装验收 HH");
        SafeRegistryHandle handle;
        int error = RegLoadAppKey(Path.Combine(dir, "test.dat"), out handle, 0xF003F, 1, 0);
        Check(error == 0 && !handle.IsInvalid, "Cannot open isolated registry hive: " + error);
        using (var hive = RegistryKey.FromHandle(handle))
        {
            string marker = Guid.NewGuid().ToString("N");
            hive.SetValue("TestOnly", marker);
            Check(RegOverridePredefKey(new IntPtr(unchecked((int)0x80000001)), handle) == 0, "HKCU isolation failed");
            Check(marker.Equals(Registry.CurrentUser.GetValue("TestOnly")), "Unexpected HKCU");
            var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
            app.Startup += async (s,e) => {
                try {
                    Check(await Task.Run(() => marker.Equals(Registry.CurrentUser.GetValue("TestOnly"))), "Worker hive mismatch");
                    await Run(args[0], args[1], target, args[2] == "upgrade");
                    app.Shutdown(0);
                } catch (Exception ex) { Console.Error.WriteLine(ex); app.Shutdown(1); }
            };
            return app.Run();
        }
    }
}
