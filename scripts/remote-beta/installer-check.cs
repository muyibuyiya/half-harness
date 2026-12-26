// Test compilation only. Names in this namespace replace system side effects
// in Program.cs at compile time. No test switches are built into Setup.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;

namespace HalfHarnessSetup
{
    internal static class Environment
    {
        public enum SpecialFolder { DesktopDirectory, Programs, LocalApplicationData, ApplicationData }
        public static string GetFolderPath(SpecialFolder folder)
        {
            return Path.Combine(Directory.GetCurrentDirectory(), folder.ToString());
        }
    }

    internal sealed class Registry : IDisposable
    {
        public static readonly Registry CurrentUser = new Registry();
        readonly Dictionary<string, Registry> keys = new Dictionary<string, Registry>();
        readonly Dictionary<string, object> data = new Dictionary<string, object>();
        public Registry OpenSubKey(string name) { return keys.ContainsKey(name) ? keys[name] : null; }
        public Registry CreateSubKey(string name) { return OpenSubKey(name) ?? (keys[name] = new Registry()); }
        public void DeleteSubKeyTree(string name, bool fail) { keys.Remove(name); }
        public void SetValue(string name, object value, params object[] rest) { data[name] = value; }
        public object GetValue(string name) { return data.ContainsKey(name) ? data[name] : null; }
        public void Dispose() {}
    }

    internal sealed class Process
    {
        public static Process[] Others = new Process[0];
        public static ProcessStartInfo Restart;
        public static Process GetCurrentProcess() { return new Process(); }
        public static Process[] GetProcessesByName(string name) { return Others; }
        public static Process GetProcessById(int id) { return Others.Single(p => p.Id == id); }
        public static void Start(ProcessStartInfo info) { Restart = info; }
        public int Id;
        public string FileName;
        public Process MainModule { get { return this; } }
        public bool HasExited;
        public bool WaitForExit(int timeout) { return HasExited = true; }
        public void CloseMainWindow() { HasExited = true; }
        public void Kill() { HasExited = true; }
    }

    internal static class MessageBox
    {
        public static void Show(string message, string title, MessageBoxButton button, MessageBoxImage icon)
        {
            throw new Exception(message);
        }
    }

