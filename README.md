# 英雄无敌 IV 原生移植 · 移动版（Heroes IV Mobile）

[![Android 10+](https://img.shields.io/badge/Android-10%2B%20arm64-3DDC84?logo=android&logoColor=white)](#-怎么玩-android)
[![版本](https://img.shields.io/badge/version-0.6.0-blue)](CHANGELOG.md)
[![许可](https://img.shields.io/badge/license-MIT-green)](LICENSE)

> **本仓库是 [evilHazzarD/ReHoMM4](https://github.com/evilHazzarD/ReHoMM4) 的衍生版本（fork）。**
> 原项目是《英雄无敌 IV 完全版》的原生移植（Windows / macOS / Linux / iOS / Android / Switch /
> 浏览器），没有模拟器、没有 Wine，直接在真机上运行。
> **本仓库由 [@ababyq](https://github.com/ababyq) 维护，专注于 Android 手机/平板的体验：
> 首次安装引导、中文支持、触控与设置、模组（EQmod/Equilibris）支持等。**
> 感谢原作者 **evilHazzarD** 与所有贡献者——没有他们的工作，就没有这个仓库里的任何东西。
> 原版项目主页：<https://github.com/evilHazzarD/ReHoMM4>

**语言 / Languages：** [简体中文](#简体中文) · [English](#english) · [繁體中文](#繁體中文)

---

## 简体中文

### 这是什么

《英雄无敌 IV：疾风战场 / 阴云密布》的原生移植（基于 evilHazzarD/ReHoMM4），并针对**手机**做了增强。
游戏本体不在仓库里：程序会从**你自己购买的 GOG 版游戏**里取游戏数据，代码仓库不含任何游戏文件。

- 无需模拟器 / Wine：`heroes4.exe` 的代码由 [x86recomp](https://github.com/JTM-rootstorm/x86recomp)
  静态反编译成原生代码，画面与声音走 SDL3（Android 上用 Vulkan）。
- 宽屏：所有界面铺满屏幕，冒险地图显示更多、城镇与战斗有侧边栏。
- 触控：手机、平板原生触摸操作，另有「触控板模式」。
- 中文：菜单与界面中文正常显示（GBK 字体表）。

### 本仓库相对上游的改动

上游 **v0.5.5** 之后的全部改动（Android 方向；本仓库在上游基础上新增的两个提交）：

**安装与数据**
- 首次安装引导新增 **「导入数据压缩包 (.zip)」**：在系统文件选择器里选一个游戏数据 zip
  （自带一层文件夹也能自动识别），解包后直接进入游戏。与原有的 GOG 账号下载、GOG 安装包文件、
  使用已安装的文件夹三种方式并列。
- 安装器界面修复：菜单按钮点击、触摸/鼠标事件去重、选择器返回处理；适配手机横屏。

**中文与模组**
- **模组支持（EQmod / Equilibris 3.5 及以其为基础制作的 Mod）**：新增 `h4/src/mod_loader.*`，
  在模组启动前注入 `8bpp16.fon` 字体表（`0xAD5FFC` 单例表）、映射模组代码使用的固定地址内存区，
  并给 `lifter.manifest` 增加 60 个 EQmod 钩子入口，使模组在 PE 头尾注入的 133 处代码能正常执行。
- 中文界面 / GBK 文本处理（菜单、面板、模组中文）。

**触控与设置**
- 手机标题菜单右上角新增 **设置（齿轮）** 入口；修复设置面板与徽标在菜单不重绘时的显示/位置问题。
- 新增 **触控板模式**：手指移动指针、点击在指针处生效（与「直接模式」相对），可在设置里切换并保存。
- 设置项排列与说明修正（语言、缩放、渲染器、跳过开场动画、触控板模式、同步存档等）。

**布局与稳定性**
- 宽屏/窗口布局修复：窗口树与侧边栏、面板定位修正（日志可开关 `H4_DUMP_WINDOWS=1`）。
- Android 默认 `umask` 修正：日志与存档可被 `adb` 读取，方便排查问题。
- Android 静态构建修复：`-DRECOMP_STATIC_APP=ON` 时把运行时/HLE 静态链接进 `h4`，
  修复「导入 DDraw 未实现」导致的启动崩溃（`DirectDrawCreateEx` 未处理）。
- 新的启动器图标与中文应用名「英雄无敌IV」。

**文档**
- `docs/map-editor.md`：地图编辑器（`c_e_mod.exe`）移植可行性分析（反编译结果、需要补的 GDI/user32 API）。

> 上游原有的多平台构建、浏览器版、随机地图、多人游戏、翻译等能力全部保留，
> 详见 [上游 README](https://github.com/evilHazzarD/ReHoMM4#readme)。

### 怎么玩（Android）

**设备要求**：Android 10 或更高，64 位（arm64），约 3 GB 空闲空间。

1. 在 [Releases](https://github.com/ababyq/ReHoMM4/releases) 下载
   `reHoMM4-v0.6.0-android_arm64.apk`，允许「未知来源」后安装。
   （若之前装过其它签名的版本，需先卸载旧版再装。）
2. 准备**你自己的**《英雄无敌 IV 完全版》游戏数据（GOG 购买版）——三选一：
   - **GOG 账号下载**：安装器里点「Sign in to GOG.com and download」，登录你自己的 GOG 账号下载；
   - **GOG 安装包**：把 `setup_heroes_of_might_and_magic_4_complete_*.exe` 放进手机，
     安装器里点「Install from GOG installer files」选中它；
   - **已有文件夹 / zip**：手机上已经有安装好的游戏文件夹，选「Use an installed game (its folder)」；
     或把游戏数据打成 zip（`h4mod.exe` 或 `heroes4.exe` 所在的文件夹，外面套一层文件夹也可以），
     选 **「Import a data archive (.zip)」**。
3. 等待解包完成（约 1 GB），自动进入游戏。
4. 操作：
   - 单指点击 = 鼠标左键；双指轻点 = 鼠标右键（查看帮助/详情）；在缩放视图里双指拖动可平移/缩放画面；
   - 标题菜单右上角 **齿轮** = 设置，游戏中顶部中央也有设置与快捷入口；
   - 设置里可切换 触控板模式、跳过开场动画、缩放、渲染器、语言、同步存档等；
   - 多人：**多人游戏 → 主机 / 加入 → Direct TCP/IP**，同局域网内输入主机 IP。
5. 提示：若画面异常（Vulkan 驱动问题），在设置里切换渲染器；模组请把模组文件放进游戏目录后重启。

### 已测试

- Android：联想拯救者 Y700（Lenovo TB323FU，骁龙 8 Elite，Android 16）真机安装、首次引导
  （GOG 文件 / 文件夹 / zip 三种路径）、进入中文标题菜单、设置面板、EQmod 模组启动。
- 上游在 macOS / iOS / Windows / Linux / Switch 的测试见上游仓库。

### 已知问题

- **地图编辑器尚未移植**：手机端已能游玩编辑器做出的地图；把编辑器本身移植过来是独立工程，
  可行性见 [`docs/map-editor.md`](docs/map-editor.md)。
- 部分机型 Vulkan 驱动问题需在设置中切换渲染器。
- 本仓库发布的 APK 目前为**自签名（debug key）**，仅供自行安装测试。

### 构建

与上游一致，见 [上游 README · Building from source](https://github.com/evilHazzarD/ReHoMM4#building-from-source)
与 [`platforms/README.md`](platforms/README.md)。Android：

```sh
tools/build.sh              # 从你自己的 GOG 安装包准备游戏数据与符号
platforms/deps.sh android
platforms/build.sh android  # -> HeroesIV-android_arm64.apk
```

本仓库的 Android 构建用到 `-DRECOMP_STATIC_APP=ON`（运行时静态链接）。

### 致谢

- **[evilHazzarD/ReHoMM4](https://github.com/evilHazzarD/ReHoMM4)** —— 本项目的全部基础：
  原生移植、图形/声音、安装器、随机地图、多人游戏、翻译体系。感谢作者与所有贡献者。
- **[HoMM4Deadware](https://github.com/LeoDeadware/HoMM4Deadware)**（LeoDeadware，MIT）——
  移植的第一版与乌克兰语翻译。
- **[x86recomp](https://github.com/JTM-rootstorm/x86recomp)** —— 静态反编译运行时（MIT）。
- **[HommaRe](https://github.com/livmaster-dev/HommaRe-public)**（Ilia，MIT）—— 云存档思路。
- **[homm4-random-map-generator](https://github.com/tishonator/homm4-random-map-generator)**（Tihomir Ivanov）——
  随机地图生成器。
- SDL3、ffmpeg（LGPL）、innoextract、Boost、XZ、glslang、SPIRV-Cross、DXVK、FSR 等第三方组件，
  各自的许可见 `THIRD_PARTY_NOTICES.txt` 与 `licenses/`。
- **GOG / Ubisoft**：游戏本体、音乐、数据均来自你自己购买的正版游戏；商标归 Ubisoft 所有。

### 许可

移植自身代码、工具与图标：**MIT**（见 [`LICENSE`](LICENSE)），其中来自 HoMM4Deadware 的部分
保留 LeoDeadware 的版权。许可不覆盖游戏本体：游戏本体始终是你自己的 GOG 正版。
《魔法门之英雄无敌》是 Ubisoft 的商标；本项目为非官方粉丝项目，与 Ubisoft、GOG 无关。

---

## English

### What this is

A **fork of [evilHazzarD/ReHoMM4](https://github.com/evilHazzarD/ReHoMM4)** — a native port of
*Heroes of Might and Magic IV: The Complete Edition* — with Android phones and tablets as the
focus. All credit for the port itself goes to **evilHazzarD and the upstream contributors**;
this fork only adds mobile-oriented work on top of their v0.5.5.

The game is **not** in this repository: the app takes the game files from your own GOG copy.
There is no emulator and no Wine: `heroes4.exe` is translated ahead of time by
[x86recomp](https://github.com/JTM-rootstorm/x86recomp), and graphics/sound run on SDL3
(Vulkan on Android).

### What this fork changed (on top of upstream v0.5.5)

**Install and data**
- The first-start installer has a fourth path: **“Import a data archive (.zip)”** — pick a zip of
  the game data (one wrapping folder is fine, it is hoisted) in the system file picker.
- Installer fixes: menu buttons and touch/mouse press de-duplication, picker results, landscape phones.

**Chinese text and mods**
- **Mod support (EQmod / Equilibris 3.5, etc.)**: `h4/src/mod_loader.*` installs the mod's
  `8bpp16.fon` glyph table (the singleton at `0xAD5FFC`), maps the fixed-address arena the mod's
  injected code uses, and `lifter.manifest` gains 60 EQmod hook entry points so the 133 code caves
  the mod writes into the PE header/tail lift and run.
- Chinese UI / GBK text handling.

**Touch and settings**
- A **settings gear** at the top-right of the title menu on phones, with the panel/badge
  refresh fixed when the menu is idle.
- **Trackpad mode**: a finger moves the pointer and a tap clicks where it is (vs. the direct mode);
  toggled in Settings and saved.
- Settings rows fixed and extended (language, scaling, renderer, skip intro, trackpad mode, save sync…).

**Layout and stability**
- Wide-screen/window layout fixes (window tree/class logging with `H4_DUMP_WINDOWS=1`), side-panel placement.
- Android `umask` fix so logs and saves are readable with `adb`.
- Android static build fix: with `-DRECOMP_STATIC_APP=ON` the runtime/HLE are linked into `h4`,
  which fixes the start-up crash on an unimplemented `DirectDrawCreateEx` import.
- New launcher icon and Chinese app name «英雄无敌IV».

**Docs**
- `docs/map-editor.md`: porting the map editor (`c_e_mod.exe`) — lift results and the missing GDI/user32 API surface.

Everything upstream has (all platforms, browser build, random maps, multiplayer, translations)
is still here — see the [upstream README](https://github.com/evilHazzarD/ReHoMM4#readme).

### How to play (Android)

Requirements: Android 10+, 64-bit (arm64), about 3 GB free space.

1. Download `reHoMM4-v0.6.0-android_arm64.apk` from
   [Releases](https://github.com/ababyq/ReHoMM4/releases) and install it (allow unknown sources;
   if an app with a different signature was installed before, uninstall it first).
2. Provide **your own** *Heroes of Might and Magic IV: Complete Edition* files (GOG):
   - **GOG account**: “Sign in to GOG.com and download” in the installer;
   - **GOG installer**: put `setup_heroes_of_might_and_magic_4_complete_*.exe` on the phone and
     pick it with “Install from GOG installer files”;
   - **Existing folder / zip**: “Use an installed game (its folder)”, or zip the folder holding
     `h4mod.exe`/`heroes4.exe` and pick **“Import a data archive (.zip)”**.
3. Wait for the unpack (about 1 GB); the game starts.
4. Controls: one-finger tap = left click, two-finger tap = right click; the **gear** at the top
   right of the title menu (and the badge at the top centre in game) opens Settings — trackpad mode,
   skip intro, scaling, renderer, language, save sync. Multiplayer: **Multiplayer → Host/Join →
   Direct TCP/IP** on the same LAN.
5. If the picture is broken (Vulkan driver), switch the renderer in Settings.

### Known issues

- The **map editor is not ported** yet: editor-made maps play fine; porting the editor itself is a
  separate project (see [`docs/map-editor.md`](docs/map-editor.md)).
- The APK here is **debug-signed** — for sideloading and testing only.
- Some Vulkan drivers need the renderer switched in Settings.

### Building

See [upstream: Building from source](https://github.com/evilHazzarD/ReHoMM4#building-from-source).
Android: `tools/build.sh`, `platforms/deps.sh android`, `platforms/build.sh android`.
This fork builds Android with `-DRECOMP_STATIC_APP=ON`.

### Credits

- **[evilHazzarD/ReHoMM4](https://github.com/evilHazzarD/ReHoMM4)** — everything this fork is
  built on; thank you. **HoMM4Deadware** (LeoDeadware, MIT) — the first port and the Ukrainian
  translation. **x86recomp** (JTM-rootstorm, MIT). **HommaRe** (Ilia, MIT) — cloud saves.
  **homm4-random-map-generator** (Tihomir Ivanov). SDL3, ffmpeg (LGPL), innoextract, Boost, XZ,
  glslang, SPIRV-Cross, DXVK, FSR and the rest: licenses in `THIRD_PARTY_NOTICES.txt` and `licenses/`.
- The game is yours from GOG. Heroes of Might and Magic is a trademark of Ubisoft; this is a fan
  project, unaffiliated with Ubisoft or GOG.

### License

MIT for the port's own code, tools and icon (see [`LICENSE`](LICENSE)); parts from HoMM4Deadware
keep LeoDeadware's copyright. The license does not cover the game itself.

---

## 繁體中文

**這是 [evilHazzarD/ReHoMM4](https://github.com/evilHazzarD/ReHoMM4) 的分支**，
針對 Android 手機／平板加強：首次安裝可**匯入遊戲資料 zip**、中文介面（GBK）、
**觸控板模式**與設定齒輪、**模組（EQmod／Equilibris）支援**、寬屏版面與日誌權限修正。
原生移植、圖形音效、安裝器、隨機地圖、多人遊戲與翻譯全部來自原作者 evilHazzarD 與貢獻者，
**衷心感謝**。遊戲本體不在倉庫中，請使用你自己購買的 GOG 版《魔法門之英雄無敵 IV 完全版》。

玩法：下載 `reHoMM4-v0.6.0-android_arm64.apk` 安裝 → 首次啟動選擇 GOG 下載／GOG 安裝檔／
既有資料夾／**匯入資料 zip** → 等待解包約 1 GB → 單指點擊＝左鍵、雙指點擊＝右鍵，
標題畫面右上角齒輪＝設定（觸控板模式、跳過開場、縮放、渲染器、語言等）。
多人：**多人遊戲 → 主機／加入 → Direct TCP/IP**（同一區域網路）。
地圖編輯器尚未移植（參見 [`docs/map-editor.md`](docs/map-editor.md)）。

《魔法門之英雄無敵》為 Ubisoft 商標；本專案為非官方愛好作品，與 Ubisoft、GOG 無關。
授權：移植程式碼 MIT（見 [`LICENSE`](LICENSE)），不包含遊戲本體。
