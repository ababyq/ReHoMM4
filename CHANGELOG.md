# Changelog

Each release's notes on GitHub are its section here (tools/release/make_release.sh). Newest first.

## 0.7.1

The Linux desktop builds now follow the game's own display settings: in the game's Options → 显示 page the resolution (800×600 / 1024×768 / 1280×1024) and 全屏 (full screen) work again — a window of exactly that size, or the game filling the screen scaled and centred — and the choice is saved and restored at the next start. An **arm64 (aarch64) Linux build** joins x86-64, both are also provided as single-file **AppImages**, and the Android APK is rebuilt from the same source. The **GOG installer support is removed**: the apps now only run the mod version (`h4mod.exe`), imported as the mod's data archive (`.zip`) or a ready mod folder. A HarmonyOS port is still not released (compile-time preparation only).

**New / 新增**

- **Linux 桌面版：游戏内的显示设置可用了。** 游戏「选项 → 显示」页的「屏幕分辨率」（800×600 / 1024×768 / 1280×1024）与「全屏」复选框在桌面版重新生效：窗口模式时窗口就是所选分辨率的大小（5:4 窗口不再被压成 4:3 的 1200×960），全屏时把 4:3 画面按比例放大到屏幕并留黑边；点确定立即生效（对话框、主菜单等按新尺寸重新排版并重画），选择写入 `player/layout`、`player/windowed`，下次启动自动恢复（上次是全屏则启动即全屏）。桌面版不再使用手机版的「宽屏」拉伸，屏幕分辨率就是游戏自己的分辨率。
- **Linux ARM64 桌面版**（`HeroesIV-linux-arm64.tar.gz`，约 38 MB）：aarch64 构建，内容与 x86-64 包相同（同一份源码、`platforms/build.sh linux-arm64` 构建；已核对包内 `ReHoMM4` 与 `libSDL3.so.0` 均为 ARM aarch64，但本机没有 ARM 设备，尚未实机运行）。
- **两种架构都有 AppImage**：`HeroesIV-linux-x86_64.AppImage`、`HeroesIV-linux-arm64.AppImage`（单文件，`platforms/linux/package.sh` 之后由 `platforms/linux/appimage.sh` 生成；运行需 FUSE，无 FUSE 时用 `--appimage-extract-and-run`）。
- Android APK 与 Linux 包由同一提交（0.7.1）重建。

**Changes / 改动**

- **安装器移除了 GOG 支持**（登录、下载、导入 GOG 离线安装包）：现在只支持 Mod 版（`h4mod.exe`）——首次运行的安装器只导入 Mod 数据包（`.zip`）或已就绪的 Mod 文件夹；`heroes4.exe` 不再被接受。`README` 的安装说明相应更新。
- h4：桌面版屏幕改用游戏自己的分辨率（800×600 / 1024×768 / 1280×1024，去掉 `wide` 拉伸）；`SwitchLayout` 同时改变屏幕并保存布局；游戏内「是否全屏」标志跟随宿主窗口；窗口模式切换分辨率/全屏后及时重画，`WM_SIZE` 时保持客户区大小；16 位 DIB 颜色掩码与 16/24/32 位之间的 `BitBlt` 转换；实现 `IDirectDrawClipper::GetClipList`（窗口版的画面经剪切器呈现）；`AdjustWindowRectEx` 移到运行时按真实窗口样式计算边框。
- x86recomp 运行时：改变窗口样式时调整 SDL 窗口并补发 `WM_SIZE`/`WM_PAINT`；窗口模式设置显示模式时先设置 SDL 的宽高比提示再改窗口大小；`InvalidateRect`/`WM_PAINT` 与全屏切换后的重画；桌面设置点击不再与 SDL 事件监视死锁（指针位置改为原子变量）。
- 鸿蒙（HarmonyOS）：加入编译期支持（`H4_OHOS_APP`：只接受 `h4mod.exe`、SDL pref 路径、仅软件渲染、信号报告、`platform_ohos.cpp` 等）；仍未发布鸿蒙包（无设备验证）。
- `VERSION` 0.7.0 → 0.7.1；`README.md` / `README.en.md` 更新 Linux 桌面版（arm64、AppImage、窗口模式/全屏/分辨率）与 GOG 移除说明。

## 0.7.0

A **Linux x86-64 desktop build** joins the Android APK: the same code as 0.6.17 (the title screen's original parchment ribbon buttons with the new hand-drawn icons — 地图编辑器 + 设置 on Android, the 设置 ribbon with the wheel icon on Linux; the map editor stays Android-only; the Chinese interface, the five settings tabs, cheats and the rest), packaged as `HeroesIV-linux-x86_64.tar.gz` (the Steam Deck / desktop target upstream). It ran and was checked on WSLg (Debian 12 rootfs, 2560×1600 fullscreen, SDL software renderer). A **HarmonyOS** port is not included yet: the DevEco Studio 6 / API 26 SDK is on the build machine, but there is no HarmonyOS device attached, and the current SDL 3.4.20, dxvk-native and x86recomp have no OpenHarmony platform layers (see the README's HarmonyOS section).

**New / 新增**

- **Linux x86-64 桌面版**（`HeroesIV-linux-x86_64.tar.gz`，约 41 MB）：解压后 `./ReHoMM4` 即可；与手机版同一套代码（0.6.17 的全部改动：首页原版丝带按钮 + 新图标、中文界面、设置五页、金手指等）。需要 x86-64 Linux、glibc ≥ 2.36（Debian 12 / Ubuntu 23.10+ / SteamOS 3）、X11 或 XWayland 与 Vulkan；没有 Vulkan 时可用 `SDL_RENDER_DRIVER=software ./ReHoMM4` 走 SDL 软件渲染。标题画面左下角是「设置」原版丝带按钮（木轮图标）；地图编辑器是安卓 WebView 应用，桌面版暂无。
- 已在 **WSLg**（Windows 11 WSL2 + Debian 12 rootfs，2560×1600 全屏，`SDL_RENDER_DRIVER=software`）实跑：3DO 开场动画正常；跳过开场后进入标题画面，中文界面、左下角「设置」原版丝带按钮与木轮图标都正常显示。把现有游戏目录放到 `~/.local/share/ReHoMM4/game`（或首次运行时用内置安装器从 GOG 离线安装包安装）即可直接开玩。
- 鸿蒙（HarmonyOS）评估：本机装有 DevEco Studio 6 与 API 26 SDK（含 `openharmony/native` NDK），但 `hdc list targets` 为空（无真机/模拟器）；依赖里 SDL 3.4.20 没有 OpenHarmony 视频/音频后端，dxvk-native 与 x86recomp 也没有 OpenHarmony 平台层，需要先补齐这三块（详见 README），本版未提供鸿蒙版。

**Changes / 改动**

- `README.md` / `README.en.md`：新增「Linux 桌面版」章节与鸿蒙版进展说明，更新「已测试」与构建说明。
- 游戏代码与 0.6.17 相同，仅 `VERSION` 升到 0.7.0（Android APK 与 Linux 包由同一提交重建）。

## 0.6.17

The title screen's ribbon buttons now carry the new icons (the scroll and quill for the map editor, the carved wooden wheel for the settings); the ribbons are about 12% smaller and the labels one size smaller again.

**New / 新增**

