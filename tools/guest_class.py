#!/usr/bin/env python3
"""Find class vtable / ctor / creation sites in h4mod.exe given its RTTI name."""
import struct, subprocess, sys

PATH = 'game/h4mod.exe'
D = open(PATH, 'rb').read()
SECT = [('.text', 0x1000, 0x56E2F2, 0x401000),
        ('.rdata', 0x570000, 0xD6000, 0x970000),
        ('.data', 0x646000, 0x8F7A5, 0xA46000),
        ('.rsrc', 0x8B7000, 0x3000, 0xAD6000)]

def va2off(va):
    for n, raw, sz, base in SECT:
        if base <= va < base + sz: return raw + (va - base)
    return None

def off2va(off):
    for n, raw, sz, base in SECT:
        if raw <= off < raw + sz: return base + (off - raw)
    return None

def rd32(va): return struct.unpack_from('<I', D, va2off(va))[0]

def find_name(s):
    return D.find(s.encode())

def refs(val, lo=0x970000, hi=0xA46000):
    """dword values == val inside [lo,hi) (i.e. pointers)."""
    out = []
    for n, raw, sz, base in SECT:
        if base + sz <= lo or base >= hi: continue
        start = max(raw, raw + (lo - base)); end = min(raw + sz, raw + (hi - base))
        blob = D[start:end]
        needle = struct.pack('<I', val)
        i = blob.find(needle)
        while i >= 0:
            out.append(off2va(start + i)); i = blob.find(needle, i + 4)
    return out

name = sys.argv[1]
off = find_name(name)
if off < 0: sys.exit('name not found')
nameva = off2va(off)
td = nameva - 8
loc = None
for r in refs(td):
    l = r - 12
    if rd32(l) == 0:  # signature
        loc = l
vts = refs(loc) if loc else []
vtables = [v + 4 for v in vts]
print('name VA %08X td %08X locator %08X vtables %s' % (nameva, td, loc or 0, ['%08X' % v for v in vtables]))
ctors = []
for vt in vtables:
    needle = struct.pack('<I', vt)
    for n, raw, sz, base in SECT[:1]:
        blob = D[raw:raw + sz]
        i = blob.find(needle)
        while i >= 0:
            off2 = raw + i
            # check opcode C7 before
            if D[off2 - 1] == 0xC7 or D[off2 - 2] == 0xC7:
                ctors.append(off2va(off2)); print('  ctor-candidate at %08X (immediate)' % off2va(off2))
            i = blob.find(needle, i + 4)
# also callers of candidate ctor: E8 rel32 -> target
for c in ctors:
    for n, raw, sz, base in SECT[:1]:
        for i in range(raw, raw + sz - 5):
            if D[i] != 0xE8: continue
            rel = struct.unpack_from('<i', D, i + 1)[0]
            tgt = off2va(i) + 5 + rel
            if tgt == c:
                print('  call ctor %08X from %08X' % (c, off2va(i)))