    internal static class InstallerCheck
    {
        static void Require(bool valid, string message)
        {
            if (!valid) throw new InvalidOperationException(message);
        }
        static IEnumerable<T> Children<T>(DependencyObject parent) where T : DependencyObject
        {
            for (var i = 0; i < VisualTreeHelper.GetChildrenCount(parent); i++)
            {
                var child = VisualTreeHelper.GetChild(parent, i);
                if (child is T) yield return (T)child;
                foreach (var item in Children<T>(child)) yield return item;
            }
        }
        static Button ButtonFor(Window window, string label)
        {
            return Children<Button>(window).FirstOrDefault(b => label.Equals(b.Content));
        }
        static void Click(Window window, string label)
        {
            var button = ButtonFor(window, label);
            Require(button != null && button.IsEnabled && button.ActualHeight > 0, "Missing button " + label);
            button.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
        }
        static SetupWindow Open(string source, string update)
        {
            var window = new SetupWindow(false, source, update, update == null ? 0 : 17);
            window.ShowInTaskbar = false;
            window.ShowActivated = false;
            window.Opacity = 0;
            window.Show();
            window.UpdateLayout();
            return window;
        }
        static void VerifyLink(string path, string target)
        {
            Require(File.Exists(path), "Missing link " + path);
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic link = shell.CreateShortcut(path);
            Require(string.Equals((string)link.TargetPath, target, StringComparison.OrdinalIgnoreCase), "Wrong shortcut target");
            Require(string.Equals((string)link.WorkingDirectory, Path.GetDirectoryName(target), StringComparison.OrdinalIgnoreCase), "Wrong working directory");
            Require(string.Equals(((string)link.IconLocation).Replace(", ", ","), target + ",0", StringComparison.OrdinalIgnoreCase), "Wrong shortcut icon");
        }
        static void Verify(string target, bool beta)
        {
            var exe = Path.Combine(target, "Half Harness.exe");
            var uninstall = Path.Combine(target, "Uninstall.exe");
            var start = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Half Harness");
            VerifyLink(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Half Harness.lnk"), exe);
            VerifyLink(Path.Combine(start, "Half Harness.lnk"), exe);
            VerifyLink(Path.Combine(start, "卸载 Half Harness.lnk"), uninstall);
            Require(File.Exists(exe) && File.Exists(uninstall), "Missing executable");
            var info = Registry.CurrentUser.OpenSubKey(AppMeta.UninstallRegKey);
            Require(target.Equals(info.GetValue("InstallLocation")) && AppMeta.Version.Equals(info.GetValue("DisplayVersion")), "Install metadata");
            Require(("\"" + uninstall + "\" --uninstall").Equals(info.GetValue("UninstallString")), "Uninstall command");
            var menu = Registry.CurrentUser.OpenSubKey(AppMeta.DirMenuKey + @"\command");
            Require(("\"" + exe + "\" \"%1\"").Equals(menu.GetValue("")), "Folder menu command");
            var flags = File.ReadAllText(Path.Combine(target, "resources/app/package.json"));
            Require(flags.Contains("\"hhUnifiedRelay\": true") == beta && flags.Contains("\"hhRemoteBeta\": true") == beta, "Unexpected channel");
        }
        static async Task Install(string target, string source, bool upgrade)
        {
            GeneratedVersion.IsBeta = upgrade;
            var window = Open(source, null);
            string label = AppMeta.Version + (upgrade ? " · Beta" : " · 正式版");
            Require(window.Title.Contains(label) && Children<TextBlock>(window).Any(x => x.Text == label), "Channel label");
            var field = Children<TextBox>(window).Single();
            if (upgrade) Require(field.Text == target, "Update did not select previous directory");
            else field.Text = target;
            Require(Children<CheckBox>(window).Count(c => c.IsChecked == true) == 3, "Install options");
            Click(window, upgrade ? "立即更新" : "立即安装");
            while (ButtonFor(window, "完成") == null) await Task.Delay(100);
            window.UpdateLayout();
            Verify(target, upgrade);
            Click(window, "完成");
        }
        static async Task Run(string stable, string beta)
        {
            var target = Path.Combine(Directory.GetCurrentDirectory(), "验收 HH");
            await Install(target, stable, false);
            Console.WriteLine("WPF fresh install and three real Windows shortcuts passed");
            string sentinel = Path.Combine(target, "preserve.txt");
            File.WriteAllText(sentinel, "keep");
            var other = new Process { Id = 17, FileName = Path.Combine(target + " test", AppMeta.ExeName) };
            var actual = new Process { Id = 18, FileName = Path.Combine(target, AppMeta.ExeName) };
            Process.Others = new [] { other, actual };
            // Reproduce the temporary image lock after the original process exits.
            var image = Path.Combine(target, AppMeta.ExeName);
            using (var hold = File.Open(image, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                var release = Task.Run(async () => { await Task.Delay(1000); hold.Dispose(); });
                await Install(target, beta, true);
                await release;
            }
            Console.WriteLine("Transient executable lock released, upgrade completed");
            Require(!other.HasExited && actual.HasExited, "Wrong process selected during install");
            Console.WriteLine("WPF same-folder upgrade, shortcuts and launch paths passed");
            actual.HasExited = false;
            GeneratedVersion.IsBeta = false;
            var silent = Open(stable, target);
            while (silent.IsVisible) await Task.Delay(100);
            Verify(target, false);
            Require(!other.HasExited && actual.HasExited, "Wrong process selected during auto-update");
            Require(Process.Restart != null && Process.Restart.FileName == actual.FileName && Process.Restart.WorkingDirectory == target, "Restart path");
            Require(File.ReadAllText(sentinel) == "keep", "Unrelated file changed");
            Console.WriteLine("Silent update, reused PID isolation and restart target passed");
            using (var hold = File.Open(image, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                var size = hold.Length;
                bool blocked = false;
                try { await Task.Run(() => InstallFiles.CheckExecutables(target)); }
                catch (IOException ex) { blocked = ex.Message.Contains("文件仍被占用"); }
                Require(blocked && size > 0 && hold.Length == size, "Locked executable was not preserved");
            }
            Console.WriteLine("Persistent executable lock stopped preflight without truncation");
        }

        [STAThread]
        public static int Main(string[] args)
        {
            Require(Path.GetFileName(Directory.GetCurrentDirectory()).StartsWith("hh-setup-test-"), "Use the disposable test runner");
            var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
            app.Startup += async (s, e) => {
                try { await Run(args[0], args[1]); app.Shutdown(0); }
                catch (Exception ex) { Console.Error.WriteLine(ex); app.Shutdown(1); }
            };
            return app.Run();
        }
    }
}