- 标题画面左下角的两个丝带按钮换成新的手绘图标：**地图编辑器** = 羊皮纸卷轴 + 羽毛笔，**设置** = 雕花木轮。
- 丝带整体缩小约 12%（300 → 264 设计像素宽），文字再小一档（28 → 24 设计像素），与右边原版按钮的比例更协调。

**Changes / 改动**

- `editor/tools/make_menu_art.py`：图标来源换为新图（`.cache/menu_icons/map.png` 267×256、`wheel.png` 245×256），`h4/art/menu_art.h4ma` 重生成（296,438 B）；预览的丝带宽度/字号与 `ui.cpp` 同步（`BANNER_W`、`LABEL_PX`）。
- `h4/src/menu_button_drawn.cpp`：`MenuBanners(items, 264, 12, …)`；`h4/src/app_ui/ui.cpp`：标签字体 `UiPixels(24)`。

## 0.6.16

The title screen's lower left corner now holds the map editor and the settings as the game's own menu buttons: the original title menu's parchment scroll ribbons, with the icons resting on their top edge (the scroll and quill for the map editor, the wheel for the settings). In the game (the frame's top right corner) only the settings remain.

**New / 新增**

- 游戏首页左下角新增两个原版风格的大按钮：**地图编辑器**（上）与**设置**（下）。卷轴丝带取自原版标题菜单（`layers.menu.main.1280.h4d` 的 `Options_Released`，去掉火盆后修补干净），丝带上沿上方立着两个新图标（卷轴羽毛笔地图 = 地图编辑器，木轮 = 设置）；文字写在羊皮纸上，字体与丝带的大小比例照原版右侧按钮。
- 按钮组贴在首页左下角；游戏进行中的顶栏不再有地图编辑器图标，只保留 ⚙ 设置（开启存档同步时另有 ☁）。

**Changes / 改动**

- `editor/tools/make_menu_art.py`（新）：从 `layers.menu.main.1280.h4d` 解出 `Options_Released`（298×171），逐列求卷轴上沿、清除火盆残影并对 x 96..146 的顶部辉光做插值修补，裁成 298×75 的干净丝带；两个图标裁掉透明边、缩到 256 高；一起打成 `h4/art/menu_art.h4ma`（`H4MA` + RGBA zlib，276,068 B），并生成预览 `.cache/menu_art/preview.jpg`。
- `h4/cmake/menu_art.cmake`（新）+ `h4/CMakeLists.txt`：`h4_menu_art(h4)` 把 `menu_art.h4ma` 生成为 `menu_art.inc`，编进 `src/app_ui/ui.cpp`。
- `h4/src/app_ui/ui.cpp`：`MenuBanners` 改为绘制内置的原版丝带与图标（`DrawArt`：预乘 alpha 的双线性采样，每像素 4 次子采样）；文字 `Writer(UiPixels(28), lang, true)`，图章高 84 设计像素，脚踩在丝带上沿上方一点。
- `h4/src/menu_button_drawn.cpp`、`h4/src/menu_button.h`、`h4/src/resolution.cpp`：`ShowLanguageButton` 新增 `OverlayMode::kMenu`（首页的丝带按钮，左下角：地图编辑器在上、设置在下）与 `kPlate`（游戏内顶栏的圆牌图标：只保留 ⚙ 设置，开启同步时另有 ☁）。

## 0.6.15

The settings are five tabs now, left to right: the basics, the saved games, the maps (map management: the map editor is its first page, with the random map generator and importing maps), the cheats (moved forward, just before the about) and the about, which now also holds the updates (What's new? and the update check, under the credits and the project's pages).

**New / 新增**

- 设置面板分为五个分页（从左到右）：**基础设置**、**存档管理**、**地图管理**、**金手指**、**关于**。
  - **地图管理**：第一个分页是「地图编辑器」，点「打开地图编辑器」直接进入本机的地图编辑器窗口；「生成器」与「导入地图」两个分页仍在。
  - **关于**：制作人员信息（ReHoMM4 移植、中文本地化与数据包、原版游戏版权）与 Ko-fi / 上游项目 / 作者 GitHub 三个链接；**更新**并入本页——「更新内容？」与「检查更新 / 有新版可用」在链接下方，最下面是当前版本；操作完回到关于页。
  - **金手指**（nwc 秘籍一键输入）前移到「关于」前面。
  - **基础设置**只保留语言、显示、控制；存档管理的「?」帮助与同步面板返回时回到「存档管理」。
- 分页按钮的间距收紧，五个分页在中文、英文下都排成一行（更长的语言自动换行）。
- `h4/ui_text/`：八个语言包补充了 About / Map editor / Open the map editor 等词条，中文包补充了新的说明文字。

**Changes / 变更**

- `h4/src/menu_button_drawn.cpp`：分页枚举（基础 / 存档 / 地图 / 金手指 / 关于）；新增 `BuildEditorPage`，`BuildUpdates` 并入 `BuildAbout`；`ShowTabs`、`BuildSettingsPanel`、`SettingsHeight`、`ShowCheats` 及各面板的返回路径（更新内容、更新检查 → 关于）随之更新；地图分页默认打开「地图编辑器」。
- `h4/src/app_ui/ui.cpp`：`Ui::Tabs` 的内边距与最小宽度收紧以容纳分页。

## 0.6.14

The editor's top bar is now the original Windows editor's menu bar — 文件 / 编辑 / 查看 / 工具 / 帮助 — with drop-down menus and check marks, replacing the flat row of buttons. The painting tools added in 0.6.13 are grouped in the original toolbox order, and two help pages document every tool.

**New / 新增**

- 顶部菜单栏按原版编辑器分类：**文件**（新建地图…、打开地图…、保存、另存为…、▶ 测试地图、返回游戏）、**编辑**（撤销、重做、删除选中对象、地图属性…）、**查看**（网格线、通行测试、高度图、切换到地下层 / 地面层、缩放：回到 100%）、**工具**（选择工具、地形工具、道路工具、岩石工具、森林 / 山脉工具、高地工具；对象工具、擦除工具）、**帮助**（工具与操作说明、关于地图编辑器）。
  - 「工具」菜单里的顺序与原版工具箱一致：选择 → 地形 → 道路 → 岩石 → 森林 / 山脉 → 高地，后面是对象工具与擦除工具；当前工具带 ✓。
  - 「查看」菜单按当前状态给 网格线 / 通行测试 / 高度图 打 ✓，可在 地面 / 地下 层之间切换（两层以上的地图），并可一键回到 100% 缩放。
  - 「编辑」菜单的 撤销 / 重做 / 删除选中对象 会按当前状态启用或变灰。
  - 新增「工具与操作说明」与「关于地图编辑器」两个帮助页。
  - 左侧工具栏与底部缩放条保留；原来的按钮都还在（同名 id），快捷键与自动化测试不受影响。
- 本版包含 0.6.13 的全部改动（原版 `.aop` 调色板分类树、313 位原版英雄与头像、74 种怪物、通行测试、新建地图，以及地形 / 道路 / 岩石 / 障碍 / 高地绘制工具），完整列表见下一节。

## 0.6.13

The editor now works like the original Windows editor: its object palette is the original palette
tree (the `.aop` files), heroes are placed from the game's own hero list with their original
portraits and adventure-map sprites, creature armies can be placed and edited, and a passability
check shows which cells a hero on foot cannot enter.

