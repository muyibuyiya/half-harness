// Bounded, reversible physical mouse & keyboard input executor for hh-computer.exe.
// Guarantees every pressed key or mouse button is released in finally, checks
// target foreground + physical user takeover before and during multi-step actions
// (such as drag or Unicode typing), and never logs keystrokes or accepts arbitrary commands.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;

internal static class InputStep {
    internal static readonly string[] AllowedHotkeys = {
        "Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+Z", "Ctrl+Y", "Ctrl+A",
        "Ctrl+S", "Ctrl+F", "Ctrl+W", "Ctrl+T", "Alt+Left", "Alt+Right"
    };

    internal static readonly Dictionary<string, ushort> AllowedKeys = new Dictionary<string, ushort>(StringComparer.OrdinalIgnoreCase) {
        { "Enter", 0x0D }, { "Tab", 0x09 }, { "Escape", 0x1B }, { "Space", 0x20 },
        { "Backspace", 0x08 }, { "Delete", 0x2E },
        { "Up", 0x26 }, { "Down", 0x28 }, { "Left", 0x25 }, { "Right", 0x27 },
        { "Home", 0x24 }, { "End", 0x23 }, { "PageUp", 0x21 }, { "PageDown", 0x22 }
    };

    internal interface IInputBackend {
        bool MoveAbsolute(int x, int y);
        bool MouseButton(bool right, bool down);
        bool MouseWheel(int delta);
        bool KeyVirtual(ushort vk, bool down);
        bool KeyUnicode(char ch);
        bool StillSafe();
        void SleepMs(int ms);
    }

    internal static bool IsAllowedHotkey(string combo) {
        return !String.IsNullOrEmpty(combo) && Array.IndexOf(AllowedHotkeys, combo) >= 0;
    }

    internal static bool IsAllowedKey(string key) {
        return !String.IsNullOrEmpty(key) && AllowedKeys.ContainsKey(key);
    }

    internal static int RunDrag(IInputBackend backend, int fromX, int fromY, int toX, int toY, int steps) {
        if (steps < 2 || steps > 30) return 2;
        if (!backend.StillSafe()) return 2;
        bool pressed = false;
        try {
            if (!backend.MoveAbsolute(fromX, fromY)) return 2;
            if (!backend.StillSafe()) return 2;
            if (!backend.MouseButton(false, true)) return 3;
            pressed = true;
            for (int i = 1; i <= steps; i++) {
                if (!backend.StillSafe()) return 3;
                int x = fromX + (toX - fromX) * i / steps;
                int y = fromY + (toY - fromY) * i / steps;
                if (!backend.MoveAbsolute(x, y)) return 3;
                backend.SleepMs(12);
            }
            if (!backend.StillSafe()) return 3;
            return backend.MouseButton(false, false) ? 0 : 3;
        } finally {
            if (pressed) {
                try { backend.MouseButton(false, false); } catch { }
            }
        }
    }

    internal static int RunClick(IInputBackend backend, int x, int y, bool right, bool doubleClick) {
        if (!backend.StillSafe()) return 2;
        if (!backend.MoveAbsolute(x, y)) return 2;
        if (!backend.StillSafe()) return 2;
        int clicks = doubleClick ? 2 : 1;
        for (int i = 0; i < clicks; i++) {
            bool pressed = false;
            try {
                if (!backend.StillSafe()) return i == 0 ? 2 : 3;
                if (!backend.MouseButton(right, true)) return 3;
                pressed = true;
                backend.SleepMs(15);
                if (!backend.MouseButton(right, false)) return 3;
                pressed = false;
            } finally {
                if (pressed) {
                    try { backend.MouseButton(right, false); } catch { }
                }
            }
            if (i + 1 < clicks) backend.SleepMs(40);
        }
        return 0;
    }

    internal static int RunHotkey(IInputBackend backend, string combo) {
        if (!IsAllowedHotkey(combo) || !backend.StillSafe()) return 2;
        var parts = combo.Split('+');
        if (parts.Length != 2) return 2;
        ushort mod = parts[0] == "Ctrl" ? (ushort)0x11 : parts[0] == "Alt" ? (ushort)0x12 : (ushort)0;
        ushort key = 0;
        if (parts[1].Length == 1 && parts[1][0] >= 'A' && parts[1][0] <= 'Z') key = (ushort)parts[1][0];
        else if (AllowedKeys.ContainsKey(parts[1])) key = AllowedKeys[parts[1]];
        if (mod == 0 || key == 0) return 2;

        var held = new List<ushort>();
        try {
            if (!backend.KeyVirtual(mod, true)) return 3;
            held.Add(mod);
            if (!backend.StillSafe()) return 3;
            if (!backend.KeyVirtual(key, true)) return 3;
            held.Add(key);
            backend.SleepMs(15);
            if (!backend.KeyVirtual(key, false)) return 3;
            held.Remove(key);
            if (!backend.KeyVirtual(mod, false)) return 3;
            held.Remove(mod);
            return 0;
        } finally {
            for (int i = held.Count - 1; i >= 0; i--) {
                try { backend.KeyVirtual(held[i], false); } catch { }
            }
        }
    }

