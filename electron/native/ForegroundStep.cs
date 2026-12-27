// Compiled into hh-computer.exe. One local approval, one fixed operation.
// Never inject into the global input queue or attach to another input thread.
using System;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Automation;

internal static class ForegroundStep {
    internal static readonly string[] Actions = { "activate", "pageUp", "pageDown", "homeKey", "endKey", "wheelUp", "wheelDown" };

    // This interface lets the test executable exercise every transition without
    // activating a window or routing a message to the user's desktop.
    internal interface IDesktop {
        bool OwnerActive();
        bool TargetValid();
        bool Activate();
        bool TargetActive();
        uint LastInput();
        IntPtr Recipient(bool wheel);
        bool Send(IntPtr recipient, string action);
    }

    internal static int Run(IDesktop desktop, string action) {
        if (Array.IndexOf(Actions, action) < 0) return 2;
        bool sent = false;
        try {
            uint stamp = desktop.LastInput();
            if (!desktop.TargetValid() || !desktop.OwnerActive() || desktop.LastInput() != stamp) return 2;
            if (!desktop.Activate()) return 2;
            // No retries, input, or automatic restoration of focus after a mismatch.
            if (!desktop.TargetActive() || !desktop.TargetValid() || desktop.LastInput() != stamp) return 2;
            if (action == "activate") return 0;
            bool wheel = action == "wheelUp" || action == "wheelDown";
            IntPtr recipient = desktop.Recipient(wheel);
            if (recipient == IntPtr.Zero || !desktop.TargetActive() || !desktop.TargetValid() ||
                desktop.Recipient(wheel) != recipient || desktop.LastInput() != stamp || !desktop.TargetActive()) return 2;
            sent = true;
            return desktop.Send(recipient, action) ? 0 : 3;
        } catch { return sent ? 3 : 2; }
    }

    // Pointer commands never accept coordinates from the renderer. The native
    // inspector holds the approved UIA element and derives its physical center.
    internal static int RunPointer(IDesktop desktop, string action, Func<bool> hit,
                                   Func<bool> hover, Action invoke) {
        if (action!="hover" && action!="buttonClick") return 2;
        bool dispatched=false;
        try {
            uint stamp=desktop.LastInput();
            if (!desktop.TargetValid() || !desktop.OwnerActive() || desktop.LastInput()!=stamp) return 2;
            if (!desktop.Activate() || !desktop.TargetActive() || !desktop.TargetValid() ||
                !hit() || desktop.LastInput()!=stamp) return 2;
            if (!desktop.TargetValid() || !hit() || !desktop.TargetActive() || desktop.LastInput()!=stamp)
                return 2;
            dispatched=true;
            if (action=="hover") return hover() ? 0 : 3;
            invoke();
            return 0;
        } catch { return dispatched ? 3 : 2; }
    }

