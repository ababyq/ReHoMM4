# 地图编辑器（安卓端）实现计划

本文件记录「ReHoMM4 安卓版内置地图编辑器」这一需求的可行性结论与落地计划。
分析基于仓库内 `docs/map-editor.md`（上游英文可行性笔记）与数据包
`reHoMM4-data-eqmod-utf8.zip` 中的编辑器本体。

## 1. 现状

- 数据包里有原版《英雄无敌4》的地图编辑器：`c_e_mod.exe`（4,518,220 字节，2002 年，PE32 i386，
  无壳）和它唯一的自家依赖 `h4_camp.dll`（11,264 字节，2008 年）。
- 它是一个纯 Win32 GUI 程序：自绘控件库（`SECButton`、`SECComboBtnEdit`、`SECListEdit`、
  `SECListBoxEditor`、`nsSysCommandEx::ScxButtonMsgFilter` …），全部用 GDI 画（没有 DirectDraw），
  用 `user32` 的窗口/对话框/菜单/加速键和 `comctl32` 的列表、树、状态栏等控件。
- 本项目（ReHoMM4）是 x86 静态重编译移植：游戏 exe 被 `recomp_lift` 反编译成 C++，由自己的
  Android/桌面运行时把它当“guest”跑。编辑器同样是 x86 PE，**可以被同一套工具 lift**：
  `recomp_lift` 载入它得到 41,148 个函数、1,265,932 条指令（约 143 MB 生成的 C++），
  只有 104 个未实现点。
- 真正的缺口在 HLE（把 Windows API 模拟给 lift 出来的代码）：
  - `gdi32` 目前只是为了查询而存在，绘制没有输出（游戏本体走 DirectDraw，不需要它）；
    编辑器要真正的 GDI 光栅化。
  - `user32` 已实现一部分（窗口/消息），但对话框管理器、菜单、滚动条、`SetCapture` 等编辑器依赖的
    部分还没做；`comctl32`/`comdlg32`/`ole32`/`oleaut32` 基本为 0。

结论：**安卓端内置编辑器是数周级工程量**，不是本次改动范围内能完成的事；但它不是不可行，
路线和顺序是清楚的。

## 2. 分阶段计划

每一阶段都可以独立验收，前一阶段不阻塞后一阶段的设计。

### 阶段 0：在桌面上把编辑器跑起来（约 0.5–1 天）

先不碰安卓，用现有的桌面 x86recomp 运行时载入 `c_e_mod.exe` 的 lift 产物，确认：
- 生成代码能编译、入口能进、崩溃点在哪里；
- 记录缺失的 API 调用次数（`user32`/`gdi32`/`comctl32` 各哪些），形成精确清单。

产出：`docs/map-editor-imports.md`（缺失 API 清单）+ 一个 `tools/` 下的桌面启动脚本。

### 阶段 1：GDI 光栅层（约 1 周）

编辑器所有可见内容都经由 GDI，所以这是第一块必须做的：

- DC 状态机：`CreateCompatibleDC`、`SelectObject`（位图/画笔/字体/调色板）、`SaveDC/RestoreDC`、
  `SetMapMode`/窗口-视口变换、`SetBkMode`/`SetTextColor`/`SetROP2`。
- 位图与调色板：`CreateBitmap`/`CreateDIBSection`、`GetDIBits`、8bpp 调色板、离屏拷贝。
- 绘制原语：`BitBlt`、`StretchBlt`、`PatBlt`、`SetDIBitsToDevice`、`Rectangle`、`FillRect`、
  `LineTo`、`MoveToEx`、`TextOutA/W`、`DrawTextA/W`、`ExtTextOut`、裁剪区。
- 后端：写入本项目 `gfx::Device` 的 ARGB picture，再按现有的 frame 呈现/缩放路径显示；
  编辑器窗口按 800x600 或 1024x768 的客户区画，Android 上按 frame 缩放。