    internal static int RunKey(IInputBackend backend, string keyName) {
        ushort vk;
        if (!IsAllowedKey(keyName) || !AllowedKeys.TryGetValue(keyName, out vk) || !backend.StillSafe()) return 2;
        bool pressed = false;
        try {
            if (!backend.KeyVirtual(vk, true)) return 3;
            pressed = true;
            backend.SleepMs(15);
            if (!backend.KeyVirtual(vk, false)) return 3;
            pressed = false;
            return 0;
        } finally {
            if (pressed) {
                try { backend.KeyVirtual(vk, false); } catch { }
            }
        }
    }

    internal static int RunUnicode(IInputBackend backend, string text) {
        if (String.IsNullOrEmpty(text) || text.Length > 240 || !backend.StillSafe()) return 2;
        for (int i = 0; i < text.Length; i++) {
            char ch = text[i];
            if (Char.IsControl(ch)) return i == 0 ? 2 : 3;
            if (!backend.StillSafe()) return i == 0 ? 2 : 3;
            if (!backend.KeyUnicode(ch)) return 3;
        }
        return 0;
    }

    // Win32 SendInput implementation
    const uint INPUT_MOUSE = 0;
    const uint INPUT_KEYBOARD = 1;
    const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    const uint MOUSEEVENTF_LEFTUP = 0x0004;
    const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    const uint MOUSEEVENTF_WHEEL = 0x0800;
    const uint KEYEVENTF_KEYUP = 0x0002;
    const uint KEYEVENTF_UNICODE = 0x0004;

    [StructLayout(LayoutKind.Sequential)]
    struct INPUT {
        public uint type;
        public InputUnion u;
    }
    [StructLayout(LayoutKind.Explicit)]
    struct InputUnion {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT {
        public int dx, dy;
        public uint mouseData, dwFlags, time;
        public IntPtr dwExtraInfo;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT {
        public ushort wVk, wScan;
        public uint dwFlags, time;
        public IntPtr dwExtraInfo;
    }

    [DllImport("user32.dll", SetLastError = true)]
    static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
    [DllImport("user32.dll")]
    static extern bool SetPhysicalCursorPos(int x, int y);
    [DllImport("user32.dll")]
    static extern bool GetPhysicalCursorPos(out PointXY pt);
    [StructLayout(LayoutKind.Sequential)]
    struct PointXY { public int x, y; }

    internal sealed class Win32Backend : IInputBackend {
        readonly Func<bool> safe;
        int expectedX = int.MinValue, expectedY = int.MinValue;

        public Win32Backend(Func<bool> safe) {
            this.safe = safe;
            PointXY cur;
            if (GetPhysicalCursorPos(out cur)) { expectedX = cur.x; expectedY = cur.y; }
        }

        public bool StillSafe() {
            if (!safe()) return false;
            PointXY cur;
            if (!GetPhysicalCursorPos(out cur)) return false;
            // If physical cursor was moved away from our last expected position by user, abort immediately.
            if (expectedX != int.MinValue && (Math.Abs(cur.x - expectedX) > 4 || Math.Abs(cur.y - expectedY) > 4))
                return false;
            return true;
        }

        public bool MoveAbsolute(int x, int y) {
            if (!SetPhysicalCursorPos(x, y)) return false;
            expectedX = x;
            expectedY = y;
            return true;
        }

        public bool MouseButton(bool right, bool down) {
            var input = new INPUT {
                type = INPUT_MOUSE,
                u = new InputUnion {
                    mi = new MOUSEINPUT {
                        dwFlags = right ? (down ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP)
                                        : (down ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP)
                    }
                }
            };
            return SendInput(1, new[] { input }, Marshal.SizeOf(typeof(INPUT))) == 1;
        }

        public bool MouseWheel(int delta) {
            var input = new INPUT {
                type = INPUT_MOUSE,
                u = new InputUnion {
                    mi = new MOUSEINPUT { mouseData = unchecked((uint)delta), dwFlags = MOUSEEVENTF_WHEEL }
                }
            };
            return SendInput(1, new[] { input }, Marshal.SizeOf(typeof(INPUT))) == 1;
        }

        public bool KeyVirtual(ushort vk, bool down) {
            var input = new INPUT {
                type = INPUT_KEYBOARD,
                u = new InputUnion {
                    ki = new KEYBDINPUT { wVk = vk, dwFlags = down ? 0u : KEYEVENTF_KEYUP }
                }
            };
            return SendInput(1, new[] { input }, Marshal.SizeOf(typeof(INPUT))) == 1;
        }

        public bool KeyUnicode(char ch) {
            var inputs = new[] {
                new INPUT { type = INPUT_KEYBOARD, u = new InputUnion { ki = new KEYBDINPUT { wScan = ch, dwFlags = KEYEVENTF_UNICODE } } },
                new INPUT { type = INPUT_KEYBOARD, u = new InputUnion { ki = new KEYBDINPUT { wScan = ch, dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP } } }
            };
            return SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT))) == 2;
        }

        public void SleepMs(int ms) { Thread.Sleep(ms); }
    }
}
