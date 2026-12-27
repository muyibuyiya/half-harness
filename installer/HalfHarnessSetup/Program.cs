using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Shapes;
using Microsoft.Win32;

namespace HalfHarnessSetup
{
    internal static class AppMeta
    {
        public const string AppName = "Half Harness";
        public const string Version = GeneratedVersion.Value;
        public static string VersionLabel
        {
            get { return Version + (GeneratedVersion.IsBeta ? " · Beta" : " · 正式版"); }
        }
        public const string Publisher = "Half Harness";
        public const string ExeName = "Half Harness.exe";
        public const string Magic = "HHSETUP_ZIP_V1!!"; // exactly 16 ASCII bytes
        public const string UninstallRegKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\HalfHarness";
        public const string DirMenuKey = @"Software\Classes\Directory\shell\HalfHarness";
        public const string DirBgMenuKey = @"Software\Classes\Directory\Background\shell\HalfHarness";

    }

    internal sealed class Palette
    {
        public bool IsDark;
        public Brush WindowBg;
        public Brush CardBg;
        public Brush WellBg;
        public Brush Border;
        public Brush BorderStrong;
        public Brush Fg;
        public Brush FgMuted;
        public Brush FgSubtle;
        public Brush Accent;
        public Brush AccentSoft;
        public Brush AccentFg;
        public Brush Green;
        public Brush GreenBg;
        public Brush Red;
        public Brush RedBg;

        public static Palette FromWindowsTheme()
        {
            bool dark = false;
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
                {
                    if (key != null)
                    {
                        var val = key.GetValue("AppsUseLightTheme");
                        if (val is int && (int)val == 0) dark = true;
                    }
                }
            }
            catch { }

            if (dark)
            {
                return new Palette
                {
                    IsDark = true,
                    WindowBg = Hex("#15161B"),
                    CardBg = Hex("#1C1D24"),
                    WellBg = Hex("#22242D"),
                    Border = Hex("#2C2E3A"),
                    BorderStrong = Hex("#3A3D4D"),
                    Fg = Hex("#F4F4F6"),
                    FgMuted = Hex("#A1A1AA"),
                    FgSubtle = Hex("#71717A"),
                    Accent = Hex("#4C8DFF"),
                    AccentSoft = Hex("#203455"),
                    AccentFg = Hex("#FFFFFF"),
                    Green = Hex("#34D399"),
                    GreenBg = Hex("#123228"),
                    Red = Hex("#F87171"),
                    RedBg = Hex("#3B1D22"),
                };
            }

            return new Palette
            {
                IsDark = false,
                WindowBg = Hex("#F6F7FA"),
                CardBg = Hex("#FFFFFF"),
                WellBg = Hex("#EEF1F6"),
                Border = Hex("#E2E6EE"),
                BorderStrong = Hex("#CBD2DF"),
                Fg = Hex("#14171F"),
                FgMuted = Hex("#5E6676"),
                FgSubtle = Hex("#8C95A6"),
                Accent = Hex("#2F75C3"),
                AccentSoft = Hex("#E8F1FC"),
                AccentFg = Hex("#FFFFFF"),
                Green = Hex("#15803D"),
                GreenBg = Hex("#E7F7EE"),
                Red = Hex("#DC2626"),
                RedBg = Hex("#FDECEC"),
            };
        }

