#!/usr/bin/env python3
"""Disassemble a range of the guest PE with capstone.

usage: guest_dis.py EXE VA HEXLEN [VA HEXLEN ...]
"""
import struct
import sys

import capstone


def sections(d):
    pe = struct.unpack_from('<I', d, 0x3C)[0]
    nsec = struct.unpack_from('<H', d, pe + 6)[0]
    optsz = struct.unpack_from('<H', d, pe + 20)[0]
    base = struct.unpack_from('<I', d, pe + 24 + 28)[0]
    sec = pe + 24 + optsz
    out = []
    for i in range(nsec):
        off = sec + i * 40
        name = d[off:off + 8].rstrip(b'\0').decode(errors='replace')
        vsz, va, rsz, roff = struct.unpack_from('<IIII', d, off + 8)
        out.append((name, va, vsz, rsz, roff))
    return base, out


def main():
    exe, base, secs = sys.argv[1], None, None
    d = open(exe, 'rb').read()
    base, secs = sections(d)

    def rva2off(va):
        r = va - base
        for name, sv, vs, rs, ro in secs:
            if sv <= r < sv + max(vs, rs):
                return ro + (r - sv)
        return None

    md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
    md.detail = False
    for arg in sys.argv[2:]:
        va, ln = arg.split(':')
        va, ln = int(va, 16), int(ln, 16)
        off = rva2off(va)
        print('=== %08X..%08X ===' % (va, va + ln))
        if off is None:
            print('  (not in image)')
            continue
        code = d[off:off + ln]
        for i in md.disasm(code, va):
            print('%08X  %-20s %s %s' % (i.address, i.bytes.hex(), i.mnemonic, i.op_str))


main()
