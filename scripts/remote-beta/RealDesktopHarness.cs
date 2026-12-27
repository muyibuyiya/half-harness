// Isolated visible WPF harness for real-desktop Windows M/N verification.
// Never interacts with any user application.
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;

class RealDesktopHarness {
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int dwProcessId);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool GetPhysicalCursorPos(out PointXY pt);
    [DllImport("user32.dll")] static extern bool SetPhysicalCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out RectXY rect);
    [StructLayout(LayoutKind.Sequential)] struct PointXY { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] struct RectXY { public int left, top, right, bottom; }

    static void Log(string msg) { Console.WriteLine(msg); Console.Out.Flush(); }

    static void EnablePerMonitorDpi() {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
        catch { try { SetProcessDPIAware(); } catch { } }
    }

    [STAThread]
    public static void Main(string[] args) {
        EnablePerMonitorDpi();
        Console.OutputEncoding = new UTF8Encoding(false);
        string role = args.Length > 0 ? args[0] : "target";
        string title = "HHRealTest-" + role + "-" + Guid.NewGuid().ToString("N").Substring(0, 8);

        if (role == "owner") {
            var win = new Window {
                Title = title, Width = 280, Height = 160,
                Left = 60, Top = 60, WindowStartupLocation = WindowStartupLocation.Manual,
                Content = new TextBlock { Text = "HH Isolated Owner", Margin = new Thickness(16), FontSize = 14 }
            };
            win.ContentRendered += delegate {
                var hwnd = new WindowInteropHelper(win).Handle;
                SetForegroundWindow(hwnd);
                Log("ready:" + hwnd.ToInt64() + ":" + System.Diagnostics.Process.GetCurrentProcess().Id + ":" + title);
                var t = new Thread(() => {
                    string line;
                    while ((line = Console.ReadLine()) != null) {
                        if (line == "focus") {
                            win.Dispatcher.Invoke(new Action(() => {
                                win.Activate();
                                SetForegroundWindow(hwnd);
                                Log("focused:" + (GetForegroundWindow() == hwnd ? "1" : "0"));
                            }));
                        } else if (line.StartsWith("allow:")) {
                            int childPid = int.Parse(line.Substring(6));
                            win.Dispatcher.Invoke(new Action(() => {
                                bool ok = AllowSetForegroundWindow(childPid);
                                Log("allowed:" + (ok ? "1" : "0"));
                            }));
                        } else if (line == "cursor") {
                            PointXY pt;
                            GetPhysicalCursorPos(out pt);
                            Log("cursor:" + pt.x + ":" + pt.y);
                        } else if (line.StartsWith("setcursor:")) {
                            var parts = line.Split(':');
                            SetPhysicalCursorPos(int.Parse(parts[1]), int.Parse(parts[2]));
                            Log("cursor-set");
                        } else break;
                    }
                    win.Dispatcher.BeginInvoke(new Action(win.Close));
                });
                t.IsBackground = true;
                t.Start();
            };
            new Application().Run(win);
            return;
        }

        // Target window with button + scrollviewer + optional occluder
        var target = new Window {
            Title = title, Width = 380, Height = 360,
            Left = 420, Top = 120, WindowStartupLocation = WindowStartupLocation.Manual,
            ShowActivated = false
        };
        var panel = new StackPanel { Background = Brushes.White };
        panel.Children.Add(new TextBlock { Text = "HH Isolated Target", Margin = new Thickness(12), FontSize = 15, FontWeight = FontWeights.SemiBold });
        var btn = new Button { Content = "Preview", Height = 40, Margin = new Thickness(12, 4, 12, 8) };
        var scroller = new ScrollViewer {
            Height = 160, Focusable = true,
            VerticalScrollBarVisibility = ScrollBarVisibility.Visible,
            Content = new TextBlock {
                Text = "Line 1\n\nLine 2\n\nLine 3\n\nLine 4\n\nLine 5\n\nLine 6\n\nLine 7\n\nLine 8\n\nLine 9\n\nLine 10",
                Height = 1400, Margin = new Thickness(12)
            }
        };
        panel.Children.Add(btn);
        panel.Children.Add(scroller);
        target.Content = panel;

        int clicks = 0, wheels = 0, keys = 0, rawWheels = 0, rawKeys = 0;
        btn.Click += delegate { clicks++; Log("event:click:" + clicks); };
        target.PreviewMouseWheel += delegate(object s, MouseWheelEventArgs e) {
            wheels++;
            Log("event:wheel:" + e.Delta + ":" + wheels);
        };
        target.PreviewKeyDown += delegate(object s, KeyEventArgs e) {
            keys++;
            Log("event:key:" + e.Key + ":" + keys);
        };

        Window occluder = null;
        target.ContentRendered += delegate {
            var hwnd = new WindowInteropHelper(target).Handle;
            HwndSource.FromHwnd(hwnd).AddHook(delegate(IntPtr h, int msg, IntPtr w, IntPtr l, ref bool handled) {
                if (msg == 0x020A) rawWheels++;
                if (msg == 0x0100) rawKeys++;
                return IntPtr.Zero;
            });
            scroller.Focus();
            Log("ready:" + hwnd.ToInt64() + ":" + System.Diagnostics.Process.GetCurrentProcess().Id + ":" + title);
            var t = new Thread(() => {
                string line;
                while ((line = Console.ReadLine()) != null) {
                    if (line == "stats") {
                        target.Dispatcher.Invoke(new Action(() => {
                            Point center = btn.PointToScreen(new Point(btn.ActualWidth / 2, btn.ActualHeight / 2));
                            PointXY cur;
                            GetPhysicalCursorPos(out cur);
                            Log("stats:clicks=" + clicks + ":wheels=" + wheels + ":rawWheels=" + rawWheels + ":keys=" + keys + ":rawKeys=" + rawKeys +
                                ":btnX=" + Math.Round(center.X) + ":btnY=" + Math.Round(center.Y) +
                                ":curX=" + cur.x + ":curY=" + cur.y +
                                ":fg=" + (GetForegroundWindow() == hwnd ? "1" : "0"));
                        }));
                    } else if (line == "occlude") {
                        target.Dispatcher.Invoke(new Action(() => {
                            if (occluder == null) {
                                occluder = new Window {
                                    Title = "HHOccluder", Width = 420, Height = 400,
                                    Left = target.Left - 10, Top = target.Top - 10,
                                    WindowStartupLocation = WindowStartupLocation.Manual,
                                    Topmost = true, ShowActivated = false,
                                    Background = Brushes.LightGray
                                };
                                occluder.Show();
                            }
                            Log("occluded");
                        }));
                    } else if (line == "unocclude") {
                        target.Dispatcher.Invoke(new Action(() => {
                            if (occluder != null) { occluder.Close(); occluder = null; }
                            Log("unoccluded");
                        }));
                    } else if (line == "move") {
                        target.Dispatcher.Invoke(new Action(() => {
                            target.Left += 60;
                            target.Top += 40;
                            Log("moved");
                        }));
                    } else if (line == "rename") {
                        target.Dispatcher.Invoke(new Action(() => {
                            btn.Content = "RenamedButton";
                            Log("renamed");
                        }));
                    } else if (line.StartsWith("handoff:")) {
                        var h = new IntPtr(long.Parse(line.Substring(8)));
                        target.Dispatcher.Invoke(new Action(() => {
                            SetForegroundWindow(h);
                            Log("handed:" + (GetForegroundWindow() == h ? "1" : "0"));
                        }));
                    } else if (line == "focus-scroller") {
                        target.Dispatcher.Invoke(new Action(() => {
                            scroller.Focus();
                            Log("scroller-focused");
                        }));
                    } else if (line == "close") {
                        target.Dispatcher.Invoke(new Action(() => {
                            if (occluder != null) { occluder.Close(); occluder = null; }
                            target.Close();
                        }));
                        break;
                    } else break;
                }
                target.Dispatcher.BeginInvoke(new Action(() => {
                    if (occluder != null) occluder.Close();
                    target.Close();
                }));
            });
            t.IsBackground = true;
            t.Start();
        };
        new Application().Run(target);
    }
}