验收：编辑器主窗口能显示出地图网格和工具栏，鼠标移动时状态栏更新。

### 阶段 2：user32 对话框与菜单（约 1–2 周）

- 对话框管理器：`CreateDialogIndirectParam`、`DefDlgProc`、`IsDialogMessage`、`MapDialogRect`、
  `EndDialog`、`GetDlgItem`/`SetDlgItemText`、多页属性页 `PropertySheet`。
- 菜单：`CreateMenu`/`AppendMenu`/`SetMenu`/`TrackPopupMenu`/`WM_COMMAND` 分发、加速键表。
- 窗口细节：子窗口/剪辑（`WS_CLIPCHILDREN`）、`WM_PAINT`+`BeginPaint`/`EndPaint`、滚动条、
  `SetCapture`/`ReleaseCapture`、`InvalidateRect`、`GetKeyState`/`GetCursorPos`。
- 输入：把 Android 触摸事件翻译成鼠标+键盘（左键=点按，右键=长按，滚轮=双指，键盘=软键盘）。

验收：菜单能打开、文件对话框之外的对话框能出现并交互。

### 阶段 3：comctl32 控件子集（约 1 周）

编辑器用到的控件集中在这几个，按需用现有 `app_ui` 重写或直接在 HLE 里实现：
`SysListView32`、`SysTreeView32`、`ToolbarWindow32`、`msctls_statusbar32`、`SysTabControl32`、
进度条、Trackbar、UpDown、Edit。

### 阶段 4：文件对话框与 OLE（约 3–5 天）

- `comdlg32` 的文件打开/保存对话框改接安卓的 SAF 选择器：复用安装器已有的
  `install::BeginPickFiles`/`PickedFiles`/`EndPickedFiles`（`h4/src/install/platform.h`），
  选中结果作为路径交给 HLE。
- OLE 拖放（编辑器用它把物件拖到地图上）做存根，触摸上改为“长按选中 → 点按放置”。
- `h4_camp.dll` 的唯一 import 重实现（战役编辑器相关，可选）。

### 阶段 5：编辑器入口与安卓集成（约 1 周）

- 新增构建目标或在游戏内作为第二个 guest 载入编辑器；入口放在「设置 > 基础设置」里的
  「地图编辑器」按钮（与本次新增的 tab 结构一致）。
- 地图目录：读写游戏 `maps/` 与 `RandomMaps/` 文件夹（与随机地图生成器一致）。
- 屏幕：横屏、4:3 或自定义；小屏用双指缩放和拖动视口；软键盘用于数值/文本属性。
- 生命周期：进入编辑器时暂停游戏 guest，退出时回到菜单。

### 阶段 6：验证（持续）

- 用数据包里的官方地图逐个打开、保存、再用游戏加载，确认不破坏地图。
- 与 PC 上原版编辑器的产出的 `.h4c` 做二进制/语义对比。
- 崩溃收集与日志（`h4: ...` 前缀，与现有移植一致）。

## 3. 风险与替代方案

- 主要风险是 GDI 光栅器和对话框管理器的细节量；阶段 1–2 做完之前不能承诺可用日期。
- 替代方案一（今天就能用）：在 PC 上用数据包里自带的 `c_e_mod.exe` 改图，再把地图文件拷到
  平板/手机的存档目录。本次交付不改变这一点。
- 替代方案二（较省力）：只做“地图文件管理”（查看/删除/导入导出地图），不做可视化编辑；
  这部分可以复用存档管理的 SAF 逻辑，1–2 天可完成。
- 替代方案三：先做只读地图预览（渲染地形缩略图），再逐步加编辑。适合作为中间里程碑。

## 4. 本次改动范围

本次提交只包含设置界面重构（基础设置 / 存档管理 / 金手指 / 随机地图四个 tab）、
安卓存档导出导入、随机地图生成入口，以及把设置齿轮移出主视野。地图编辑器本身没有改动，
本文件是它的落地计划。
