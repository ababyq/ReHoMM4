#!/usr/bin/env python3
"""Temporary combat-UI patches for h4mod.exe (Equilibris engine).

  python tools/patch_combat_ui.py          # apply
  python tools/patch_combat_ui.py revert   # restore game/h4mod.exe.orig

Patches (VA-addresses in the retail image, h4mod.exe shares the layout):
  A   retreat (flee) button: drop the command-handler binding done by the
      t_combat_window constructor.  The block 0x62FA15..0x62FA52 creates a
      t_bound_handler around member fn 0x632CF0 and appends it to the button's
      +0xCC command list.  That handler walks the battle's context, which by
      then has been freed -> C0000005.  The block's net stack effect is zero
      (4 pushes, then add esp,0x10), so a plain jmp over it is safe; the button
      object itself is still created, it just never runs a command.
  B   combat-result dialog is never shown:
        inline creation path 0x7FCC5B..0x7FCC61 NOP (push 0 / call 0x720C80)
        factory creation path  0x7FC538..0x7FC544 NOP (push 0 / mov ecx,esi /
                               mov [esp+8],esi / call 0x720C80)
"""
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXE = os.path.join(ROOT, "game", "h4mod.exe")
ORIG = EXE + ".orig"

SECTIONS = [
    (0x1000, 0x56E2F2, 0x401000),   # .text
    (0x570000, 0xD6000, 0x970000),  # .rdata
    (0x646000, 0x8F7A5, 0xA46000),  # .data
]


def off(va):
    for raw, size, base in SECTIONS:
        if base <= va < base + size:
            return raw + (va - base)
    raise ValueError("VA %08X not in a known section" % va)


NOP = 0x90


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "revert":
        if not os.path.exists(ORIG):
            sys.exit("no backup at %s" % ORIG)
        shutil.copyfile(ORIG, EXE)
        print("reverted", EXE)
        return

    if not os.path.exists(ORIG):
        shutil.copyfile(EXE, ORIG)
        print("backup written to", ORIG)
    data = bytearray(open(EXE, "rb").read())

    # A: jmp over the handler binding
    start, end, target = 0x62FA15, 0x62FA52, 0x62FA53
    a, b = off(start), off(end) + 1
    n = b - a
    jmp = b"\xE9" + (target - (start + 5)).to_bytes(4, "little", signed=True)
    data[a:b] = jmp + bytes([NOP]) * (n - 5)
    print("jmp over retreat-handler binding  %08X..%08X -> %08X" % (start, end, target))

    # B: never show the combat-result dialog
    for start, end, what in [
        (0x7FCC5B, 0x7FCC61, "result dialog show (inline)"),
        (0x7FC538, 0x7FC544, "result dialog show (factory)"),
    ]:
        a, b = off(start), off(end) + 1
        data[a:b] = bytes([NOP]) * (b - a)
        print("nop %-33s %08X..%08X" % (what, start, end))

    open(EXE, "wb").write(bytes(data))
    print("patched", EXE)


if __name__ == "__main__":
    main()
