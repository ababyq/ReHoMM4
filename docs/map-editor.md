# The Heroes IV map editor (c_e_mod.exe): what a port would take

Observed 2026-12-04 on `E:\Game\windows\Heroes4 EQmod` (Equilibris 3.51
install). This is the feasibility note for the "map editor" feature
request, not a plan of record yet.

## The binary

| | |
| --- | --- |
| file | `c_e_mod.exe`, 4,518,220 bytes, PE32 i386 GUI |
| image | base 0x400000, size 0x48E000, entry 0x262F66, built Tue Dec 20 2002 |
| sections | .text 0x1000/0x31C54F, .rdata, .data, .rsrc (0x2F73E), `.Silvana` (import table at RVA 0x48D020) |
| packing | none (the `.Silvana` section holds only the import descriptors) |
| UI | Win32 + a bundled widget toolkit whose classes appear as `SECButton`, `SECComboBtnEdit`, `SECListEdit`, `SECFakeButton`, `SECListBoxEditor`, `nsSysCommandEx::ScxButtonMsgFilter` — no MFC (`Afx` appears 4 times, `CMainFrame` never) |
| imports | 516 across 14 DLLs: user32 194, kernel32 161, gdi32 76, ole32 24, comctl32 23, advapi32 14, oleaut32 9, shell32 5, comdlg32 3, winspool 3, winmm 1, oledlg 1, olepro32 1, h4_camp.dll 1 |
| drawing | GDI only (no ddraw/d3d import); dialogs, menus (`LoadMenuA`), accelerators (`LoadAcceleratorsA`), `MapDialogRect` |

`h4_camp.dll` (11,264 bytes, 2008) is a dependency the editor loads; the
game's own install also ships it but the H4 port does not use it.

## The lift works

`recomp_lift --exe c_e_mod.exe --symbols <empty> --out out --manifest ''`
(x86recomp release build):

```
functions: 41148 (1 from Ghidra/exports, 41147 discovered: 6919 via code
pointers, 25672 via data pointers; 32254 weak)
jump tables: 0 from Ghidra, 65 recovered
instructions: 1265932, unimplemented sites: 104, files: 106
```

So the machine code recompiles completely (104 unimplemented instruction
sites out of 1.27M, ~143 MB of generated C++); the product constraint
"no runtime decoding" is satisfiable. `h4_camp.dll` would need the same
treatment or a replacement of its single import.

## The real work is the HLE surface

The runtime today registers 420 handlers in total (all DLLs). For the
editor's DLLs the counts are user32 106, gdi32 21, advapi32 18, shell32 4,
winmm 2 — and **0** for comctl32, ole32/oleaut32/olepro32/oledlg,
comdlg32, winspool. The gdi32 layer is a "query only, drawing succeeds
without output" shim built for the game, which draws through DirectDraw;
the editor draws its map and widgets through GDI, so it needs a real
rasterizer (device contexts, bitmaps, palettes, blits, lines, text).

Order of work, if this is built:

1. GDI raster layer over `gfx::Device` (DC/bitmap model, `BitBlt`,
   `StretchBlt`, `SetDIBitsToDevice`, `PatBlt`, `LineTo`, `Rectangle`,
   `FillRect`, `DrawText`, palettes/`SelectPalette`, region clipping).
2. user32 growth: child windows, the dialog manager
   (`CreateDialogIndirectParam`, `DefDlgProc`, `IsDialogMessage`,
   `EndDialog`, `MapDialogRect`), menus and accelerators, `WM_PAINT` /
   `BeginPaint`, scrollbars, `SetCapture`.
3. comctl32 subset actually used (strings in the exe name
   `SysListView32`, `SysTreeView32`, `ToolbarWindow32`,
   `msctls_statusbar32`, `SysTabControl32`, progress/trackbar/updown);
   the SEC toolkit appears custom-drawn, but these controls still appear.
4. comdlg32 file dialogs reduced to the existing app picker, OLE reduced
   to no-op stubs where the editor only offers clipboard/drag-drop,
   `h4_camp.dll`'s import reimplemented.
5. An `editor` app target next to the game (lifted editor code + runtime +
   the extended HLE), first on the Windows desktop build, then Android
   with the same touch handling the installer uses.

Rough size: "window opens, menus work, a map loads and saves" is the first
milestone (about a week of work); a usable editor on Android is a
multi-week project, comparable in scope to the game port itself though
concentrated in GDI/user32 rather than retail middleware.