**New / 新增**

- 对象面板按原版编辑器的分类树重做（数据来自原版 `Data/current.aop`，由
  `editor/tools/mine_palette.py` 解析生成 `editor/data/palette.js`）：上面是调色板
  「剧本 / 阴云密布 / 战风」，接着是大类「冒险物体 / 宝物 / 角色 / 装饰物」，再是原版的
  小类（城镇、矿场、招募地、能力强化、行动辅助、魔法神祠、财宝、任务、水面物体、杂项；
  宝物；英雄、怪物；岩石、建筑、植被、花卉和蘑菇、农场、动物和骨骸……），最后是该类
  的物体，每项都带原版冒险地图精灵；6 个调色板、33 个小类、2200 多个条目。找不到原版
  模型的条目（地图物件、事件等）不在分类里显示，仍可按名字搜索到。
- 英雄（角色 → 英雄）：列出原版英雄表里的 313 位英雄——游戏 `text.h4r` 的中文名、
  职业（骑士、牧师、领主、法师、死亡骑士、亡灵巫师、盗贼、术士、射手、德鲁伊、野蛮人、
  战斗法师）与性别，头像取自原版 `.h4r` 的 HeroPortraits 图集（`editor/tools/extract_actors.py`
  → `editor/art/heroes/`），地图上则用英雄的冒险地图动画（`adv_actor.hero.*`）；特殊英雄
  另列（大法师、吟游诗人、冯塔金男爵、Dark_priest、Dogwoggle_fighter、伊鲁坦·理渥、
  Graveyard、蒙哥、Mysterio_the_magnificent、Spazz_sword、Wizard、Random Hero 等）。
  放置后选中该部队，可在属性面板里换「原版英雄」（职业、性别、头像一起换）、单独调
  职业/性别/头像编号/所属玩家。
- 怪物（角色 → 怪物）：74 种生物（中文名来自 `text.h4r`，图标取自原版 52×52 生物图标
  `layers.icons.creatures`），以部队的形式放到地图上；地图上显示该生物的冒险地图动画
  （`adv_actor.<生物>`，没有地图动画的用原版战斗精灵代替），选中后可改生物种类、数量、
  所属玩家。
- 「通行测试」按钮：工具栏一键开关，在选中地图层上用红色标出英雄步行无法通过的格子——
  地形（水、熔岩等）加上所有物体按原版占位与不可通行属性计算出的阻挡（`editor/tools/mine_pass.py`
  从 `adv_object.*.h4d` 的模型与占位提取，生成 `editor/data/pass.js`；建筑、树木、山石、
  矿藏、部队等会挡路，桥会让它自己的格子重新可通行）。
- 新建地图同样可以使用原版分类树、英雄与怪物、通行测试。

**Changes / 变更**

- `editor/tools/`：新增 `extract_actors.py`（原版英雄头像、英雄与生物的冒险地图动画、生物
  图标）、`mine_palette.py`（`.aop` → 分类树）、`mine_pass.py`（物体占位 → 通行位图）。
  生成物 `editor/art/actors.js`、`editor/art/heroes/`、`editor/art/creature_icons/`、
  `editor/data/palette.js`、`editor/data/pass.js` 随 APK 一起打包（仍不入库，按
  `editor/README.md` 重新生成）。
- 重新构建并更新 `editor/tools/ui_test.mjs`：覆盖原版分类树切换、放置英雄/怪物、
  改英雄头像与职业、改怪物种类与数量、通行测试开关、新地图、未匹配条目的回退。

## 0.6.12

The first-run import page gets the bestiary backdrop and larger buttons and text for phones; the
editor's icon is a map now, its bottom carries a zoom bar, and a scenario can be tested by the
game itself: 测试 saves the map to My Maps and restarts the app into New Game > Scenario, which
loads and plays the map with the real game code.

**New / 新增**

- 导入游戏页面（首次启动的安装器）重新排版：背景是 72 个生物的图鉴拼图（从游戏 `.h4r` 的战斗
  精灵切出：`editor/tools/extract_bestiary.py` → `editor/art/bestiary.webp`，再由
  `editor/tools/make_install_bg.py` 生成内嵌的 `h4/art/install_bg.h4bg`），标题、说明和
  四个按钮放大并加上阴影，手机屏幕上也看得清、按得准；语言选择和原来的功能不变。
- 主菜单图标行的编辑器图标换成 🗺（`NotoSansSymbols2-Subset.ttf` 加入 U+1F5FA）。
- 编辑器底部缩放条：50%–400%，每 25% 一个刻度（100/200/300/400 长刻度），手指拖动连续
  缩放并显示当前百分比，「100%」按钮回到适应屏幕大小。
- 「▶ 测试」按钮：把当前地图保存到 My Maps 后重启应用（`--test-map=<文件名>`），游戏按自己的
  「新游戏 → 剧本 → My Maps → 该地图 → 下一个 → 开始」流程载入并开始这张图，直接实机试玩；
  日志有 `h4: test map:` 行。

**Changes / 变更**

- 编辑器工具栏顺序：打开、新建、属性、保存、另存为、撤销、重做、▶ 测试。
- `editor/tools/`：新增 `extract_bestiary.py`（战斗精灵与图鉴背景）和 `make_install_bg.py`
  （图鉴 → 内嵌背景，调色板 + zlib）；`.h4r` 素材仍然不入库，构建前按 `editor/README.md`
  重新生成。

## 0.6.11

The map editor now draws the map with the original game's artwork instead of coloured diamonds
and emoji markers: the terrain tiles (every terrain, rivers and roads, on both levels) and the
adventure-map sprites of 2358 objects (towns, mines, dwellings, treasures, monsters, trees,
mountains, ...) are cut from the game's own .h4r archives and built into the app, drawn in the
game's 2:1 isometric projection at its pixel scale. The object list and the picked-object box
show the same sprites. Heroes/armies without an adventure sprite keep their emoji marker, and
the transition masks stored in official maps stay data-only for now.

**New / 新增**

- 编辑器地图画面换成原版素材：地形用游戏自带的地形元图块铺画（水、草、沙、雪、岩浆、地下、
  魔法地形、河流、道路，两层都有），对象换成 2358 个模型的冒险地图原版精灵（城镇、矿、
  生物巢穴、宝物、怪物、树、山……），按游戏自己的 2:1 等距视角和像素比例绘制；对象列表和
  “已选对象”框也显示精灵缩略图。
- 对象面板分页：每页 40 项，底部固定一条分页栏（共 N 项 · 第 x / y 页 + 首页 / 上一页 /
  下一页 / 末页），不再只给前 80 项然后提示“请用搜索缩小范围”；搜索和切分类后回到第 1 页，
  换页自动把新一页的第一项滚到可视区顶部，只有一页时只显示“共 N 项”。
- 素材由 `editor/tools/extract_art.py` 从游戏的 `.h4r` 资源包切出（约 10 MB，打在 APK 的
  `assets/editor/art/` 里）；素材缺失时会退回以前的色块 + 表情图标。
- 仍显示为小图标的：英雄、守军等军队对象（没有对应的冒险地图精灵）。官方地图里存的过渡
  掩码（地形交界）不参与编辑器画面，所以有过渡数据的官方地图在编辑器里交界处会比游戏里
  生硬；编辑器里新画的地图（无过渡数据）在编辑器和游戏里看到的地面一致。