    [DllImport("user32.dll")] static extern IntPtr WindowFromPhysicalPoint(PointXY point);
    [DllImport("user32.dll")] static extern bool SetPhysicalCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern bool GetPhysicalCursorPos(out PointXY point);
    [StructLayout(LayoutKind.Sequential)] struct PointXY { public int x,y; }
    [StructLayout(LayoutKind.Sequential)] struct Stamp { public uint size, time; }
    [StructLayout(LayoutKind.Sequential)] struct RectXY { public int left, top, right, bottom; }
    [StructLayout(LayoutKind.Sequential)] struct Gui {
        public uint size, flags;
        public IntPtr active, focus, capture, menu, move, caret;
        public RectXY caretRect;
    }
    [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread, ref Gui info);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint flag);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref Stamp stamp);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd, out RectXY rect);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr hwnd, ref PointXY point);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(PointXY point);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint key, uint kind);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam,
        uint flags, uint timeout, out IntPtr result);

    internal sealed class Window : IDesktop {
        readonly int owner, pid;
        readonly IntPtr hwnd;
        readonly Func<bool> valid;
        PointXY? center;
        PointXY? originCursor;
        uint inputEpoch = 1;
        public Window(IntPtr hwnd, int pid, int owner, Func<bool> valid) {
            this.hwnd=hwnd; this.pid=pid; this.owner=owner; this.valid=valid;
        }
        public bool OwnerActive() {
            int current;
            return GetWindowThreadProcessId(GetForegroundWindow(), out current) != 0 && current == owner;
        }
        public bool TargetActive() { return GetForegroundWindow() == hwnd; }
        public bool TargetValid() {
            return valid() && IsWindowEnabled(hwnd) && ModifiersReleased();
        }
        public bool Activate() {
            if (!SetForegroundWindow(hwnd)) return false;
            // Cross-process SetForegroundWindow on Windows 10/11 can complete asynchronously
            // on the target UI thread; wait briefly for focus handoff to settle.
            for (int i = 0; i < 15; i++) {
                if (GetForegroundWindow() == hwnd) return true;
                System.Threading.Thread.Sleep(10);
            }
            return GetForegroundWindow() == hwnd;
        }
        static bool AnyPhysicalKeyDown() {
            for (int vk = 1; vk < 255; vk++) {
                if (vk == 0x14 || vk == 0x90 || vk == 0x91) continue; // Caps/Num/Scroll lock
                if ((GetAsyncKeyState(vk) & 0x8000) != 0) return true;
            }
            return false;
        }
        public uint LastInput() {
            // Do not rely solely on GetLastInputInfo, which can tick continuously on
            // Windows systems with background HID/keep-awake peripherals while idle.
            // Check physical cursor displacement (>2px) and physical key/button state
            // without recording any key values.
            PointXY cur;
            if (!GetPhysicalCursorPos(out cur)) throw new InvalidOperationException();
            if (!originCursor.HasValue) {
                originCursor = cur;
                if (AnyPhysicalKeyDown()) inputEpoch++;
                return inputEpoch;
            }
            if (Math.Abs(cur.x - originCursor.Value.x) > 2 || Math.Abs(cur.y - originCursor.Value.y) > 2 || AnyPhysicalKeyDown()) {
                originCursor = cur;
                inputEpoch++;
            }
            return inputEpoch;
        }
        static bool ModifiersReleased() {
            foreach (int key in new int[]{1,2,4,16,17,18,91,92})
                if (GetAsyncKeyState(key) < 0) return false;
            return true;
        }
        bool Belongs(IntPtr child) {
            int actual;
            return child != IntPtr.Zero && GetAncestor(child,2)==hwnd && IsWindowEnabled(child) &&
                GetWindowThreadProcessId(child,out actual)!=0 && actual==pid;
        }
        internal bool Hit(int x, int y, AutomationElement button) {
            int current;
            uint thread=GetWindowThreadProcessId(hwnd,out current);
            var gui=new Gui { size=(uint)Marshal.SizeOf(typeof(Gui)) };
            if (thread==0 || current!=pid || !GetGUIThreadInfo(thread,ref gui) || gui.active!=hwnd ||
                gui.capture!=IntPtr.Zero || gui.menu!=IntPtr.Zero || gui.move!=IntPtr.Zero) return false;
            if (!Belongs(WindowFromPhysicalPoint(new PointXY { x=x, y=y }))) return false;
            var hit=AutomationElement.FromPoint(new Point(x,y));
            // Some providers expose a child text node inside the button.
            for (int i=0; i<6 && hit!=null; i++) {
                var info=hit.Current;
                if (info.ProcessId!=pid || info.IsPassword || !info.IsEnabled || info.IsOffscreen) return false;
                if (Automation.Compare(hit,button)) return true;
                if (info.ControlType!=ControlType.Text && info.ControlType!=ControlType.Image) return false;
                hit=TreeWalker.RawViewWalker.GetParent(hit);
            }
            return false;
        }
        internal bool Hover(int x, int y) {
            PointXY after;
            return TargetActive() && ModifiersReleased() && SetPhysicalCursorPos(x,y) && GetPhysicalCursorPos(out after) &&
                after.x==x && after.y==y && TargetActive();
        }
        public IntPtr Recipient(bool wheel) {
            int current;
            uint thread = GetWindowThreadProcessId(hwnd,out current);
            var gui = new Gui { size=(uint)Marshal.SizeOf(typeof(Gui)) };
            if (thread==0 || current!=pid || !GetGUIThreadInfo(thread,ref gui) || gui.active!=hwnd ||
                gui.capture!=IntPtr.Zero || gui.menu!=IntPtr.Zero || gui.move!=IntPtr.Zero) return IntPtr.Zero;
            if (!wheel) {
                if (!Belongs(gui.focus)) return IntPtr.Zero;
                var focus = AutomationElement.FocusedElement;
                if (focus==null || focus.Current.IsPassword || !focus.Current.IsEnabled ||
                    focus.Current.ProcessId!=pid || focus.Current.ControlType==ControlType.Edit) return IntPtr.Zero;
                return gui.focus;
            }
            RectXY rect;
            if (!GetClientRect(hwnd,out rect) || rect.right<4 || rect.bottom<4) return IntPtr.Zero;
            var point = new PointXY { x=rect.right/2, y=rect.bottom/2 };
            if (!ClientToScreen(hwnd,ref point) || point.x<short.MinValue || point.y<short.MinValue ||
                point.x>short.MaxValue || point.y>short.MaxValue) return IntPtr.Zero;
            if (center.HasValue && (point.x!=center.Value.x || point.y!=center.Value.y)) return IntPtr.Zero;
            center=point;
            var hit=WindowFromPoint(point);
            return Belongs(hit) ? hit : IntPtr.Zero;
        }
        static bool Message(IntPtr to, uint message, int key, int data) {
            IntPtr ignored;
            return SendMessageTimeout(to,message,new IntPtr(key),new IntPtr(data),0x23,300,out ignored)!=IntPtr.Zero;
        }
        public bool Send(IntPtr to, string action) {
            if (!Belongs(to) || !ModifiersReleased() || !TargetActive()) return false;
            return Deliver(to, action, center.HasValue ? center.Value.x : 0,
                center.HasValue ? center.Value.y : 0, () => Belongs(to));
        }
        internal static bool Deliver(IntPtr to, string action, int x, int y, Func<bool> stillOwned) {
            if (!stillOwned()) return false;
            if (action=="wheelUp" || action=="wheelDown") {
                return Message(to, 0x020A, (action=="wheelUp"?120:-120)<<16, (y<<16)|(x&65535));
            }
            int key = action=="pageUp"?33:action=="pageDown"?34:action=="endKey"?35:action=="homeKey"?36:0;
            if (key==0) return false;
            int data=1 | ((int)MapVirtualKey((uint)key,0)<<16) | (1<<24);
            bool pressed=false, released=false;
            try { pressed=Message(to,0x100,key,data); }
            finally {
                if (stillOwned()) released=Message(to,0x101,key,data|unchecked((int)0xC0000000));
            }
            return pressed && released;
        }
    }
}
