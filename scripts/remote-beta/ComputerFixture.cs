// Dedicated local target. It never receives focus and cannot interact with other windows.
using System;
using System.Text;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Threading;
using System.Windows.Media.Imaging;
using System.IO;

class ComputerFixture {
    static void Log(string message) { Console.WriteLine(message); Console.Out.Flush(); }
    [STAThread]
    public static void Main(string[] paths) {
        Console.OutputEncoding = new UTF8Encoding(false);
        string title = "Lumen " + Guid.NewGuid().ToString("N");
        var win = new Window { Title=title, Width=330, Height=390, ShowActivated=false,
            ShowInTaskbar=false, WindowStyle=WindowStyle.None, ResizeMode=ResizeMode.NoResize, WindowStartupLocation=WindowStartupLocation.Manual, Left=-28000, Top=-28000 };
        var panel = new StackPanel {Background=System.Windows.Media.Brushes.White};
        panel.Children.Add(new TextBlock {Text="Lumen   /   Reading list", FontSize=16, FontWeight=FontWeights.SemiBold, Margin=new Thickness(12)});
        var button = new Button {Content="Preview", Height=35, Margin=new Thickness(10,0,10,5)};
        var input = new TextBox {Height=30};
        var password = new PasswordBox {Height=30};
        var filled = new TextBox {Text="Private field",Height=30};
        var list = new ScrollViewer { Height=105, HorizontalScrollBarVisibility=ScrollBarVisibility.Auto, Content=new TextBlock {Text="1   Offline reading\n\n2   Favorites\n\n3   Reading history",Margin=new Thickness(12),Height=1200,Width=1200} };
        panel.Children.Add(button); panel.Children.Add(input); panel.Children.Add(password);
        panel.Children.Add(filled); panel.Children.Add(list);
        var box = new CheckBox { Content="Offline" };
        box.Checked += delegate { Log("check"); };
        box.Unchecked += delegate { Log("uncheck"); };
        panel.Children.Add(box);
        var radio = new RadioButton { Content="Compact" };
        radio.Checked += delegate { Log("select"); };
        panel.Children.Add(radio);
        win.Content = panel;
        int clicks=0;
        button.Click += delegate { Log(++clicks==1 ? "clicked" : "duplicate"); };
        input.TextChanged += delegate { Log("input=" + input.Text); };
        list.ScrollChanged += delegate(object sender, ScrollChangedEventArgs args) {
            if (args.HorizontalChange != 0) Log(args.HorizontalChange > 0 ? "right" : "left");
            if (args.VerticalChange != 0) Log(args.VerticalChange > 0 ? "down" : "up");
        };
        win.ContentRendered += delegate {
            if (paths.Length==1) {
                var image = new RenderTargetBitmap((int)panel.ActualWidth,(int)panel.ActualHeight,96,96,System.Windows.Media.PixelFormats.Pbgra32);
                image.Render(panel);
                var png = new PngBitmapEncoder();
                png.Frames.Add(BitmapFrame.Create(image));
                using(var file = File.Create(paths[0])) png.Save(file);
            }
            Log(new WindowInteropHelper(win).Handle.ToInt64() + ":" + title);
            var thread = new Thread(() => {
                string cmd;
                while ((cmd=Console.ReadLine())!=null) {
                    if (cmd=="foreground") win.Dispatcher.Invoke(new Action(()=>{
                        ForegroundFixture.Check(new WindowInteropHelper(win).Handle);
                        Log("foreground-passed");
                    }));
                    else if (cmd=="count") Log("clicks="+clicks);
                    else if (cmd=="rename") win.Dispatcher.Invoke(new Action(()=>{button.Content="Changed"; Log("renamed");}));
                    else break;
                }
                win.Dispatcher.BeginInvoke(new Action(win.Close));
            });
            thread.IsBackground=true;
            thread.Start();
        };
        new Application().Run(win);
    }
}