## 0.6.10

The map editor's own scenarios now go into one fixed folder, `My Maps`, which the game's
New game > Scenario list shows as a `[My Maps]` folder near the top (the game sorts its
lettered folder names before its Chinese ones), instead of the maps' folder itself where they
were hard to find among the game's maps. The game reads the maps' folder each time the
Scenario list is opened, so a map saved in the editor is in `[My Maps]` when you go back to
the game. Scenarios saved by 0.6.9 (in the maps' folder itself or in the earlier folder) are
moved into `My Maps` automatically when the editor opens.

**Fixed / 修复**

- 编辑器保存的自创剧本改放到固定文件夹 `My Maps`。游戏的“新游戏 → 剧本”列表把每个子文件夹
  列成一行（字母开头的排在自带的中文文件夹前面），所以回到游戏打开“新游戏 → 剧本”就能看到
  `[My Maps]`，点进去就是自己做的剧本；以前存在地图根目录或旧文件夹里的剧本会在地图列表读取
  （打开编辑器）时自动移进 `My Maps`，不会丢。
- 文件夹用英文名 `My Maps`：游戏按 GBK 显示名字，编辑器（Java 层）只能写 UTF-8，中文文件夹名
  在游戏列表里会变成乱码，所以取了一个字母开头、排在前面的固定名字。
- 游戏每次打开“新游戏 → 剧本”都会重新读地图目录，编辑器里保存完回到游戏即可直接看到并开局，
  不用重启；编辑器里的保存提示同步改成了 `My Maps`。

## 0.6.9

A map editor in the app: ✎ on the main menu opens it (editor/ in the app's assets: an HTML page
drawing the map and its objects on a Canvas in a WebView, over the game). It edits scenarios -
single maps, not campaigns: open any of the game's own scenarios or the ones you saved, paint the
terrain (all terrains and roads, both levels), place, move, change and erase objects (towns,
mines, armies, heroes, treasures, monsters, ... and the rest of the catalog, with owners), edit
the scenario's rules (title, description, players and their colours, teams, victory and loss
conditions), and save the map into the player's maps' folder - New game > Scenario lists it, and
the game plays it. The editor's page is plain HTML and Canvas 2D; on the desktop the same files
open in a browser (file pickers instead of the in-app bridge) to edit .h4c files there.

**New / 新增**

- 应用内地图编辑器：主菜单多了一个 ✎ 按钮，点开进入编辑器。它用网页（HTML Canvas）画地图，
  通过 WebView 嵌在应用里，和游戏共用同一份地图文件夹：
  - 打开：游戏自带的全部剧本地图（655 张），以及自己保存的地图；只能编辑单张剧本，战役文件会提示不支持。
  - 编辑：刷地形与道路（含地下层）、放对象（从约 2360 个模型对象里按类别/搜索挑选：城镇、矿、
    军队、英雄、宝物、怪物、事件点……）、移动/删除对象、改归属和属性、改剧本规则（标题、说明、
    玩家/颜色、队伍、胜负条件）。支持撤销/重做、双指缩放平移、适应屏幕。
  - 保存：写入「我的地图」，回到游戏在「新游戏 → 剧本」里直接开局。未保存退出会询问。
- 图标字体加入 ✎（Noto Sans Symbols 2 子集）。

## 0.6.8

The Android app now lays its screens out for 1280x1024, the size the mod's battle fields are laid
out for: the battlefield is complete at the top and the bottom again. On phones the game starts
on 1280x1024 and the Options screen's smaller resolutions are disabled there. The side panels
the app carries (the wing pictures beside the centred screens) are built into the APK, so wide
screens show the wings instead of black sides.

**Fixed / 修复**

- 安卓默认按 1280x1024 布局。EQmod 的战斗布阵是按 1280x1024 排的，1024x768 下战场顶部和底部会被切掉
  （敌方英雄的旗子、最后一队兵看不全）。这版安卓端默认就是 1280x1024（两侧由翅膀图填满）；选项里
  800x600、1024x768 两个按钮在安卓上不可选，其他平台不受影响。
- APK 里带上了两侧的翅膀图（`assets/wings`），宽屏两侧不再是一片黑。

## 0.6.7

Retreat after a battle no longer freezes the game. The freeze was EQmod's hook on the battle-over
routine: it jumps into a code cave and comes back with a plain `ret` to the middle of the routine
(0x57321A), which the lifted code took as a return to the caller - the caller then walked the combat
window's listener list through a wrong pointer. `h4/src/battle_over.cpp` now wraps the routine and
carries on at that continuation. The port's own log under Android is readable from adb too.

**Fixed / 修复**

- 战斗后点「逃跑」不再卡住。真正的原因：EQmod 在「战斗结束」流程（`f_00572F90`）里用代码洞（code
  cave）跳出去，再用 `ret` 回到原函数的中间（`0x57321A`）；lift 出来的代码把这个 `ret` 当成返回调用者，
  于是调用方（`f_00633390`）拿到错误的窗口指针，遍历监听者链表时读到 `0xA0F0A0F0`，消息被丢弃、画面卡死。
  现在由 `h4/src/battle_over.cpp` 包住该函数：它从代码洞提前回来时（栈帧还在）就在 `0x57321A`（`f_0057321A`）
  接着跑完，直到正常尾声返回。
- 手机上的移植日志 `game/h4-port.log` 与看门狗转储在打开后设为 0644：系统按 umask 给应用文件 0640，
  之前卡住时 adb 读不到日志。

## 0.6.6

The settings are four tabs now, each with its categories down the left and the page on the right:
the basics, the saved games, the cheats and the random map. The saved games go into the phone's
Downloads and back, the random map generator is the game's own, and the Chinese folder names in the
scenario list read as Chinese. On phones the settings panel no longer closes by itself the moment
it opens, the panels are scaled to the screen and scroll, the launcher icon is the new square one,
and the game no longer freezes when a battle is left with Retreat (it kept a hidden combat window
that took the next click).

**Added / 新增**

- 设置面板分为四个分页：基础设置、存档管理、金手指、随机地图。四个分页高度一致；分页内左侧是分类
  （默认选中第一项），右侧是分类的内容。
- 基础设置分五类：更新与关于、语言、画面、操作、存档同步。
- 存档管理（Android）：把存档导出到手机的 `Download/ReHOMM4`（一个 `.zip`，或按文件放到以时间
  命名的文件夹），也可以从系统的文件选择器导入 `.zip` 或 `.h4s`，覆盖写回游戏的存档文件夹。
- 随机地图：设置里的分页改为打开游戏自带的生成器（与「新游戏 > 剧本」的「随机地图」按钮同一套），
  生成的地图放进 `maps/RandomMaps`。
- 金手指页为左右结构：左侧「英雄与地图 / 生物 / 物品」，右侧是该分类的指令。
- 地图编辑器（数据包里的 `c_e_mod.exe`）的可行性与分阶段计划：`docs/map-editor-plan-zh.md`。

**Changed / 变更**