        internal static SolidColorBrush Hex(string hex)
        {
            var b = (SolidColorBrush)new BrushConverter().ConvertFromString(hex);
            b.Freeze();
            return b;
        }
    }

    internal sealed class SubStream : Stream
    {
        private readonly Stream _inner;
        private readonly long _offset;
        private readonly long _length;
        private long _pos;

        public SubStream(Stream inner, long offset, long length)
        {
            _inner = inner;
            _offset = offset;
            _length = length;
            _pos = 0;
        }

        public override bool CanRead { get { return true; } }
        public override bool CanSeek { get { return true; } }
        public override bool CanWrite { get { return false; } }
        public override long Length { get { return _length; } }
        public override long Position
        {
            get { return _pos; }
            set { Seek(value, SeekOrigin.Begin); }
        }

        public override int Read(byte[] buffer, int offset, int count)
        {
            if (_pos >= _length) return 0;
            int toRead = (int)Math.Min(count, _length - _pos);
            _inner.Position = _offset + _pos;
            int read = _inner.Read(buffer, offset, toRead);
            _pos += read;
            return read;
        }

        public override long Seek(long offset, SeekOrigin origin)
        {
            long target = origin == SeekOrigin.Begin ? offset
                : origin == SeekOrigin.Current ? _pos + offset
                : _length + offset;
            if (target < 0 || target > _length) throw new IOException("Seek out of payload bounds.");
            _pos = target;
            return _pos;
        }

        public override void Flush() { }
        public override void SetLength(long value) { throw new NotSupportedException(); }
        public override void Write(byte[] buffer, int offset, int count) { throw new NotSupportedException(); }
    }

    internal static class PayloadReader
    {
        public static bool TryFindPayload(string exePath, out long stubLength, out long zipOffset, out long zipLength)
        {
            stubLength = 0;
            zipOffset = 0;
            zipLength = 0;
            try
            {
                using (var fs = File.OpenRead(exePath))
                {
                    if (fs.Length < 24) return false;
                    fs.Seek(-24, SeekOrigin.End);
                    byte[] trailer = new byte[24];
                    if (fs.Read(trailer, 0, 24) != 24) return false;
                    string magic = Encoding.ASCII.GetString(trailer, 8, 16);
                    if (magic != AppMeta.Magic) return false;
                    long len = BitConverter.ToInt64(trailer, 0);
                    if (len <= 0 || len > fs.Length - 24) return false;
                    zipLength = len;
                    zipOffset = fs.Length - 24 - len;
                    stubLength = zipOffset;
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }
    }

    internal static class InstallFiles
    {
        // Process exit can precede Windows releasing the image. Never truncate
        // an existing file during the preflight or retry unrelated I/O errors.
        public static FileStream Open(string path, FileMode mode)
        {
            for (int attempt = 0; ; attempt++)
            {
                try { return File.Open(path, mode, FileAccess.Write, FileShare.None); }
                catch (IOException ex)
                {
                    int code = ex.HResult & 0xffff;
                    if (code != 32 && code != 33) throw;
                    if (attempt >= 20)
                        throw new IOException("文件仍被占用，请完全退出 Half Harness，稍后重新安装：" +
                            System.IO.Path.GetFileName(path), ex);
                    System.Threading.Thread.Sleep(250);
                }
            }
        }

        public static void CheckExecutables(string targetDir)
        {
            foreach (string name in new [] { AppMeta.ExeName, "Uninstall.exe" })
            {
                string path = System.IO.Path.Combine(targetDir, name);
                if (File.Exists(path)) using (Open(path, FileMode.Open)) { }
            }
        }
    }

    internal static class WindowsIntegration
    {
        [System.Runtime.InteropServices.DllImport("shell32.dll")]
        private static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);

        public static void RefreshIconCache()
        {
            try
            {
                // Notify Windows Shell that shortcut/file icons changed (SHCNE_ASSOCCHANGED, SHCNF_IDLIST)
                SHChangeNotify(0x08000000, 0x0000, IntPtr.Zero, IntPtr.Zero);
            }
            catch { }
            try
            {
                string ie4uinit = System.IO.Path.Combine(System.Environment.SystemDirectory, "ie4uinit.exe");
                if (File.Exists(ie4uinit))
                {
                    var psi = new System.Diagnostics.ProcessStartInfo
                    {
                        FileName = ie4uinit,
                        Arguments = "-show",
                        UseShellExecute = false,
                        CreateNoWindow = true,
                        WindowStyle = System.Diagnostics.ProcessWindowStyle.Hidden
                    };
                    using (var proc = System.Diagnostics.Process.Start(psi))
                    {
                        if (proc != null) proc.WaitForExit(2000);
                    }
                }
            }
            catch { }
        }

        // Match the executable, not a directory prefix or a potentially reused PID.
        internal static bool IsInstalledApp(string imagePath, string targetDir)
        {
            if (string.IsNullOrWhiteSpace(imagePath)) return false;
            return string.Equals(System.IO.Path.GetFullPath(imagePath),
                System.IO.Path.GetFullPath(System.IO.Path.Combine(targetDir, AppMeta.ExeName)),
                StringComparison.OrdinalIgnoreCase);
        }

        public static void CreateShortcut(string lnkPath, string targetPath, string workingDir, string description)
        {
            try
            {
                string dir = System.IO.Path.GetDirectoryName(lnkPath);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                Type shellType = Type.GetTypeFromProgID("WScript.Shell");
                dynamic shell = Activator.CreateInstance(shellType);
                dynamic sc = shell.CreateShortcut(lnkPath);
                sc.TargetPath = targetPath;
                sc.WorkingDirectory = workingDir;
                sc.IconLocation = targetPath + ",0";
                sc.Description = description;
                sc.Save();
            }
            catch { }
        }

        public static void RegisterFolderContextMenu(string exePath)
        {
            try
            {
                using (var key = Registry.CurrentUser.CreateSubKey(AppMeta.DirMenuKey))
                {
                    key.SetValue("", "用 Half Harness 打开");
                    key.SetValue("Icon", exePath);
                }
                using (var cmd = Registry.CurrentUser.CreateSubKey(AppMeta.DirMenuKey + @"\command"))
                {
                    cmd.SetValue("", "\"" + exePath + "\" \"%1\"");
                }
                using (var keyBg = Registry.CurrentUser.CreateSubKey(AppMeta.DirBgMenuKey))
                {
                    keyBg.SetValue("", "用 Half Harness 打开");
                    keyBg.SetValue("Icon", exePath);
                }
                using (var cmdBg = Registry.CurrentUser.CreateSubKey(AppMeta.DirBgMenuKey + @"\command"))
                {
                    cmdBg.SetValue("", "\"" + exePath + "\" \"%V\"");
                }
            }
            catch { }
        }

        public static void UnregisterFolderContextMenu()
        {
            try { Registry.CurrentUser.DeleteSubKeyTree(AppMeta.DirMenuKey, false); } catch { }
            try { Registry.CurrentUser.DeleteSubKeyTree(AppMeta.DirBgMenuKey, false); } catch { }
        }

        public static bool TryDetectExistingInstall(out string existingDir, out string existingVersion)
        {
            existingDir = null;
            existingVersion = null;
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(AppMeta.UninstallRegKey))
                {
                    if (key != null)
                    {
                        string loc = key.GetValue("InstallLocation") as string;
                        if (string.IsNullOrWhiteSpace(loc))
                        {
                            string icon = key.GetValue("DisplayIcon") as string;
                            if (!string.IsNullOrWhiteSpace(icon))
                            {
                                loc = System.IO.Path.GetDirectoryName(icon.Trim('"'));
                            }
                        }
                        if (!string.IsNullOrWhiteSpace(loc))
                        {
                            string trimmed = loc.Trim().TrimEnd('\\');
                            if (Directory.Exists(trimmed) &&
                                (File.Exists(System.IO.Path.Combine(trimmed, AppMeta.ExeName)) ||
                                 File.Exists(System.IO.Path.Combine(trimmed, "Uninstall.exe"))))
                            {
                                existingDir = trimmed;
                                existingVersion = key.GetValue("DisplayVersion") as string;
                                return true;
                            }
                        }
                    }
                }
            }
            catch { }

            // Fallback: inspect a currently running Half Harness process if registry entry is absent
            try
            {
                var procs = Process.GetProcessesByName("Half Harness");
                for (int i = 0; i < procs.Length; i++)
                {
                    try
                    {
                        if (procs[i].Id == Process.GetCurrentProcess().Id) continue;
                        string modPath = procs[i].MainModule != null ? procs[i].MainModule.FileName : null;
                        if (!string.IsNullOrWhiteSpace(modPath))
                        {
                            string dir = System.IO.Path.GetDirectoryName(modPath);
                            if (!string.IsNullOrWhiteSpace(dir) && Directory.Exists(dir))
                            {
                                existingDir = dir.TrimEnd('\\');
                                return true;
                            }
                        }
                    }
                    catch { }
                }
            }
            catch { }

            return false;
        }

        public static void RegisterUninstaller(string installDir, string exePath, string uninstallExePath, long estimatedSizeKb)
        {
            try
            {
                using (var key = Registry.CurrentUser.CreateSubKey(AppMeta.UninstallRegKey))
                {
                    key.SetValue("DisplayName", AppMeta.AppName);
                    key.SetValue("DisplayVersion", AppMeta.Version);
                    key.SetValue("Publisher", AppMeta.Publisher);
                    key.SetValue("InstallLocation", installDir);
                    key.SetValue("DisplayIcon", exePath);
                    key.SetValue("UninstallString", "\"" + uninstallExePath + "\" --uninstall");
                    key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                    key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                    key.SetValue("EstimatedSize", (int)Math.Max(1024, estimatedSizeKb), RegistryValueKind.DWord);
                }
            }
            catch { }
        }

        public static void RemoveShortcutsAndRegistry()
        {
            UnregisterFolderContextMenu();
            try { Registry.CurrentUser.DeleteSubKeyTree(AppMeta.UninstallRegKey, false); } catch { }

            string desktopLnk = System.IO.Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                AppMeta.AppName + ".lnk");
            string startDir = System.IO.Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                AppMeta.AppName);
            try { if (File.Exists(desktopLnk)) File.Delete(desktopLnk); } catch { }
            try { if (Directory.Exists(startDir)) Directory.Delete(startDir, true); } catch { }
        }
    }

    internal sealed class SetupWindow : Window
    {
        private readonly Palette _p = Palette.FromWindowsTheme();
        private readonly FontFamily _font = new FontFamily("MiSans, Microsoft YaHei UI, Segoe UI");
        private readonly bool _uninstallMode;
        private readonly string _updateTargetDir;
        private readonly int _waitPid;
        private readonly string _selfPath;

        private Grid _bodyHost;
        private TextBox _pathBox;
        private CheckBox _chkDesktop;
        private CheckBox _chkStartMenu;
        private CheckBox _chkContextMenu;
        private CheckBox _chkRemoveUserData;

        private Border _progressFill;
        private Grid _progressTrack;
        private TextBlock _progressPct;
        private TextBlock _progressStatus;
        private Border[] _stagePills;
        private Border[] _stageDots;
        private TextBlock[] _stageLabels;

        private string _installedDir;
        private bool _busy;

        public SetupWindow(bool uninstallMode, string selfPath, string updateTargetDir, int waitPid)
        {
            _uninstallMode = uninstallMode;
            _selfPath = selfPath;
            _updateTargetDir = updateTargetDir;
            _waitPid = waitPid;
            bool isUpdate = !string.IsNullOrEmpty(_updateTargetDir);

            Title = uninstallMode
                ? "卸载 " + AppMeta.AppName
                : (isUpdate ? "正在更新 " + AppMeta.AppName + " " + AppMeta.VersionLabel : AppMeta.AppName + " " + AppMeta.VersionLabel + " 安装程序");
            Width = 580;
            Height = isUpdate ? 356 : (uninstallMode ? 340 : 492);
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ResizeMode = ResizeMode.NoResize;
            FontFamily = _font;
            TextOptions.SetTextFormattingMode(this, TextFormattingMode.Ideal);
            TextOptions.SetTextRenderingMode(this, TextRenderingMode.ClearType);
            SnapsToDevicePixels = true;

            BuildChrome();
            if (_uninstallMode) ShowUninstallPage();
            else if (isUpdate) Loaded += (s, e) => StartSilentUpdate();
            else ShowConfigurePage();
        }

        private void BuildChrome()
        {
            var outer = new Border
            {
                Margin = new Thickness(16),
                CornerRadius = new CornerRadius(22),
                Background = _p.WindowBg,
                BorderBrush = _p.Border,
                BorderThickness = new Thickness(1),
                Effect = new DropShadowEffect
                {
                    Color = Colors.Black,
                    BlurRadius = 28,
                    ShadowDepth = 8,
                    Opacity = _p.IsDark ? 0.52 : 0.16
                }
            };

            var root = new Grid();
            root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(44) });
            root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

            // Draggable frameless top bar
            var header = new Grid { Background = Brushes.Transparent };
            header.MouseLeftButtonDown += (s, e) => { if (e.ButtonState == MouseButtonState.Pressed) DragMove(); };

            var leftTag = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(18, 0, 0, 0)
            };
            leftTag.Children.Add(BuildMiniLogo(16));
            leftTag.Children.Add(new TextBlock
            {
                Text = AppMeta.AppName,
                Foreground = _p.Fg,
                FontWeight = FontWeights.SemiBold,
                FontSize = 12.5,
                Margin = new Thickness(7, 0, 0, 0),
                VerticalAlignment = VerticalAlignment.Center
            });
            var verBadge = new Border
            {
                Height = 18,
                CornerRadius = new CornerRadius(9),
                Background = _p.WellBg,
                Padding = new Thickness(7, 0, 7, 0),
                Margin = new Thickness(7, 0, 0, 0),
                VerticalAlignment = VerticalAlignment.Center,
                Child = new TextBlock
                {
                    Text = AppMeta.VersionLabel,
                    Foreground = GeneratedVersion.IsBeta ? _p.Accent : _p.FgMuted,
                    FontSize = 10,
                    FontWeight = FontWeights.Medium
                }
            };
            leftTag.Children.Add(verBadge);
            header.Children.Add(leftTag);

            var winBtns = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                HorizontalAlignment = HorizontalAlignment.Right,
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(0, 0, 12, 0)
            };
            var minBtn = MakeChromeButton("─", () => WindowState = WindowState.Minimized);
            var closeBtn = MakeChromeButton("✕", () => { if (!_busy) Close(); });
            winBtns.Children.Add(minBtn);
            winBtns.Children.Add(closeBtn);
            header.Children.Add(winBtns);

            Grid.SetRow(header, 0);
            root.Children.Add(header);

            _bodyHost = new Grid { Margin = new Thickness(26, 4, 26, 24) };
            Grid.SetRow(_bodyHost, 1);
            root.Children.Add(_bodyHost);

            outer.Child = root;
            Content = outer;
        }

        private Button MakeChromeButton(string glyph, Action onClick)
        {
            var btn = new Button
            {
                Content = glyph,
                Width = 28,
                Height = 28,
                Margin = new Thickness(2, 0, 0, 0),
                Background = Brushes.Transparent,
                BorderThickness = new Thickness(0),
                Foreground = _p.FgMuted,
                FontSize = 11.5,
                Cursor = Cursors.Hand
            };
            btn.Template = MakeRoundedButtonTemplate(new CornerRadius(14), _p.WellBg);
            btn.Click += (s, e) => onClick();
            return btn;
        }

        private UIElement BuildMiniLogo(double size)
        {
            var small = size <= 24;
            var reverse = small && _p.IsDark;
            var canvas = new Canvas { Width = 64, Height = 64 };
            canvas.Children.Add(new System.Windows.Shapes.Path
            {
                Data = Geometry.Parse(small ? Brand.MicroLeft : Brand.Left),
                Fill = reverse ? _p.Fg : Palette.Hex(Brand.Ink)
            });
            canvas.Children.Add(new System.Windows.Shapes.Path
            {
                Data = Geometry.Parse(small ? Brand.MicroRight : Brand.Right),
                Fill = reverse ? _p.Fg : Palette.Hex(Brand.Blue)
            });
            return new Viewbox { Width = size, Height = size, Child = canvas };
        }

        private UIElement BuildBadgeLogo(double size)
        {
            return new Border
            {
                Width = size,
                Height = size,
                CornerRadius = new CornerRadius(size * 0.242),
                Background = Palette.Hex(Brand.Mist),
                Child = BuildMiniLogo(size * 0.72)
            };
        }

        private ControlTemplate MakeRoundedButtonTemplate(CornerRadius radius, Brush hoverBg)
        {
            var tpl = new ControlTemplate(typeof(Button));
            var borderFactory = new FrameworkElementFactory(typeof(Border));
            borderFactory.Name = "bd";
            borderFactory.SetValue(Border.CornerRadiusProperty, radius);
            borderFactory.SetBinding(Border.BackgroundProperty, new System.Windows.Data.Binding("Background")
            {
                RelativeSource = new System.Windows.Data.RelativeSource(System.Windows.Data.RelativeSourceMode.TemplatedParent)
            });
            borderFactory.SetBinding(Border.BorderBrushProperty, new System.Windows.Data.Binding("BorderBrush")
            {
                RelativeSource = new System.Windows.Data.RelativeSource(System.Windows.Data.RelativeSourceMode.TemplatedParent)
            });
            borderFactory.SetBinding(Border.BorderThicknessProperty, new System.Windows.Data.Binding("BorderThickness")
            {
                RelativeSource = new System.Windows.Data.RelativeSource(System.Windows.Data.RelativeSourceMode.TemplatedParent)
            });
            borderFactory.SetBinding(Border.PaddingProperty, new System.Windows.Data.Binding("Padding")
            {
                RelativeSource = new System.Windows.Data.RelativeSource(System.Windows.Data.RelativeSourceMode.TemplatedParent)
            });

            var presenter = new FrameworkElementFactory(typeof(ContentPresenter));
            presenter.SetValue(HorizontalAlignmentProperty, HorizontalAlignment.Center);
            presenter.SetValue(VerticalAlignmentProperty, VerticalAlignment.Center);
            borderFactory.AppendChild(presenter);
            tpl.VisualTree = borderFactory;

            var hover = new Trigger { Property = IsMouseOverProperty, Value = true };
            hover.Setters.Add(new Setter(Border.BackgroundProperty, hoverBg, "bd"));
            tpl.Triggers.Add(hover);

            return tpl;
        }

        private Button MakePillButton(string text, bool primary, Action onClick)
        {
            var btn = new Button
            {
                Content = text,
                Height = 36,
                MinWidth = primary ? 112 : 76,
                Padding = new Thickness(22, 0, 22, 0),
                FontSize = 13,
                FontWeight = primary ? FontWeights.SemiBold : FontWeights.Medium,
                Background = primary ? _p.Accent : _p.CardBg,
                Foreground = primary ? _p.AccentFg : _p.Fg,
                BorderBrush = primary ? Brushes.Transparent : _p.BorderStrong,
                BorderThickness = primary ? new Thickness(0) : new Thickness(1),
                Cursor = Cursors.Hand
            };
            var hoverBg = primary
                ? new SolidColorBrush(Color.FromArgb(230, ((SolidColorBrush)_p.Accent).Color.R, ((SolidColorBrush)_p.Accent).Color.G, ((SolidColorBrush)_p.Accent).Color.B))
                : _p.WellBg;
            btn.Template = MakeRoundedButtonTemplate(new CornerRadius(18), hoverBg);
            btn.Click += (s, e) => onClick();
            return btn;
        }

        private ControlTemplate MakeModernCheckBoxTemplate()
        {
            var tpl = new ControlTemplate(typeof(CheckBox));
            var sp = new FrameworkElementFactory(typeof(StackPanel));
            sp.SetValue(StackPanel.OrientationProperty, Orientation.Horizontal);
            sp.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);

            var box = new FrameworkElementFactory(typeof(Border));
            box.Name = "chkBox";
            box.SetValue(FrameworkElement.WidthProperty, 17.0);
            box.SetValue(FrameworkElement.HeightProperty, 17.0);
            box.SetValue(Border.CornerRadiusProperty, new CornerRadius(5));
            box.SetValue(Border.BackgroundProperty, _p.CardBg);
            box.SetValue(Border.BorderBrushProperty, _p.BorderStrong);
            box.SetValue(Border.BorderThicknessProperty, new Thickness(1.3));
            box.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            box.SetValue(FrameworkElement.MarginProperty, new Thickness(0, 0, 9, 0));

            var checkMark = new FrameworkElementFactory(typeof(System.Windows.Shapes.Path));
            checkMark.Name = "chkMark";
            checkMark.SetValue(System.Windows.Shapes.Path.DataProperty, Geometry.Parse("M 3.2 8.2 L 6.4 11.4 L 12.2 4.6"));
            checkMark.SetValue(System.Windows.Shapes.Path.StrokeProperty, _p.AccentFg);
            checkMark.SetValue(System.Windows.Shapes.Path.StrokeThicknessProperty, 2.0);
            checkMark.SetValue(System.Windows.Shapes.Path.StrokeStartLineCapProperty, PenLineCap.Round);
            checkMark.SetValue(System.Windows.Shapes.Path.StrokeEndLineCapProperty, PenLineCap.Round);
            checkMark.SetValue(System.Windows.Shapes.Path.StrokeLineJoinProperty, PenLineJoin.Round);
            checkMark.SetValue(FrameworkElement.VisibilityProperty, Visibility.Collapsed);
            box.AppendChild(checkMark);

            var presenter = new FrameworkElementFactory(typeof(ContentPresenter));
            presenter.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);

            sp.AppendChild(box);
            sp.AppendChild(presenter);
            tpl.VisualTree = sp;

            var checkedTrigger = new Trigger { Property = System.Windows.Controls.Primitives.ToggleButton.IsCheckedProperty, Value = true };
            checkedTrigger.Setters.Add(new Setter(Border.BackgroundProperty, _p.Accent, "chkBox"));
            checkedTrigger.Setters.Add(new Setter(Border.BorderBrushProperty, _p.Accent, "chkBox"));
            checkedTrigger.Setters.Add(new Setter(FrameworkElement.VisibilityProperty, Visibility.Visible, "chkMark"));
            tpl.Triggers.Add(checkedTrigger);

            return tpl;
        }

        private CheckBox MakeOptionCheck(string label, bool isChecked)
        {
            return new CheckBox
            {
                Content = new TextBlock
                {
                    Text = label,
                    Foreground = _p.Fg,
                    FontSize = 12.5
                },
                Template = MakeModernCheckBoxTemplate(),
                IsChecked = isChecked,
                Margin = new Thickness(0, 6, 0, 6),
                VerticalContentAlignment = VerticalAlignment.Center,
                Cursor = Cursors.Hand
            };
        }

        private void ShowConfigurePage()
        {
            _bodyHost.Children.Clear();
            var grid = new Grid();
            grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            grid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
            grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

            string existingDir;
            string existingVersion;
            bool isExistingUpgrade = WindowsIntegration.TryDetectExistingInstall(out existingDir, out existingVersion);

            // Hero
            var hero = new StackPanel { HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0, 2, 0, 18) };
            var logo = BuildBadgeLogo(56);
            ((FrameworkElement)logo).HorizontalAlignment = HorizontalAlignment.Center;
            hero.Children.Add(logo);
            hero.Children.Add(new TextBlock
            {
                Text = (isExistingUpgrade ? "更新 " : "安装 ") + AppMeta.AppName + " " + AppMeta.VersionLabel,
                Foreground = _p.Fg,
                FontSize = 20,
                FontWeight = FontWeights.SemiBold,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 12, 0, 4)
            });
            string subtitle = isExistingUpgrade
                ? (!string.IsNullOrWhiteSpace(existingVersion)
                    ? "已自动识别现有安装目录（v" + existingVersion + "），将原地覆盖更新"
                    : "已自动识别现有安装目录，将原地覆盖更新")
                : "本地多模型 AI 编程与知识工作台";
            hero.Children.Add(new TextBlock
            {
                Text = subtitle,
                Foreground = _p.FgMuted,
                FontSize = 12.5,
                HorizontalAlignment = HorizontalAlignment.Center
            });
            Grid.SetRow(hero, 0);
            grid.Children.Add(hero);

            // Settings cards
            var stack = new StackPanel();

            // Install path card (auto-filled from existing install when detected)
            string defaultDir = isExistingUpgrade
                ? existingDir
                : System.IO.Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Programs",
                    AppMeta.AppName);

            var pathCard = new Border
            {
                Background = _p.CardBg,
                BorderBrush = _p.Border,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(16),
                Padding = new Thickness(14, 12, 14, 12),
                Margin = new Thickness(0, 0, 0, 12)
            };
            var pathStack = new StackPanel();
            pathStack.Children.Add(new TextBlock
            {
                Text = "安装位置",
                Foreground = _p.FgMuted,
                FontSize = 11.5,
                FontWeight = FontWeights.Medium,
                Margin = new Thickness(0, 0, 0, 7)
            });
            var pathRow = new Grid();
            pathRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            pathRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var inputWrap = new Border
            {
                Background = _p.WellBg,
                BorderBrush = _p.Border,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(10, 6, 10, 6),
                Margin = new Thickness(0, 0, 8, 0)
            };
            _pathBox = new TextBox
            {
                Text = defaultDir,
                Background = Brushes.Transparent,
                BorderThickness = new Thickness(0),
                Foreground = _p.Fg,
                CaretBrush = _p.Accent,
                FontSize = 12,
                VerticalContentAlignment = VerticalAlignment.Center
            };
            inputWrap.Child = _pathBox;
            Grid.SetColumn(inputWrap, 0);
            pathRow.Children.Add(inputWrap);

            var browseBtn = MakePillButton("更改…", false, BrowseInstallFolder);
            browseBtn.Height = 34;
            browseBtn.MinWidth = 74;
            browseBtn.FontSize = 12;
            browseBtn.Padding = new Thickness(16, 0, 16, 0);
            Grid.SetColumn(browseBtn, 1);
            pathRow.Children.Add(browseBtn);

            pathStack.Children.Add(pathRow);
            pathCard.Child = pathStack;
            stack.Children.Add(pathCard);

            // Options card
            var optCard = new Border
            {
                Background = _p.CardBg,
                BorderBrush = _p.Border,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(16),
                Padding = new Thickness(14, 10, 14, 10)
            };
            var optStack = new StackPanel();
            _chkDesktop = MakeOptionCheck("创建桌面快捷方式", true);
            _chkStartMenu = MakeOptionCheck("创建开始菜单快捷方式", true);
            _chkContextMenu = MakeOptionCheck("添加到文件夹右键菜单（用 Half Harness 打开）", true);
            optStack.Children.Add(_chkDesktop);
            optStack.Children.Add(_chkStartMenu);
            optStack.Children.Add(_chkContextMenu);
            optCard.Child = optStack;
            stack.Children.Add(optCard);

            Grid.SetRow(stack, 1);
            grid.Children.Add(stack);

            // Footer
            var footer = new Grid { Margin = new Thickness(0, 16, 0, 0) };
            footer.Children.Add(new TextBlock
            {
                Text = "支持系统应用列表干净卸载 · 自动保留个人工作区数据",
                Foreground = _p.FgSubtle,
                FontSize = 11.5,
                VerticalAlignment = VerticalAlignment.Center
            });
            var installBtn = MakePillButton(isExistingUpgrade ? "立即更新" : "立即安装", true, () => StartInstallAsync());
            installBtn.HorizontalAlignment = HorizontalAlignment.Right;
            footer.Children.Add(installBtn);

            Grid.SetRow(footer, 2);
            grid.Children.Add(footer);

            _bodyHost.Children.Add(grid);
        }

        private void BrowseInstallFolder()
        {
            using (var dlg = new System.Windows.Forms.FolderBrowserDialog())
            {
                dlg.Description = "选择 Half Harness 安装目录";
                dlg.SelectedPath = _pathBox.Text;
                if (dlg.ShowDialog() == System.Windows.Forms.DialogResult.OK && !string.IsNullOrWhiteSpace(dlg.SelectedPath))
                {
                    string picked = dlg.SelectedPath.TrimEnd('\\');
                    bool alreadyContainsApp = File.Exists(System.IO.Path.Combine(picked, AppMeta.ExeName));
                    if (!alreadyContainsApp && !picked.EndsWith(AppMeta.AppName, StringComparison.OrdinalIgnoreCase))
                    {
                        picked = System.IO.Path.Combine(picked, AppMeta.AppName);
                    }
                    _pathBox.Text = picked;
                }
            }
        }

        private void ShowProgressPage(bool isUpdate)
        {
            _bodyHost.Children.Clear();
            var grid = new Grid();
            grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            grid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
            grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

            // Top: Centered Brand Badge + Title + Live Status
            var top = new StackPanel
            {
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, isUpdate ? 6 : 28, 0, 8)
            };
            var logo = BuildBadgeLogo(54);
            ((FrameworkElement)logo).HorizontalAlignment = HorizontalAlignment.Center;
            top.Children.Add(logo);
            top.Children.Add(new TextBlock
            {
                Text = (isUpdate ? "正在更新 " : "正在安装 ") + AppMeta.AppName + " " + AppMeta.VersionLabel,
                Foreground = _p.Fg,
                FontSize = 18,
                FontWeight = FontWeights.SemiBold,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 12, 0, 5)
            });
            _progressStatus = new TextBlock
            {
                Text = isUpdate ? "正在准备覆盖更新…" : "正在准备安装文件…",
                Foreground = _p.FgMuted,
                FontSize = 12,
                HorizontalAlignment = HorizontalAlignment.Center,
                TextTrimming = TextTrimming.CharacterEllipsis,
                MaxWidth = 480
            };
            top.Children.Add(_progressStatus);
            Grid.SetRow(top, 0);
            grid.Children.Add(top);

            // Middle: Clean Minimalist 3-Stage Stepper (zero feature cards, zero clipping at any DPI)
            string[] stageNames = isUpdate
                ? new[] { "准备更新", "写入文件", "重启应用" }
                : new[] { "准备目录", "解压组件", "完成配置" };
            _stagePills = new Border[stageNames.Length];
            _stageDots = new Border[stageNames.Length];
            _stageLabels = new TextBlock[stageNames.Length];

            var stepper = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center
            };
            for (int i = 0; i < stageNames.Length; i++)
            {
                if (i > 0)
                {
                    stepper.Children.Add(new Border
                    {
                        Width = 18,
                        Height = 1.5,
                        Background = _p.BorderStrong,
                        VerticalAlignment = VerticalAlignment.Center,
                        Margin = new Thickness(4, 0, 4, 0)
                    });
                }

                var dot = new Border
                {
                    Width = 7,
                    Height = 7,
                    CornerRadius = new CornerRadius(3.5),
                    Background = i == 0 ? _p.Accent : _p.FgSubtle,
                    VerticalAlignment = VerticalAlignment.Center,
                    Margin = new Thickness(0, 0, 6, 0)
                };
                var lbl = new TextBlock
                {
                    Text = stageNames[i],
                    FontSize = 11.5,
                    FontWeight = i == 0 ? FontWeights.SemiBold : FontWeights.Normal,
                    Foreground = i == 0 ? _p.Accent : _p.FgSubtle,
                    VerticalAlignment = VerticalAlignment.Center
                };
                var row = new StackPanel { Orientation = Orientation.Horizontal };
                row.Children.Add(dot);
                row.Children.Add(lbl);

                var pill = new Border
                {
                    Height = 26,
                    CornerRadius = new CornerRadius(13),
                    Background = i == 0 ? _p.AccentSoft : _p.WellBg,
                    BorderBrush = i == 0 ? _p.Accent : _p.Border,
                    BorderThickness = new Thickness(1),
                    Padding = new Thickness(12, 0, 12, 0),
                    Child = row
                };
                _stageDots[i] = dot;
                _stageLabels[i] = lbl;
                _stagePills[i] = pill;
                stepper.Children.Add(pill);
            }
            Grid.SetRow(stepper, 1);
            grid.Children.Add(stepper);

            // Bottom: Clean Progress Bar Card + Target Directory Caption
            var barCard = new Border
            {
                Background = _p.CardBg,
                BorderBrush = _p.Border,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(14),
                Padding = new Thickness(14, 12, 14, 12),
                Margin = new Thickness(0, 6, 0, 0)
            };
            var barWrap = new StackPanel();
            var labelRow = new Grid { Margin = new Thickness(0, 0, 0, 7) };
            labelRow.Children.Add(new TextBlock
            {
                Text = isUpdate ? "更新进度" : "安装进度",
                Foreground = _p.FgMuted,
                FontSize = 11.5
            });
            _progressPct = new TextBlock
            {
                Text = "0%",
                Foreground = _p.Accent,
                FontSize = 12,
                FontWeight = FontWeights.SemiBold,
                HorizontalAlignment = HorizontalAlignment.Right
            };
            labelRow.Children.Add(_progressPct);
            barWrap.Children.Add(labelRow);

            _progressTrack = new Grid { Height = 8 };
            _progressTrack.Children.Add(new Border { CornerRadius = new CornerRadius(4), Background = _p.WellBg });
            _progressFill = new Border
            {
                CornerRadius = new CornerRadius(4),
                Background = _p.Accent,
                HorizontalAlignment = HorizontalAlignment.Left,
                Width = 0
            };
            _progressTrack.Children.Add(_progressFill);
            barWrap.Children.Add(_progressTrack);

            string dirNote = string.IsNullOrEmpty(_installedDir)
                ? "自动保留个人工作区数据与配置"
                : ("目标目录：" + _installedDir + " · 自动保留个人配置与数据");
            barWrap.Children.Add(new TextBlock
            {
                Text = dirNote,
                Foreground = _p.FgSubtle,
                FontSize = 11,
                TextTrimming = TextTrimming.CharacterEllipsis,
                Margin = new Thickness(0, 8, 0, 0)
            });

            barCard.Child = barWrap;
            Grid.SetRow(barCard, 2);
            grid.Children.Add(barCard);

            _bodyHost.Children.Add(grid);
        }

        private void UpdateProgress(double fraction, string status)
        {
            Dispatcher.Invoke(() =>
            {
                double clamped = Math.Max(0, Math.Min(1, fraction));
                double w = _progressTrack.ActualWidth > 0 ? _progressTrack.ActualWidth : 468;
                _progressFill.Width = w * clamped;
                _progressPct.Text = ((int)Math.Round(clamped * 100)) + "%";
                _progressStatus.Text = status;

                if (_stagePills != null && _stagePills.Length == 3)
                {
                    int activeStage = clamped >= 0.92 ? 2 : (clamped >= 0.10 ? 1 : 0);
                    for (int i = 0; i < 3; i++)
                    {
                        bool completed = clamped >= 0.999 || i < activeStage;
                        bool current = !completed && i == activeStage;
                        _stagePills[i].Background = completed ? _p.GreenBg : (current ? _p.AccentSoft : _p.WellBg);
                        _stagePills[i].BorderBrush = completed ? _p.Green : (current ? _p.Accent : _p.Border);
                        _stageDots[i].Background = completed ? _p.Green : (current ? _p.Accent : _p.FgSubtle);
                        _stageLabels[i].Foreground = completed ? _p.Green : (current ? _p.Accent : _p.FgSubtle);
                        _stageLabels[i].FontWeight = current ? FontWeights.SemiBold : FontWeights.Normal;
                    }
                }
            });
        }

        private async void StartInstallAsync()
        {
            string targetDir = (_pathBox.Text ?? "").Trim();
            if (string.IsNullOrEmpty(targetDir))
            {
                MessageBox.Show("请填写有效的安装路径。", AppMeta.AppName, MessageBoxButton.OK, MessageBoxImage.Warning);
                return;
            }
            bool createDesktop = _chkDesktop.IsChecked == true;
            bool createStartMenu = _chkStartMenu.IsChecked == true;
            bool addContextMenu = _chkContextMenu.IsChecked == true;

            _busy = true;
            _installedDir = targetDir;
            ShowProgressPage(false);

            try
            {
                await Task.Run(() =>
                {
                    long stubLen, zipOffset, zipLen;
                    if (!PayloadReader.TryFindPayload(_selfPath, out stubLen, out zipOffset, out zipLen))
                    {
                        throw new InvalidOperationException("安装包载荷损坏或缺失，请重新下载完整安装包。");
                    }

                    UpdateProgress(0.03, "正在准备安装目录…");
                    Directory.CreateDirectory(targetDir);
                    string fullTargetDir = System.IO.Path.GetFullPath(targetDir).TrimEnd('\\') + "\\";

                    // Close any running Half Harness instance inside targetDir before overwriting
                    try
                    {
                        var runningProcs = Process.GetProcessesByName("Half Harness");
                        for (int ri = 0; ri < runningProcs.Length; ri++)
                        {
                            var rp = runningProcs[ri];
                            try
                            {
                                if (rp.Id == Process.GetCurrentProcess().Id) continue;
                                string modPath = rp.MainModule != null ? rp.MainModule.FileName : null;
                                if (WindowsIntegration.IsInstalledApp(modPath, fullTargetDir))
                                {
                                    UpdateProgress(0.04, "正在关闭运行中的 Half Harness…");
                                    try { rp.CloseMainWindow(); } catch { }
                                    if (!rp.WaitForExit(5000) && !rp.HasExited)
                                    {
                                        try { rp.Kill(); } catch { }
                                        if (!rp.WaitForExit(5000) && !rp.HasExited)
                                        {
                                            throw new InvalidOperationException(
                                                "检测到目标目录内仍有运行中的 Half Harness 进程，无法覆盖文件，请先退出应用后重试。");
                                        }
                                    }
                                }
                            }
                            catch (InvalidOperationException)
                            {
                                throw;
                            }
                            catch { }
                        }
                    }
                    catch (InvalidOperationException)
                    {
                        throw;
                    }
                    catch { }

                    InstallFiles.CheckExecutables(targetDir);
                    var previousAssets = AssetCleanup.Capture(targetDir);
                    long totalBytesExtracted = 0;
                    using (var fs = File.OpenRead(_selfPath))
                    using (var sub = new SubStream(fs, zipOffset, zipLen))
                    using (var archive = new ZipArchive(sub, ZipArchiveMode.Read))
                    {
                        int total = Math.Max(1, archive.Entries.Count);
                        int done = 0;
                        foreach (var entry in archive.Entries)
                        {
                            string destPath = System.IO.Path.GetFullPath(System.IO.Path.Combine(targetDir, entry.FullName));
                            if (!destPath.StartsWith(fullTargetDir, StringComparison.OrdinalIgnoreCase))
                            {
                                throw new InvalidDataException("安装包包含无效的目标路径。");
                            }

                            if (string.IsNullOrEmpty(entry.Name))
                            {
                                Directory.CreateDirectory(destPath);
                            }
                            else
                            {
                                Directory.CreateDirectory(System.IO.Path.GetDirectoryName(destPath));
                                using (var src = entry.Open())
                                using (var dst = InstallFiles.Open(destPath, FileMode.Create))
                                {
                                    src.CopyTo(dst);
                                }
                                totalBytesExtracted += entry.Length;
                            }

                            done++;
                            if (done % 6 == 0 || done == total)
                            {
                                double pct = 0.05 + 0.85 * ((double)done / total);
                                UpdateProgress(pct, "正在解压组件 (" + done + "/" + total + ")…");
                            }
                        }
                    }

                    UpdateProgress(0.92, "正在生成卸载程序…");
                    string uninstallExe = System.IO.Path.Combine(targetDir, "Uninstall.exe");
                    using (var srcFs = File.OpenRead(_selfPath))
                    using (var dstFs = InstallFiles.Open(uninstallExe, FileMode.Create))
                    {
                        byte[] buf = new byte[65536];
                        long remaining = stubLen;
                        while (remaining > 0)
                        {
                            int n = srcFs.Read(buf, 0, (int)Math.Min(buf.Length, remaining));
                            if (n <= 0) break;
                            dstFs.Write(buf, 0, n);
                            remaining -= n;
                        }
                    }

                    string appExe = System.IO.Path.Combine(targetDir, AppMeta.ExeName);

                    UpdateProgress(0.95, "正在创建快捷方式与右键菜单…");
                    if (createDesktop)
                    {
                        string desktopLnk = System.IO.Path.Combine(
                            Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                            AppMeta.AppName + ".lnk");
                        WindowsIntegration.CreateShortcut(desktopLnk, appExe, targetDir, "Half Harness");
                    }
                    if (createStartMenu)
                    {
                        string startDir = System.IO.Path.Combine(
                            Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                            AppMeta.AppName);
                        WindowsIntegration.CreateShortcut(
                            System.IO.Path.Combine(startDir, AppMeta.AppName + ".lnk"),
                            appExe,
                            targetDir,
                            "Half Harness");
                        WindowsIntegration.CreateShortcut(
                            System.IO.Path.Combine(startDir, "卸载 Half Harness.lnk"),
                            uninstallExe,
                            targetDir,
                            "卸载 Half Harness");
                    }
                    if (addContextMenu)
                    {
                        WindowsIntegration.RegisterFolderContextMenu(appExe);
                    }
                    else
                    {
                        WindowsIntegration.UnregisterFolderContextMenu();
                    }

                    UpdateProgress(0.98, "正在注册 Windows 应用信息…");
                    WindowsIntegration.RegisterUninstaller(targetDir, appExe, uninstallExe, totalBytesExtracted / 1024);
                    AssetCleanup.Retire(targetDir, previousAssets);
                    WindowsIntegration.RefreshIconCache();
                    UpdateProgress(1.0, "安装完成");
                });

                _busy = false;
                ShowCompletePage();
            }
            catch (Exception ex)
            {
                _busy = false;
                MessageBox.Show("安装失败：" + ex.Message, AppMeta.AppName, MessageBoxButton.OK, MessageBoxImage.Error);
                ShowConfigurePage();
            }
        }

        private async void StartSilentUpdate()
        {
            string targetDir = _updateTargetDir.Trim();
            _busy = true;
            _installedDir = targetDir;
            ShowProgressPage(true);

            try
            {
                await Task.Run(() =>
                {
                    string fullTargetDir = System.IO.Path.GetFullPath(targetDir).TrimEnd('\\') + "\\";
                    if (_waitPid > 0)
                    {
                        UpdateProgress(0.04, "正在等待旧版本安全退出…");
                        Process proc = null;
                        try
                        {
                            var candidate = Process.GetProcessById(_waitPid);
                            if (candidate.Id != Process.GetCurrentProcess().Id &&
                                WindowsIntegration.IsInstalledApp(candidate.MainModule.FileName, fullTargetDir))
                                proc = candidate;
                        }
                        catch
                        {
                            proc = null;
                        }

                        if (proc != null)
                        {
                            bool exited = false;
                            try
                            {
                                exited = proc.WaitForExit(15000);
                                if (!exited && !proc.HasExited)
                                {
                                    UpdateProgress(0.05, "正在请求旧版本窗口关闭…");
                                    try { proc.CloseMainWindow(); } catch { }
                                    exited = proc.WaitForExit(5000);
                                }
                                if (!exited && !proc.HasExited)
                                {
                                    UpdateProgress(0.06, "旧版本响应超时，正在结束残留进程…");
                                    try { proc.Kill(); } catch { }
                                    exited = proc.WaitForExit(5000);
                                }
                            }
                            catch (InvalidOperationException)
                            {
                                exited = true;
                            }

                            if (!exited)
                            {
                                throw new InvalidOperationException(
                                    "旧版本 Half Harness 进程未能退出，为防止部分文件损坏已中止更新。请手动完全退出应用后重试。");
                            }
                        }
                        System.Threading.Thread.Sleep(500);
                    }

                    // Ensure no sibling Half Harness process from the same target directory holds file locks
                    try
                    {
                        var siblings = Process.GetProcessesByName("Half Harness");
                        for (int si = 0; si < siblings.Length; si++)
                        {
                            var sp = siblings[si];
                            try
                            {
                                if (sp.Id == Process.GetCurrentProcess().Id) continue;
                                string modPath = sp.MainModule != null ? sp.MainModule.FileName : null;
                                if (WindowsIntegration.IsInstalledApp(modPath, fullTargetDir))
                                {
                                    if (!sp.WaitForExit(5000) && !sp.HasExited)
                                    {
                                        try { sp.Kill(); } catch { }
                                        if (!sp.WaitForExit(5000) && !sp.HasExited)
                                        {
                                            throw new InvalidOperationException(
                                                "检测到安装目录内仍有运行中的 Half Harness 进程，无法安全覆盖文件，请关闭后重试。");
                                        }
                                    }
                                }
                            }
                            catch (InvalidOperationException)
                            {
                                throw;
                            }
                            catch
                            {
                                // Ignore processes we cannot inspect or that exited concurrently
                            }
                        }
                    }
                    catch (InvalidOperationException)
                    {
                        throw;
                    }
                    catch { }

                    long stubLen, zipOffset, zipLen;
                    if (!PayloadReader.TryFindPayload(_selfPath, out stubLen, out zipOffset, out zipLen))
                    {
                        throw new InvalidOperationException("更新包载荷损坏或缺失，请重新下载完整安装包。");
                    }

                    UpdateProgress(0.08, "正在准备覆盖更新到 " + AppMeta.VersionLabel + "…");
                    Directory.CreateDirectory(targetDir);

                    InstallFiles.CheckExecutables(targetDir);
                    var previousAssets = AssetCleanup.Capture(targetDir);
                    long totalBytesExtracted = 0;
                    using (var fs = File.OpenRead(_selfPath))
                    using (var sub = new SubStream(fs, zipOffset, zipLen))
                    using (var archive = new ZipArchive(sub, ZipArchiveMode.Read))
                    {
                        int total = Math.Max(1, archive.Entries.Count);
                        int done = 0;
                        foreach (var entry in archive.Entries)
                        {
                            string destPath = System.IO.Path.GetFullPath(System.IO.Path.Combine(targetDir, entry.FullName));
                            if (!destPath.StartsWith(fullTargetDir, StringComparison.OrdinalIgnoreCase))
                            {
                                throw new InvalidDataException("安装包包含无效的目标路径。");
                            }

                            if (string.IsNullOrEmpty(entry.Name))
                            {
                                Directory.CreateDirectory(destPath);
                            }
                            else
                            {
                                Directory.CreateDirectory(System.IO.Path.GetDirectoryName(destPath));
                                using (var src = entry.Open())
                                using (var dst = InstallFiles.Open(destPath, FileMode.Create))
                                {
                                    src.CopyTo(dst);
                                }
                                totalBytesExtracted += entry.Length;
                            }

                            done++;
                            if (done % 6 == 0 || done == total)
                            {
                                double pct = 0.10 + 0.82 * ((double)done / total);
                                UpdateProgress(pct, "正在更新组件 (" + done + "/" + total + ")…");
                            }
                        }
                    }

                    UpdateProgress(0.95, "正在刷新卸载程序与版本信息…");
                    string uninstallExe = System.IO.Path.Combine(targetDir, "Uninstall.exe");
                    using (var srcFs = File.OpenRead(_selfPath))
                    using (var dstFs = InstallFiles.Open(uninstallExe, FileMode.Create))
                    {
                        byte[] buf = new byte[65536];
                        long remaining = stubLen;
                        while (remaining > 0)
                        {
                            int n = srcFs.Read(buf, 0, (int)Math.Min(buf.Length, remaining));
                            if (n <= 0) break;
                            dstFs.Write(buf, 0, n);
                            remaining -= n;
                        }
                    }

                    string appExe = System.IO.Path.Combine(targetDir, AppMeta.ExeName);
                    WindowsIntegration.RegisterUninstaller(targetDir, appExe, uninstallExe, totalBytesExtracted / 1024);
                    AssetCleanup.Retire(targetDir, previousAssets);
                    WindowsIntegration.RefreshIconCache();
                    UpdateProgress(1.0, "更新完成，正在启动新版 Half Harness…");
                    System.Threading.Thread.Sleep(450);

                    if (File.Exists(appExe))
                    {
                        Process.Start(new ProcessStartInfo
                        {
                            FileName = appExe,
                            WorkingDirectory = targetDir,
                            UseShellExecute = true
                        });
                    }
                });

                _busy = false;
                Close();
            }
            catch (Exception ex)
            {
                _busy = false;
                MessageBox.Show("自动更新失败：" + ex.Message + "\n\n您也可以双击安装包手动覆盖安装。", AppMeta.AppName, MessageBoxButton.OK, MessageBoxImage.Error);
                Close();
            }
        }

        private void ShowCompletePage()
        {
            _bodyHost.Children.Clear();
            var grid = new Grid();
            grid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
            grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

            var center = new StackPanel { VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = HorizontalAlignment.Center };
            var checkCircle = new Border
            {
                Width = 60,
                Height = 60,
                CornerRadius = new CornerRadius(30),
                Background = _p.GreenBg,
                HorizontalAlignment = HorizontalAlignment.Center,
                Child = new TextBlock
                {
                    Text = "✓",
                    Foreground = _p.Green,
                    FontSize = 28,
                    FontWeight = FontWeights.Bold,
                    HorizontalAlignment = HorizontalAlignment.Center,
                    VerticalAlignment = VerticalAlignment.Center
                }
            };
            center.Children.Add(checkCircle);
            center.Children.Add(new TextBlock
            {
                Text = "Half Harness " + AppMeta.VersionLabel + " 已安装完成",
                Foreground = _p.Fg,
                FontSize = 20,
                FontWeight = FontWeights.SemiBold,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 16, 0, 6)
            });
            center.Children.Add(new TextBlock
            {
                Text = _installedDir,
                Foreground = _p.FgMuted,
                FontSize = 12,
                HorizontalAlignment = HorizontalAlignment.Center,
                TextAlignment = TextAlignment.Center
            });
            Grid.SetRow(center, 0);
            grid.Children.Add(center);

            var btns = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                HorizontalAlignment = HorizontalAlignment.Right,
                Margin = new Thickness(0, 16, 0, 0)
            };
            var closeBtn = MakePillButton("完成", false, () => Close());
            closeBtn.Margin = new Thickness(0, 0, 10, 0);
            var launchBtn = MakePillButton("立即启动 Half Harness", true, () =>
            {
                try
                {
                    string exe = System.IO.Path.Combine(_installedDir, AppMeta.ExeName);
                    if (File.Exists(exe))
                    {
                        Process.Start(new ProcessStartInfo { FileName = exe, WorkingDirectory = _installedDir, UseShellExecute = true });
                    }
                }
                catch { }
                Close();
            });
            btns.Children.Add(closeBtn);
            btns.Children.Add(launchBtn);
            Grid.SetRow(btns, 1);
            grid.Children.Add(btns);

            _bodyHost.Children.Add(grid);
        }

        private void ShowUninstallPage()
        {
            _bodyHost.Children.Clear();
            var grid = new Grid();
            grid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
            grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

            var sp = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
            var logo = BuildBadgeLogo(48);
            ((FrameworkElement)logo).HorizontalAlignment = HorizontalAlignment.Center;
            sp.Children.Add(logo);
            sp.Children.Add(new TextBlock
            {
                Text = "卸载 Half Harness",
                Foreground = _p.Fg,
                FontSize = 19,
                FontWeight = FontWeights.SemiBold,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 12, 0, 6)
            });
            sp.Children.Add(new TextBlock
            {
                Text = "将移除程序文件、快捷方式与文件夹右键菜单。默认保留您的个人项目与对话记录。",
                Foreground = _p.FgMuted,
                FontSize = 12,
                TextWrapping = TextWrapping.Wrap,
                TextAlignment = TextAlignment.Center,
                Margin = new Thickness(12, 0, 12, 14)
            });

            var optCard = new Border
            {
                Background = _p.CardBg,
                BorderBrush = _p.Border,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(14),
                Padding = new Thickness(14, 10, 14, 10)
            };
            _chkRemoveUserData = MakeOptionCheck("同时清除本地配置与历史对话数据（%AppData%\\Half Harness）", false);
            optCard.Child = _chkRemoveUserData;
            sp.Children.Add(optCard);

            Grid.SetRow(sp, 0);
            grid.Children.Add(sp);

            var btns = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right, Margin = new Thickness(0, 14, 0, 0) };
            var cancelBtn = MakePillButton("取消", false, () => Close());
            cancelBtn.Margin = new Thickness(0, 0, 10, 0);
            var confirmBtn = MakePillButton("确认卸载", true, RunUninstall);
            confirmBtn.Background = _p.Red;
            btns.Children.Add(cancelBtn);
            btns.Children.Add(confirmBtn);
            Grid.SetRow(btns, 1);
            grid.Children.Add(btns);

            _bodyHost.Children.Add(grid);
        }

        private void RunUninstall()
        {
            bool removeUserData = _chkRemoveUserData.IsChecked == true;
            string installDir = System.IO.Path.GetDirectoryName(_selfPath);

            try
            {
                WindowsIntegration.RemoveShortcutsAndRegistry();

                if (removeUserData)
                {
                    string userData = System.IO.Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                        AppMeta.AppName);
                    try { if (Directory.Exists(userData)) Directory.Delete(userData, true); } catch { }
                }

                // Schedule clean post-exit removal of the installation folder including Uninstall.exe
                if (!string.IsNullOrEmpty(installDir) && Directory.Exists(installDir))
                {
                    string cmdArgs = "/c ping 127.0.0.1 -n 3 > nul & rd /s /q \"" + installDir + "\"";
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = "cmd.exe",
                        Arguments = cmdArgs,
                        WindowStyle = ProcessWindowStyle.Hidden,
                        CreateNoWindow = true,
                        UseShellExecute = false
                    });
                }

                MessageBox.Show("Half Harness 已卸载完成。", AppMeta.AppName, MessageBoxButton.OK, MessageBoxImage.Information);
                Close();
            }
            catch (Exception ex)
            {
                MessageBox.Show("卸载时出现错误：" + ex.Message, AppMeta.AppName, MessageBoxButton.OK, MessageBoxImage.Error);
            }
        }
    }

    public static class Program
    {
        [STAThread]
        public static void Main(string[] args)
        {
            string selfPath = Process.GetCurrentProcess().MainModule.FileName;
            bool isUninstall = args.Any(a => a.Equals("--uninstall", StringComparison.OrdinalIgnoreCase))
                || string.Equals(System.IO.Path.GetFileName(selfPath), "Uninstall.exe", StringComparison.OrdinalIgnoreCase);

            string updateTargetDir = null;
            int waitPid = 0;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i].Equals("--update", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    updateTargetDir = args[i + 1];
                }
                else if (args[i].Equals("--wait-pid", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    int parsed;
                    if (int.TryParse(args[i + 1], out parsed)) waitPid = parsed;
                }
            }

            var app = new Application();
            app.Run(new SetupWindow(isUninstall, selfPath, updateTargetDir, waitPid));
        }
    }
}
