// The only recipient is this process's offscreen WPF window. No real focus changes.
using System;
using System.Collections.Generic;
using System.Windows.Interop;

internal sealed class ForegroundFixture : ForegroundStep.IDesktop {
    readonly IntPtr local;
    readonly string fault;
    int stamps, targets, recipients;
    int attempts;
    ForegroundFixture(IntPtr local, string fault) { this.local=local; this.fault=fault; }
    public bool OwnerActive(){ return fault!="owner"; }
    public bool TargetValid(){ return fault!="window"; }
    public bool Activate(){ return fault!="denied"; }
    public bool TargetActive(){ return ++targets!=3 || fault!="stolen"; }
    public uint LastInput(){ return ++stamps>=3 && fault=="user" ? 2u : 1u; }
    public IntPtr Recipient(bool wheel){
        if(fault=="password") return IntPtr.Zero;
        if(++recipients==2 && fault=="changed") return new IntPtr(1);
        return local;
    }
    public bool Send(IntPtr recipient,string action){
        attempts++;
        if(recipient!=local || fault!="") throw new InvalidOperationException();
        return ForegroundStep.Window.Deliver(local,action,-15,23,()=>true);
    }
    static void Require(bool ok){ if(!ok) throw new Exception("Foreground fixture failed"); }
    internal static void Check(IntPtr handle){
        foreach(var fault in new[]{"owner","window","denied","stolen","user","password","changed"}){
            var test=new ForegroundFixture(handle,fault);
            Require(ForegroundStep.Run(test,"pageDown")==2 && test.attempts==0);
        }
        int moved=0, invoked=0;
        Func<bool> hover=()=>{ moved++; return true; };
        Action click=()=>{ invoked++; };
        foreach(var op in new[]{"hover","buttonClick"}) {
            foreach(var fault in new[]{"owner","window","denied","user"}) {
                var lost=new ForegroundFixture(handle,fault);
                Require(ForegroundStep.RunPointer(lost,op,()=>true,hover,click)==2);
            }
            int hits=0;
            var covered=new ForegroundFixture(handle,"");
            Require(ForegroundStep.RunPointer(covered,op,()=>++hits==1,hover,click)==2);
            Require(hits==2 && moved==0 && invoked==0);
        }
        var pointer=new ForegroundFixture(handle,"");
        Require(ForegroundStep.RunPointer(pointer,"other",()=>true,hover,click)==2);
        Require(ForegroundStep.RunPointer(pointer,"hover",()=>true,hover,click)==0);
        Require(moved==1 && invoked==0);
        Require(ForegroundStep.RunPointer(pointer,"buttonClick",()=>true,hover,click)==0);
        Require(moved==1 && invoked==1);
        Require(ForegroundStep.RunPointer(pointer,"hover",()=>true,()=>false,click)==3);
        Require(invoked==1);
        var uncertain=new ForegroundFixture(handle,"timeout");
        Require(ForegroundStep.Run(uncertain,"homeKey")==3 && uncertain.attempts==1);
        var ok=new ForegroundFixture(handle,"");
        Require(ForegroundStep.Run(ok,"activate")==0 && ok.attempts==0);
        Require(ForegroundStep.Run(ok,"unknown")==2 && ok.attempts==0);
        var messages=new List<string>();
        HwndSourceHook hook=delegate(IntPtr h,int msg,IntPtr w,IntPtr l,ref bool handled){
            if(msg==0x100 || msg==0x101 || msg==0x20a) {
                messages.Add(msg+"/"+(msg==0x20a ? w.ToInt64()>>16 : w.ToInt64()));
                handled=true;
            }
            return IntPtr.Zero;
        };
        var source=HwndSource.FromHwnd(handle);
        source.AddHook(hook);
        try {
            foreach(var action in ForegroundStep.Actions)
                Require(ForegroundStep.Run(ok,action)==0);
        } finally { source.RemoveHook(hook); }
        Require(String.Join(",",messages)=="256/33,257/33,256/34,257/34,256/36,257/36,256/35,257/35,522/120,522/-120");

        // Verify InputStep release guarantees: mid-drag takeover, hotkey abort, blocked hotkeys, right/double click, Unicode
        var mock = new MockInputBackend(5); // fail StillSafe on 5th check (mid-drag)
        Require(InputStep.RunDrag(mock, 100, 100, 300, 300, 8) == 3);
        Require(mock.LeftDownCount == 1 && mock.LeftUpCount >= 1 && !mock.LeftHeld);

        var okMock = new MockInputBackend(999);
        Require(InputStep.RunDrag(okMock, -500, 100, -200, 250, 4) == 0);
        Require(okMock.LeftDownCount == 1 && okMock.LeftUpCount >= 1 && !okMock.LeftHeld);

        Require(InputStep.RunClick(okMock, -400, 120, true, false) == 0);
        Require(!okMock.RightHeld && okMock.RightDownCount == 1 && okMock.RightUpCount == 1);

        Require(InputStep.RunClick(okMock, 200, 200, false, true) == 0);
        Require(!okMock.LeftHeld && okMock.LeftDownCount == 3);

        // Blocked dangerous hotkeys must never press any key
        Require(InputStep.RunHotkey(okMock, "Alt+F4") == 2);
        Require(InputStep.RunHotkey(okMock, "Win+R") == 2);
        Require(okMock.KeysHeld.Count == 0);

        // Mid-hotkey abort must still release held modifier
        var abortKeyMock = new MockInputBackend(1);
        Require(InputStep.RunHotkey(abortKeyMock, "Ctrl+C") == 3);
        Require(abortKeyMock.KeysHeld.Count == 0);

        // Valid hotkey & Unicode
        Require(InputStep.RunHotkey(okMock, "Ctrl+C") == 0);
        Require(okMock.KeysHeld.Count == 0);
        Require(InputStep.RunKey(okMock, "Enter") == 0);
        Require(InputStep.RunUnicode(okMock, "你好 HH") == 0);
        Require(okMock.Typed == "你好 HH");
        Require(InputStep.RunUnicode(okMock, "bad\nline") == 3);
    }

    sealed class MockInputBackend : InputStep.IInputBackend {
        int safeBudget;
        public int LeftDownCount, LeftUpCount, RightDownCount, RightUpCount;
        public bool LeftHeld, RightHeld;
        public HashSet<ushort> KeysHeld = new HashSet<ushort>();
        public string Typed = "";
        public MockInputBackend(int budget) { safeBudget = budget; }
        public bool StillSafe() { return --safeBudget >= 0; }
        public bool MoveAbsolute(int x, int y) { return true; }
        public bool MouseButton(bool right, bool down) {
            if (right) { if (down) { RightDownCount++; RightHeld = true; } else { RightUpCount++; RightHeld = false; } }
            else { if (down) { LeftDownCount++; LeftHeld = true; } else { LeftUpCount++; LeftHeld = false; } }
            return true;
        }
        public bool MouseWheel(int delta) { return true; }
        public bool KeyVirtual(ushort vk, bool down) {
            if (down) KeysHeld.Add(vk); else KeysHeld.Remove(vk);
            return true;
        }
        public bool KeyUnicode(char ch) { Typed += ch; return true; }
        public void SleepMs(int ms) { }
    }
}