- 游玩时设置齿轮移出地图中央：宽屏放到屏幕左下角，4:3 屏也放在左下角（右上角是游戏自己的按钮）。
- 菜单右上角只留一个设置图标（金手指并进设置的「金手指」分页，不再单独放星标）。
- 设置面板打开时独占触摸：点到面板上不会再点到底下的地图（之前会同时响应）。
- 手机启动图标换成新的方形图标（之前是自适应图标，被桌面的圆形遮罩裁成圆形）。
- `SaveSync` 的文件夹选择请求码与安装器的目录选择码原来同值，现分开。

**Fixed / 修复**

- 剧本列表里的中文文件夹名不再乱码：导入数据包时把压缩包里的 UTF-8 名字写成 GBK（游戏按 GBK 读
  名字、按同样的字节打开文件），中文目录现在显示为中文，点进去也不再崩。
- ANSI 代码页转换里 ASCII 字符被错写成 `?`（整条路径变成问号，文件找不到），已修。
- EQmod 数据包的 `heroes4.exe` 有分支跳到 `.text` 之后、按声明大小没被 lift 的代码（`0x96FF00`），
  以前进游戏后闪退；已把该地址加进 `h4/lifter.manifest`，运行时也按实际数据映射 `.text`。
- 设置面板不再刚打开就被自己的第二次松开关掉（手指/笔的一下点击送出两对按下松开时，现在一次点击要
  有它自己的按下才算数）。
- 手机上的日志改为行缓冲并设成 adb 可读（0644），卡住或崩溃时不会丢掉后面的行。

## 0.6.5

The installer survives what phones actually hand it, the phone's panels are readable, and the
mod's trainer is in the app: its cheat codes are a panel in the settings (and the ⚙ row), typed
into the game's chat for you.

**Added / 新增**

- 金手指面板：设置里新增「金手指」一栏，列出了 Mod 修改器的项目（免费材料、提升等级、获得技能、
  学习魔法、最大士气、建造所有建筑、自动游戏、赢得战斗、战斗失败、金手指菜单，以及各兵种和物品），
  点一下就把对应的指令输入游戏（TAB、指令、回车）。在对局地图上生效，游戏会把使用金手指计入最终评分。
- 手机上的面板按屏幕大小放大（以毫米计与平板上的字一样高），设置、金手指、更新说明等面板在小屏手机上
  不再小到看不清。

**Changed / 变更**

- 主菜单右上角去掉 ☕ 图标，Ko-fi 链接仍在设置里。

**Fixed / 修复**

- 导入中途失败（空间不足、压缩包损坏、选错文件）不再留下半个 `game` 目录：失败的导入会清掉
  已经解出的内容，下次启动重新给出安装界面，而不是拿一个不完整的游戏去启动。
- 从云盘（百度网盘等）直接选择压缩包时，系统给出的是流而不是文件，读取失败并报「压缩包无法读取」；
  现在先把流复制成临时文件再解包，读完即删。
- 安装界面里常见的提示句（不是压缩包、压缩包无法读取、选错文件夹、空间不足等）随界面语言显示中文。
- 启动时只把含有 `h4mod.exe`/`heroes4.exe` 的目录当作游戏：半截的 `game` 目录会被识别并提示重新
  安装（日志写明「is there but holds no game」）。

## 0.6.4

The 0.6.3 APK was built with a stale version string, so it kept offering 0.6.3 as an update to
itself. This release is that build with the version it says it is.

**Fixed / 修复**

- 0.6.3 的安装包编译进的是旧版本号（0.6.2），装好 0.6.3 后「检查更新」仍提示有新版本；现在安装包
  报告的版本与发布版本一致，更新检查不再自指。
- 构建系统在 `VERSION` 变化时会重新 configure，以后的版本号不会再滞后于实际构建。

## 0.6.3

The settings button no longer disappears behind the random-map button, the random-map panel speaks
Chinese, and a data archive whose folder names are GBK (not UTF-8) imports without mojibake.

**Fixed / 修复**

- 「设置」入口在剧情列表里不再被「随机地图」按钮顶掉：两者原来画在同一条 overlay 上，现在随机地图占
  徽标槽、设置行改画通知槽，切换时互相让位，不会再残留上一个按钮的图像。
- 导入数据包时，压缩包里用 GBK 编码的中文文件夹名（Windows 压出来的包没有 UTF-8 标志位）会转换成
  UTF-8 再建文件，不再出现 `EQMod ╡╪═╝` 这类乱码目录。
- 随机地图面板里的中文不再显示成 `?`：数据包的 `8bpp16.fon` 按 GB2312 区位取出 8178 个 16x16 字形，
  面板用这套字形画中文；真正无法画中文的环境（如 Windows 版没有转换表时）自动退回英文。

**Changed / 变更**

- 随机地图面板新增中文词条（zh 界面语言下生效），地图、战役、剧本的中文名直接按包里的字节显示。

## 0.6.2

The update panel in the settings now describes this project's releases, not the upstream port's,
and the freeze it used to cause is gone.

**Fixed / 修复**

- 打开设置里的「更新内容」不再卡住：版本说明改成按词换行并缓存，每次只取 5 条发布（此前取 30
  条、每行反复重新测量，主线程会停几十秒，最后被看门狗判定卡死）。

**Changed / 变更**

- 「更新内容」和「检查更新」都改为本项目的发布（`ababyq/ReHoMM4`）：只显示本项目的更新说明，
  下载的是本项目的 APK。上游的更新说明不再显示。
- 设置里新增：请作者喝杯咖啡（Ko-fi）、上游项目（evilHazzarD/ReHoMM4，感谢上游作者）、作者
  GitHub（`ababyq`）。
- 「更新内容」底部保留「上游发布页」按钮，需要看上游更新时点它。

## 0.6.1

A Chinese-interface release: the settings panel and the first-start installer are fully
localized, and the installer no longer crashes when the data has not been installed yet.

**New**

- **Chinese interface language**: a `zh` word list (316 strings) ships with the app, the default
  interface language on this fork, selectable in the settings' interface-language list. A Noto
  Sans SC subset font is embedded, so the app's own text draws as Chinese.
- **Chinese first-start installer**: every title, button, hint and progress line is translated,
  drawn with the same CJK font.
- The installer's data-need line now shows the size once (e.g. `(1014 MB)`).
- The READMEs (Chinese / English) gained screenshots, a section thanking the
  mod's authors (东方卷轴 by DarkRain, Equilibris / EQmod 3.5 by Delai and the EQ team) and a
  description of the data archive.

**Fixed**

- The installer crashed in `random_map::Resources::Open` → `recomp::HostPath` when the game had
  not been started yet (`g_proc` null): the app's own font renderer asked the game's font loader
  for a font before the game existed. `HostPathsReady()` now guards that, and the app falls back
  to its bundled fonts.

## 0.6.0

The first release of this mobile fork, built on upstream 0.5.5.

**New**

- **Import a data archive (.zip)** in the first-start installer, beside the GOG download, the GOG
  installer files and an installed game's folder. One wrapping folder in the archive is hoisted.
- **Mod support**: EQmod / Equilibris 3.5 (and the mods built on them) start — the `8bpp16.fon`
  glyph table and the fixed-address arena the mod's injected code uses are prepared before the
  game, and the 60 hook targets in the modded executable lift and run.
- **Chinese**: the menus, panels and mod text show in Chinese (GBK tables).
- **Settings gear** at the top right of the title menu on phones, with a **trackpad mode** (a finger
  moves the pointer; a tap clicks where it is) beside the direct touch mode, saved between runs.
