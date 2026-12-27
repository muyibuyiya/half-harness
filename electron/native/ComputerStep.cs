// One scoped command per child. Only explicit hover moves the physical cursor.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Automation;

internal static class ComputerStep {
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint flag);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern int GetWindowText(IntPtr window, StringBuilder title, int max);

    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    public class Source { public bool pointer {get;set;}  public bool foreground {get;set;}  public long hwnd {get;set;} public string title {get;set;} public int owner {get;set;} }
    public class Step { public int count {get;set;} public int? index {get;set;} public string text {get;set;} }
    class Choice {
        public AutomationElement Element;
        public string Action, Name, AutomationId;
        public Rect Bounds;
        public double Position;
        public int[] Id;
    }
    static void Require(bool condition) {
        if (!condition) throw new InvalidOperationException();
    }
    static int CheckWindow(IntPtr hwnd, string title) {
        int pid;
        var current = new StringBuilder(4096);
        Require(hwnd != IntPtr.Zero && IsWindowVisible(hwnd) && !IsIconic(hwnd) && GetAncestor(hwnd, 2) == hwnd);
        Require(GetWindowText(hwnd, current, current.Capacity) > 0 && current.ToString() == title);
        Require(GetWindowThreadProcessId(hwnd, out pid) != 0);
        return pid;
    }
    static bool Visible(AutomationElement.AutomationElementInformation info, int pid, Rect area) {
        var box = info.BoundingRectangle;
        return info.ProcessId == pid && info.IsEnabled && !info.IsOffscreen && !info.IsPassword &&
            !box.IsEmpty && box.Width >= 4 && box.Height >= 4 &&
            area.Contains(box.X + box.Width / 2, box.Y + box.Height / 2);
    }
    static bool EmptyEdit(AutomationElement element) {
        object pattern;
        if (!element.TryGetCurrentPattern(ValuePattern.Pattern, out pattern)) return false;
        var value = ((ValuePattern)pattern).Current;
        return !value.IsReadOnly && value.Value == "";
    }
    static void Add(List<Choice> list, AutomationElement element, string action) {
        var info = element.Current;
        // ScrollViewers often expose their entire text as the accessible name.
        var name = action == "up" || action == "down" || action == "left" || action == "right" ? "" : (info.Name ?? "");
        if (name.Length > 100 || Regex.IsMatch(name, @"[\p{Cc}\p{Cf}]")) return;
        if ((action == "click" || action == "check" || action == "uncheck" || action == "select") && String.IsNullOrWhiteSpace(name)) return;
        double position = -1;
        if (action == "up" || action == "down" || action == "left" || action == "right") {
            var state = ((ScrollPattern)element.GetCurrentPattern(ScrollPattern.Pattern)).Current;
            position = action == "up" || action == "down" ? state.VerticalScrollPercent : state.HorizontalScrollPercent;
        }
        list.Add(new Choice { Position=position, Element=element, Action=action, Name=name, AutomationId=info.AutomationId,
            Id=element.GetRuntimeId(), Bounds=info.BoundingRectangle });
    }
    static List<Choice> Inspect(AutomationElement root, int pid, Rect area, bool buttonsOnly) {
        var list = new List<Choice>();
        Condition condition = new OrCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Hyperlink),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.MenuItem),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.CheckBox),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TabItem),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.RadioButton),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ListItem),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TreeItem),
            new PropertyCondition(AutomationElement.IsScrollPatternAvailableProperty, true));
        if (buttonsOnly) condition=new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button);
        foreach (AutomationElement item in root.FindAll(TreeScope.Subtree, condition)) {
            if (list.Count >= 44) break;
            try {
                var info = item.Current;
                if (!Visible(info, pid, area)) continue;
                object pattern;
                if ((info.ControlType == ControlType.Button || info.ControlType == ControlType.Hyperlink || info.ControlType == ControlType.MenuItem)
                    && item.TryGetCurrentPattern(InvokePattern.Pattern, out pattern))
                    Add(list, item, "click");
                if (buttonsOnly) continue;
                if (info.ControlType == ControlType.Edit && EmptyEdit(item))
                    Add(list, item, "type");
                if (info.ControlType == ControlType.CheckBox && item.TryGetCurrentPattern(TogglePattern.Pattern, out pattern)) {
                    var state = ((TogglePattern)pattern).Current.ToggleState;
                    if (state != ToggleState.Indeterminate) Add(list, item, state == ToggleState.On ? "uncheck" : "check");
                }
                if ((info.ControlType == ControlType.TabItem || info.ControlType == ControlType.RadioButton ||
                     info.ControlType == ControlType.ListItem || info.ControlType == ControlType.TreeItem)
                    && item.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pattern)
                    && !((SelectionItemPattern)pattern).Current.IsSelected) Add(list, item, "select");
                if (item.TryGetCurrentPattern(ScrollPattern.Pattern, out pattern)) {
                    var scroll = ((ScrollPattern)pattern).Current;
                    if (scroll.HorizontallyScrollable) {
                        if (scroll.HorizontalScrollPercent > 0) Add(list, item, "left");
                        if (scroll.HorizontalScrollPercent < 100) Add(list, item, "right");
                    }
                    if (scroll.VerticallyScrollable) {
                        if (scroll.VerticalScrollPercent > 0) Add(list, item, "up");
                        if (scroll.VerticalScrollPercent < 100) Add(list, item, "down");
                    }
                }
            } catch (ElementNotAvailableException) { }
              catch (InvalidOperationException) { }
              catch (COMException) { }
        }
        return list;
    }
    static bool SameButton(Choice c, AutomationElement root, int pid, Rect area) {
        var info=c.Element.Current;
        if (!Visible(info,pid,area) || info.ControlType!=ControlType.Button || info.Name!=c.Name ||
            info.AutomationId!=c.AutomationId || info.BoundingRectangle!=c.Bounds ||
            !Automation.Compare(c.Id,c.Element.GetRuntimeId())) return false;
        var ancestor=c.Element;
        for (int i=0; i<64 && ancestor!=null; i++) {
            if (Automation.Compare(ancestor,root)) return true;
            if (ancestor.Current.ProcessId!=pid || ancestor.Current.ControlType==ControlType.TitleBar) return false;
            ancestor=TreeWalker.RawViewWalker.GetParent(ancestor);
        }
        return false;
    }
    static double Percent(double value) { return Math.Round(Math.Max(0, Math.Min(100, value * 100)), 2); }

    [MTAThread]
    static int Main() {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
        catch { try { SetProcessDPIAware(); } catch { } }
        Console.InputEncoding = new UTF8Encoding(false);
        Console.OutputEncoding = new UTF8Encoding(false);
        bool dispatched = false;
        try {
            var request = Json.Deserialize<Source>(Console.ReadLine());
            var hwnd = new IntPtr(request.hwnd);
            int pid = CheckWindow(hwnd, request.title);
            using (var process = Process.GetProcessById(pid)) {
                Require(pid != request.owner && process.SessionId == Process.GetCurrentProcess().SessionId);
                var app = process.ProcessName;
                Require(!Regex.IsMatch(app, @"^(Half Harness|electron|WindowsTerminal|OpenConsole|conhost|cmd|powershell|pwsh|consent|CredentialUIBroker|LogonUI|LockApp|SystemSettings|Taskmgr|regedit)$", RegexOptions.IgnoreCase));
                var root = AutomationElement.FromHandle(hwnd);
                var area = root.Current.BoundingRectangle;
                Require(!area.IsEmpty && area.Width > 0 && area.Height > 0 && root.Current.ProcessId == pid);
                Require(!request.foreground || !request.pointer);
                if (request.foreground) {
                    var actions = new List<object>();
                    foreach (var action in ForegroundStep.Actions)
                        actions.Add(new { action=action, label="", x=50, y=50 });
                    Console.WriteLine(Json.Serialize(new { app=app, identity=pid+"-"+process.StartTime.ToUniversalTime().Ticks,
                        bounds=new { x=(int)Math.Round(area.X), y=(int)Math.Round(area.Y), width=(int)Math.Round(area.Width), height=(int)Math.Round(area.Height) },
                        controls=actions }));
                    Console.Out.Flush();
                    var selected = Json.Deserialize<Step>(Console.ReadLine());
                    Require(selected.count == 1 && selected.text == "");
                    var desktop = new ForegroundStep.Window(hwnd, pid, request.owner, () =>
                        !process.HasExited && CheckWindow(hwnd, request.title) == pid &&
                        Automation.Compare(root, AutomationElement.FromHandle(hwnd)) && root.Current.BoundingRectangle == area);
                    return ForegroundStep.Run(desktop, ForegroundStep.Actions[selected.index.Value]);
                }
                var choices = Inspect(root, pid, area, request.pointer);
                if (request.pointer) {
                    choices.RemoveAll(c => c.Action!="click" || !SameButton(c,root,pid,area));
                    if (choices.Count>24) choices.RemoveRange(24,choices.Count-24);
                }
                var controls = new List<object>();
                foreach (var c in choices) {
                    var b = c.Bounds;
                    if (request.pointer) {
                        foreach (var op in new[]{"hover","buttonClick"})
                            controls.Add(new { action=op, label=c.Name,
                                x=Percent((b.X+b.Width/2-area.X)/area.Width),
                                y=Percent((b.Y+b.Height/2-area.Y)/area.Height) });
                        continue;
                    }
                    controls.Add(new { action=c.Action, label=c.Name,
                        x=Percent((b.X + b.Width/2 - area.X)/area.Width),
                        y=Percent((b.Y + b.Height/2 - area.Y)/area.Height) });
                }
                Console.WriteLine(Json.Serialize(new { app=app, identity=pid+"-"+process.StartTime.ToUniversalTime().Ticks,
                    bounds=new { x=(int)Math.Round(area.X), y=(int)Math.Round(area.Y), width=(int)Math.Round(area.Width), height=(int)Math.Round(area.Height) },
                    controls=controls }));
                Console.Out.Flush();
                var command = Json.Deserialize<Step>(Console.ReadLine());
                if (request.pointer) {
                    Require(command.count==1 && command.text=="" && command.index.Value>=0);
                    var button=choices[command.index.Value/2];
                    var b=button.Bounds;
                    int x=checked((int)Math.Floor(b.X+b.Width/2)), y=checked((int)Math.Floor(b.Y+b.Height/2));
                    var desktop=new ForegroundStep.Window(hwnd,pid,request.owner,() =>
                        !process.HasExited && CheckWindow(hwnd,request.title)==pid &&
                        Automation.Compare(root,AutomationElement.FromHandle(hwnd)) &&
                        root.Current.BoundingRectangle==area && SameButton(button,root,pid,area));
                    var invoke=(InvokePattern)button.Element.GetCurrentPattern(InvokePattern.Pattern);
                    return ForegroundStep.RunPointer(desktop,command.index.Value%2==0 ? "hover" : "buttonClick",
                        () => desktop.Hit(x,y,button.Element), () => desktop.Hover(x,y), invoke.Invoke);
                }
                var choice = choices[command.index.Value];
                var element = choice.Element;
                bool horizontal = choice.Action == "left" || choice.Action == "right";
                bool scrolling = horizontal || choice.Action == "up" || choice.Action == "down";
                Require(command.count >= 1 && command.count <= (scrolling ? 3 : 1));
                for (int step = 0; step < command.count; step++) {
                    if (step > 0) {
                        Console.WriteLine("continue");
                        Console.Out.Flush();
                        Require(Console.ReadLine() == "continue");
                    }
                    Require(!process.HasExited && CheckWindow(hwnd, request.title) == pid);
                    Require(Automation.Compare(root, AutomationElement.FromHandle(hwnd)) && root.Current.BoundingRectangle == area);
                    var info = element.Current;
                    if (scrolling) {
                        var state = ((ScrollPattern)element.GetCurrentPattern(ScrollPattern.Pattern)).Current;
                        double current = horizontal ? state.HorizontalScrollPercent : state.VerticalScrollPercent;
                        Require(current >= 0 && current <= 100);
                        bool forward = choice.Action == "down" || choice.Action == "right";
                        if (step == 0) Require(current == choice.Position);
                        else Require(forward ? current > choice.Position : current < choice.Position);
                        if (forward ? current == 100 : current == 0) return dispatched ? 0 : 2;
                        choice.Position = current;
                    }
                    Require(Visible(info, pid, area) && (scrolling || info.Name == choice.Name) &&
                        info.AutomationId == choice.AutomationId &&
                        info.BoundingRectangle == choice.Bounds && Automation.Compare(choice.Id, element.GetRuntimeId()));
                    var ancestor = element;
                    for (int i=0; i<64 && !Automation.Compare(root, ancestor); i++) {
                        ancestor = TreeWalker.RawViewWalker.GetParent(ancestor);
                        Require(ancestor != null && ancestor.Current.ProcessId == pid);
                    }
                    Require(Automation.Compare(root, ancestor));
                    Action execute;
                    if (choice.Action == "click") {
                        Require(info.ControlType == ControlType.Button || info.ControlType == ControlType.Hyperlink || info.ControlType == ControlType.MenuItem);
                        var button = (InvokePattern)element.GetCurrentPattern(InvokePattern.Pattern);
                        execute = button.Invoke;
                    } else if (choice.Action == "type") {
                        Require(info.ControlType == ControlType.Edit && EmptyEdit(element));
                        Require(!String.IsNullOrWhiteSpace(command.text) && command.text.Length <= 240 &&
                            !Regex.IsMatch(command.text, @"[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]"));
                        var edit = (ValuePattern)element.GetCurrentPattern(ValuePattern.Pattern);
                        execute = () => edit.SetValue(command.text);
                    } else if (choice.Action == "select") {
                        Require(info.ControlType == ControlType.TabItem || info.ControlType == ControlType.RadioButton ||
                            info.ControlType == ControlType.ListItem || info.ControlType == ControlType.TreeItem);
                        var option = (SelectionItemPattern)element.GetCurrentPattern(SelectionItemPattern.Pattern);
                        Require(!option.Current.IsSelected);
                        execute = option.Select;
                    } else if (choice.Action == "check" || choice.Action == "uncheck") {
                        Require(info.ControlType == ControlType.CheckBox);
                        var box = (TogglePattern)element.GetCurrentPattern(TogglePattern.Pattern);
                        Require(box.Current.ToggleState == (choice.Action == "check" ? ToggleState.Off : ToggleState.On));
                        execute = box.Toggle;
                    } else if (horizontal) {
                        var scroll = (ScrollPattern)element.GetCurrentPattern(ScrollPattern.Pattern);
                        Require(scroll.Current.HorizontallyScrollable);
                        var dir = choice.Action == "right" ? ScrollAmount.LargeIncrement : ScrollAmount.LargeDecrement;
                        execute = () => scroll.Scroll(dir, ScrollAmount.NoAmount);
                    } else {
                        var scroll = (ScrollPattern)element.GetCurrentPattern(ScrollPattern.Pattern);
                        Require(scroll.Current.VerticallyScrollable);
                        var dir = choice.Action == "down" ? ScrollAmount.LargeIncrement : ScrollAmount.LargeDecrement;
                        execute = () => scroll.Scroll(ScrollAmount.NoAmount, dir);
                    }
                    Require(!process.HasExited && CheckWindow(hwnd, request.title) == pid);
                    dispatched = true;
                    execute();
                }
                return 0;
            }
        } catch {
            // Never log source names, editable values or provider exceptions.
            return dispatched ? 3 : 2;
        }
    }
}