- A new launcher icon and the Chinese app name.

**Fixed**

- The installer's buttons and the picker's result on touch screens; both finger and mouse presses
  arrive for one tap and now press once.
- The settings panel and its badge were not redrawn (or shown in the old place) while the title
  menu idled and drew no frame.
- Wide-screen layouts: window tree and side-panel placement.
- On Android the default umask made the log unreadable with `adb`; the log and saves now are.
- Android static build (`-DRECOMP_STATIC_APP=ON`): the runtime and HLE modules are linked in, which
  fixes the start-up crash on an unimplemented `DirectDrawCreateEx` import.

**Docs**

- `docs/map-editor.md`: what porting the map editor (`c_e_mod.exe`) takes.


## 0.5.6

Fixes for the Switch and Switch 2 apps.

- **Switch 2: startup abort.** The game stopped at the start with "FPCR is not the default". The check read the floating-point flags together with the control register, so a normal console failed it. It now reads the control register itself, and a real mismatch prints its value. Not yet confirmed on a Switch 2.
- **Switch: settings.** Opening the settings panel took the Astris emulator down: the check for a new version used the network. The Switch app no longer makes that request, and its settings have no "What's new?" or update button.
- **Switch: black screen at the start.** The new settings button no longer starts its background reading before the first main menu, and the Random map list reads its data without a thread. Both made the Astris emulator hang or abort.
- **Switch: docked and handheld.** Taking the console out of the dock or putting it back now lays the open main menu out again for the new layout. It used to stay at the old size, cut off or small on black.
- **Russian.** The README lists the Russian translation (translations 0.3.0), and the translations repository has instructions for translating with an AI agent.

## 0.5.5

- **Local multiplayer in the native apps.** Host a game over TCP/IP and join from another ReHoMM4 build on the same network using **Multiplayer → Join Game → TCP/IP Direct** and the host's IP address. Starting a match and passing the first turn were tested between Android and an Apple Silicon Mac.
- **Browser multiplayer.** Browser players can host and join games through a [self-hosted WebSocket relay](https://github.com/evilHazzarD/ReHoMM4/blob/v0.5.5/web/README.md#browser-multiplayer).
- **Random maps.** The generator responds to the first tap on touch screens. New maps start with random size, player count, underground, water and monsters. The treasure count begins at 0. The Random map button stays with the scenario list, and Settings and Ko-fi return when you close it.
- **Army slots on touch screens.** Tap a creature, then an empty slot, to move the stack.
- **4:3 displays.** The resolution choices in Options are available on 4:3 screens.
- **Installer.** The layout fits landscape phones more comfortably.

## 0.5.3

The browser version on iPhone and iPad, easier right clicks on touch screens, and fixes for Switch 2 and Android.

**New**

- **iPhone and iPad without sideloading:** the browser version can be added to the Home Screen and played as an app (the README says how).
- **Right click on touch screens:** a two-finger tap is a right click (its pop-up stays until the next touch), and a long press takes 0.3 s, not 0.45.
- Phones and tablets start in the **1024x768** layout, in their browsers too.
- **Browser:** a log under the page, opened with any problem, with a **Copy the log** button; it is kept over the page's reload and after a tab the browser closed.

**Fixed**

- **Switch 2: "cannot reserve the guest arena"** at the start (the game's memory was asked of the wrong allocator).
- **Android:** the game was sometimes drawn in a thin band, for an upright screen (issue #10).
- **Main menu:** after a change of resolution in Options its buttons lit up but could not be pressed.
- **Town:** dragging an army is smooth (a step took 40-45 ms, now under 10).
- **Browser on iPad:** out of memory before the game started, or while its code was prepared; the preparation stopped at 43%; "this browser has no WebAssembly tail calls" on older Safari; the file picker did nothing, or the picked files could not be read; the installer unpacked slowly (342 s, now 15 s).
- **Browser:** a small window after the installer; a black screen with the iPad held upright; the picture not resized after leaving full screen; the page no longer goes full screen by itself (the game's Options or Alt+Enter); the side panels' pictures by default.
- **Browser:** the game's code is prepared about four times faster, with a progress bar that moves all the way.

## 0.5.2

Fixes for the browser, phones and settings; the apps are called ReHoMM4 everywhere.

**New**

- **Side panels** are a list in the settings (Pictures or Black), right after Scaling, and change at once, without a restart.
- **What's new** shows the last 5 releases with their dates; yours is marked.
- The setting is named **ReHoMM4 interface language** (the game's own language is the other list).
- The apps are named **ReHoMM4** on every device (home screen, Dock, launcher, Switch menu).

**Fixed**

- **Browser: a black screen after the installer unpacked the game.** The game's code is now prepared right after it, then Play.
- **Browser:** the start page shows one step at a time (Install the game, Prepare the game, Play), and lists the supported languages and the other builds.
- **Browser:** the game's language is chosen in the game's settings, as in the apps (the page offered English only); after a change one click goes back to full screen.
- **Browser:** the random map's buttons were drawn too big on high-resolution screens.
- **Android:** the ☁ ☕ ⚙ buttons in the main menu did not react to taps; the pointer jumped to the corner while the settings were open; What's new could not reach GitHub.
- **Android:** the "?" of the saved games sync is after its checkbox.
- **Switch 2:** more lines in the log, to find why some consoles do not reach the main menu.

## 0.5.1

A fix for GOG's German edition.

**Fixed**

- **GOG's German edition installs.** Its installer names the game `Heroes4.exe`, and the app refused it ("is not one the app is made for"). Any capitalisation of the name is accepted now.
- The installer screen names the editions that install directly: English, German, French, Italian and Spanish.

## 0.5

Settings drawn in the game's style on every device, "What's new" and update checks, more readable layouts on small screens, and more GOG editions.

**New**

- **Settings in the game's style everywhere.** Mac, iPhone, iPad and Android now use the same ⚙ panel as Linux, Windows and the web, drawn with the game's frame and parchment. Above the main menu: ☁ (save sync, when on), ☕ and ⚙, each with a tooltip.
- **What's new.** ⚙ → **What's new?** shows the notes of the releases newer than yours (or this one's), page by page, with a link to the releases.
- **Update check.** ⚙ → **Check for updates** on Mac, Android, Linux and Windows (iPhone and iPad: the release page). The Mac app opens the downloaded .dmg; Android installs the APK.
- **Folders.** On Mac, iPhone, iPad and Android, ⚙ → **Folders** shows where the saves and the game are (Mac and Android: **Open**).
- **Screen layouts.** Choose 800×600, 1024×768 or 1280×1024 in the game's Options. Smaller layouts make text and controls larger, and the adventure map widens to fit the screen. Switch keeps separate handheld and docked choices.
- **Interface language.** The app's settings can follow the game's language or use a separate language. App text is available in English, Ukrainian, German, French, Italian, Spanish, Polish and Russian.
- **More GOG editions.** Supported English, German, French, Italian and Spanish editions install directly. The Polish edition requires the executable from the supported English edition. See the README for the supported GOG build.
- **Renderer setting** (Mac, iPhone, iPad, Android). Choose Auto, GPU or CPU. On Android, Auto can fall back to CPU rendering on the next launch when it detects a slow GPU.

**Changed**

- Web: the start page keeps only the language; **Skip the intro movies** and **Black side panels** are in ⚙ (your earlier choice is kept), and **Start** always opens full screen. The ☕ button opens Ko-fi in a new tab.
- Changing the game's language restarts the app on Linux, Mac and Android.

**Fixed**

- Web: copying the game into the browser's storage failed in Safari ("An operation that depends on state cached in an interface object…").
- The game's fullscreen option now controls the app window or the browser's fullscreen mode where available.
- Android keeps the game clear of display cutouts and rounded corners.
- The Windows launcher starts the game from its game directory.
- Switch 2 uses SDL's OpenGL ES renderer.

## 0.4.1

Windows, the scaling filter's name on screen, better random maps, and fixes.

**New**
- **Windows**: a portable app for 64-bit Windows 10 and 11 (Vulkan drivers), with the side panels, ⚙ settings, save sync and fullscreen. It is not signed: if Windows says "Windows protected your PC", **More info** → **Run anyway** (README: Windows).
- **The picture scaling on screen**: F10 (or **⚙ → Scaling** on iPhone, iPad and Android) shows the filter chosen and its number for two seconds, "Scaling 7/7: FSR". The choice is remembered for the next start. README: Picture scaling, with the seven filters.
- **Random maps**:
  - the panel in the game's style: its dialog frame, parchment and big buttons, a bigger title, sharp button text;
  - the hero's card: the name, faction and class under the portrait, the skills beside it, the army the game really gives, the biography larger and scrolling;
  - a template made for some number of players sets it (Three on three: 6), and its teams (Allies, Three on three);
  - the random map button also in the New Scenario dialog opened from the adventure map;
  - the failures' reasons in Ukrainian, in red.

**Changed**
- Random maps (generator 3: a seed now makes another map than in 0.4):
  - paths are no longer covered by trees, and there are fewer walls of forest;
  - on large and extra large island maps the sea between the islands is wider, by the seed;
  - every player can be made human in the game's setup (computers were computer only);
  - no extra starting army on top of the game's own (a Life hero had 16 squires and 6 swordsmen more than the game gives).

**Fixed**
- Random maps: obelisks are on the map (they were written as another object and not shown).
- The adventure map's frame: the top right corner under the dragon on wide screens.
- Android: the gamepad settings (pointer and scroll speed, the buttons) were not applied.

**Known limits**
- The Mac and Windows apps are not signed: the first time, right-click the Mac app → **Open** → **Open**; on Windows see above.
- The Switch app has been tested only in the Astris emulator, not on a real console.
- The Switch 2 app has not been tested on a console.

## 0.4

Random maps, Switch 2, the game in a web browser, a new icon, and fixes.

**New**
- **Random maps**: New Game → Scenario → **Random map**. Choose the template, the map size, the number of players (each human or computer, with faction, team and starting hero), water, underground, monsters, obelisks, treasures and the seed; most can be **Random**. The hero's card shows the starting hero's skills, statistics, army and biography. A random map in the list can be edited and made again.
- **32 templates**: Classic and 31 more, our own layouts of the kinds popular in Heroes 3 (Ring, Spider, Mirror, Allies, Three on three, Labyrinth, Checkerboard, …). They are text files in `Maps/RandomMaps/Templates`: change them or add your own (`example.txt` explains the format).
- **In a web browser**: the game compiled to WebAssembly runs in a browser on a computer, phone or tablet. It installs from GOG's installer files or an installed game's folder into the browser's storage; no public site yet: `reHoMM4-v0.4-web.zip` is the site, to run on your computer or put on a server (README: In a browser). English only in it; a translation can be added (its README.txt).
- **A new icon** on every platform.
- **Switch 2**: its own build, `reHoMM4-v0.4-switch2.nro`, for kaiHEN's homebrew menu (README: Nintendo Switch 2).
- **Black side panels** can be chosen in the settings (from the next start).

**Changed**
- The Linux archives unpack into a `ReHoMM4` folder, and the Mac app is `ReHoMM4.app` (was `Heroes IV`). On the Mac, move the old **Heroes IV** from Applications to the Bin after installing; saves and settings are kept.
- The app's file is `ReHoMM4` everywhere: `ReHoMM4/ReHoMM4` on Linux and the Steam Deck (re-add it to Steam), `ReHoMM4.nro` on the Switch (in `switch/ReHoMM4/`), `ReHoMM4.app` on iPhone and iPad.
- The installer scrolls when it is taller than the screen (a phone on its side).

**Fixed**
- Android: a black screen after signing in to GOG (the download went on behind it).
- Android, iPhone, iPad: the random map buttons showed only after a touch.
- Android: the launcher's mask no longer cuts the icon's edge.

**Known limits**
- The Mac app is not signed: the first time, right-click it → **Open** → **Open**.
- The Switch app has been tested only in the Astris emulator, not on a real console.
- The Switch 2 app has not been tested on a console.

## 0.3

The Switch app runs, other-language GOG installers, smoother play on phones, and fixes.

**New**
- **GOG installers in any language**: put `heroes4.exe` from GOG's English version next to the installer files (or pick it with them), and the game plays in the installer's language. An installed game in another language works the same way, with the English `heroes4.exe` in its folder.
- **The game's language from GOG** shows in the settings when the game was installed in another language.
- **Switch**: the game is copied to the card as an installed folder (`switch/ReHoMM4/game`); the app no longer unpacks installers there, and says where to copy the game when it is missing.
- **60 frames a second at most** by default, on 120 Hz screens too: less battery and heat, the same motion.
- **Close button** (✕) in the installer on the Mac and Linux.
- **Linux on 64-bit ARM** (arm64): a build of its own, `reHoMM4-v0.3-linux-arm64.tar.gz`.
- The release is tagged `v0.3` and its files are named `reHoMM4-v0.3-…` (were `HeroesIV-0.2-…`); the update check in the apps finds both.

**Changed**
- The installer checks only `heroes4.exe`: other languages' installers have a different set of files.
- Gamepad support is always on: the settings no longer have a checkbox for it.
- The Mac settings show one saves folder: the synced one while sync is on, otherwise the saves' own.

**Fixed**
- The game could crash on its first start right after installing (Mac).
- Linux (X11): the game hung when fullscreen was turned off in the settings.
- Switch: crashes at the start and while installing, a black screen, and a picture too wide for the screen.
- Smoother frames on Android phones and on the Switch.

**Known limits**
- The Mac app is not signed: the first time, right-click it → **Open** → **Open**.
- The Switch app has been tested only in the Astris emulator, not on a real console. The Intel Mac app has been tested only under Rosetta. The Linux arm64 app has not been tested on an ARM machine yet.

How to install and run: [README](https://github.com/evilHazzarD/ReHoMM4#readme).

---

Програма для Switch запускається, інсталятори GOG іншими мовами, плавніша гра на телефонах і виправлення.

**Нове**
- **Інсталятори GOG будь-якою мовою**: покладіть `heroes4.exe` з англійської версії GOG поруч з файлами інсталятора (або оберіть його разом з ними) — і гра йде мовою інсталятора. Встановлена гра іншою мовою працює так само, з англійським `heroes4.exe` у її теці.
- **Мова гри з GOG** показується в налаштуваннях, коли гру встановлено іншою мовою.
- **Switch**: гра копіюється на картку встановленою текою (`switch/ReHoMM4/game`); інсталятори там більше не розпаковуються, а без гри програма пише, куди її скопіювати.
- **Не більше 60 кадрів на секунду** типово, і на екранах 120 Гц: менше витрат батареї й нагріву, рух той самий.
- **Кнопка закриття** (✕) в інсталяторі на Маці й Linux.
- **Linux на 64-бітному ARM** (arm64): окрема збірка, `reHoMM4-v0.3-linux-arm64.tar.gz`.
- Тег релізу — `v0.3`, файли звуться `reHoMM4-v0.3-…` (було `HeroesIV-0.2-…`); перевірка оновлень у програмах знаходить обидва формати.

**Змінено**
- Інсталятор перевіряє лише `heroes4.exe`: в інсталяторах іншими мовами інший набір файлів.
- Підтримка геймпада завжди увімкнена: прапорця для неї в налаштуваннях більше немає.
- Налаштування на Маці показують одну теку збережень: синхронізовану, коли синхронізація увімкнена, інакше — власну.

**Виправлено**
- Гра могла падати при першому запуску одразу після встановлення (Мак).
- Linux (X11): гра зависала, коли в налаштуваннях вимикали повноекранний режим.
- Switch: падіння на старті й під час встановлення, чорний екран і зображення, ширше за екран.
- Плавніші кадри на телефонах з Android і на Switch.

**Обмеження**
- Програма для Мака не підписана: першого разу — правою кнопкою → **«Відкрити»** → **«Відкрити»**.
- Програму для Switch перевірено лише в емуляторі Astris, на справжній консолі — ще ні. Програму для Мака з Intel перевірено лише через Rosetta. Програму для Linux arm64 ще не перевірено на ARM-комп'ютері.

Як встановити й запустити: [README](https://github.com/evilHazzarD/ReHoMM4#українською).

## 0.2

Settings on every device, gamepad controls you can change, and the Ukrainian translation's single scenarios.

**New**
- **Settings** (⚙ in the main menu): the version and the update check at the top, the game's language as a dropdown, fullscreen (Mac, Linux), skipping the intro movies, save sync, the gamepad.
- **A new language applies at once**: the game restarts with it (Android, Mac, Linux).
- **Gamepad**: turn it on or off, set the sticks' speeds and what each button does; presets named as on a PlayStation, Xbox or Nintendo pad (the Switch: always its own).
- **Folders** (Android, Mac): the saves' folder (the synced one while sync is on) and the game's folder, each with Open. On Android they also show in the Files app as "Heroes IV", so saves and game files can be copied in and out.
- **Save sync help**: a ? next to the sync setting (Android, Linux) tells how to set it up for that device: Syncthing, a cloud through FolderSync / Round Sync / rclone, Nextcloud.
- **Translations**: translated single scenarios (maps) are used in place of the English ones; the Ukrainian translation 0.2 has them all.
- The apps' files are named with their version (`HeroesIV-<version>-…`).

**Known limits**
- The Mac app is not signed: the first time, right-click it → **Open** → **Open**.
- The Switch app has not been tested (no Switch with custom firmware). The Intel Mac app has been tested only under Rosetta.

How to install and run: [README](https://github.com/evilHazzarD/ReHoMM4#readme).

---

Налаштування на всіх пристроях, керування геймпадом, яке можна змінити, і окремі сценарії в українському перекладі.

**Нове**
- **Налаштування** (⚙ у головному меню): версія й перевірка оновлень угорі, мова гри — випадний список, повноекранний режим (Мак, Linux), пропуск вступних відео, синхронізація збережень, геймпад.
- **Нова мова застосовується одразу**: гра перезапускається з нею (Android, Мак, Linux).
- **Геймпад**: увімкнути чи вимкнути, швидкість стіків і що робить кожна кнопка; пресети з назвами кнопок PlayStation, Xbox чи Nintendo (на Switch — завжди свої).
- **Теки** (Android, Мак): тека збережень (під час синхронізації — синхронізована) і тека гри, кожна з кнопкою «Відкрити». На Android вони є й у застосунку «Файли» як «Heroes IV»: збереження та файли гри можна копіювати туди й звідти.
- **Підказка про синхронізацію**: «?» біля синхронізації (Android, Linux) пояснює, як її налаштувати на цьому пристрої: Syncthing, хмара через FolderSync / Round Sync / rclone, Nextcloud.
- **Переклади**: перекладені окремі сценарії (карти) замінюють англійські; український переклад 0.2 має їх усі.
- Файли програм названо з номером версії (`HeroesIV-<версія>-…`).

**Обмеження**
- Програма для Мака не підписана: першого разу — правою кнопкою → **«Відкрити»** → **«Відкрити»**.
- Програму для Switch не перевірено (немає Switch з кастомною прошивкою). Програму для Мака з Intel перевірено лише через Rosetta.

Як встановити й запустити: [README](https://github.com/evilHazzarD/ReHoMM4#українською).

## 0.1

First release of ReHoMM4: Heroes of Might and Magic IV: Complete as a native app for the Mac, iPhone/iPad, Android, Linux/Steam Deck and the Switch.

The game itself is not included. The app installs it from your GOG account, or from the **English** GOG offline installer for Windows (both parts: the `.exe` and the `.bin`).

`HOMM4-extra-assets.zip` is only for building from source (the side panels; the apps already have them).

**What is in it**
- Wide screens: the interface centred, with side panels.
- Touch controls on phones and tablets.
- Language list (🌐 in the main menu). Ukrainian is available ([ReHoMM4-translations](https://github.com/evilHazzarD/ReHoMM4-translations)).
- Saves can follow you between devices (all but the Switch) through iCloud Drive, Syncthing, rclone or other folder sync.

**Known limits**
- The Mac app is not signed: the first time, right-click it → **Open** → **Open**.
- The Switch app has not been tested (no Switch with custom firmware). The Intel Mac app has been tested only under Rosetta.

How to install and run: [README](https://github.com/evilHazzarD/ReHoMM4#readme).

---

Перший реліз ReHoMM4: Heroes of Might and Magic IV: Complete як програма для Мака, iPhone/iPad, Android, Linux/Steam Deck і Switch.

Самої гри тут немає. Програма встановлює її з вашого облікового запису GOG або з **англійського** офлайн-інсталятора GOG для Windows (обидві частини: `.exe` і `.bin`).

**Що є**
- Широкі екрани: інтерфейс по центру, з бічними панелями.
- Сенсорне керування на телефонах і планшетах.
- Список мов (🌐 у головному меню). Є українська ([ReHoMM4-translations](https://github.com/evilHazzarD/ReHoMM4-translations)).
- Збереження можуть переходити між пристроями (крім Switch) через iCloud Drive, Syncthing, rclone чи іншу синхронізацію папок.

**Обмеження**
- Програма для Мака не підписана: першого разу — правою кнопкою → **«Відкрити»** → **«Відкрити»**.
- Програму для Switch не перевірено (немає Switch з кастомною прошивкою). Програму для Мака з Intel перевірено лише через Rosetta.

`HOMM4-extra-assets.zip` потрібен лише для збирання з коду (бічні панелі; у програмах вони вже є).

Як встановити й запустити: [README](https://github.com/evilHazzarD/ReHoMM4#українською).
