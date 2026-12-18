# ReHoMM4 手机版 · 英雄无敌 IV 安卓重编译移植

**简体中文** | [English](README.en.md)

![标题菜单](docs/screenshots/title-menu.jpg)

> 本项目是 [evilHazzarD/ReHoMM4](https://github.com/evilHazzarD/ReHoMM4) 的安卓手机衍生版本。
> 游戏引擎的 x86→C++ 重编译移植、多平台运行时都是上游项目与
> [x86recomp](https://github.com/JTM-rootstorm/x86recomp) 的成果，本仓库只做了
> **安卓移动端的适配、中文界面和游戏数据整合**，并首先感谢原作者和模组作者的付出。
> 《英雄无敌 IV》（Heroes of Might and Magic IV，2002）版权归 Ubisoft / 3DO / New World
> Computing 所有，本项目不附带任何游戏数据。

## 这是什么

把 2002 年的《英雄无敌 IV：完全版》连同中文模组 **东方卷轴（EQmod / Equilibris 3.5）**
一起放到 Android 手机上**原生运行**——游戏代码被重编译成 C++，由 SDL3 + D3D/DXVK 渲染，
**不是模拟器**，没有 JIT 和解释器，和手机原生程序一样启动和运行。

目前支持 arm64 安卓手机/平板（Android 10 及以上），单 APK 安装，无需 root。

## 截图

| 标题菜单 | 设置（中文） |
| --- | --- |
| ![标题菜单](docs/screenshots/title-menu.jpg) | ![设置](docs/screenshots/settings-zh.jpg) |

| 首次安装引导（中文） | 桌面图标 |
| --- | --- |
| ![安装器](docs/screenshots/installer-zh.jpg) | ![图标](docs/screenshots/icon.jpg) |

### 地图编辑器

| 编辑器：原版素材地图、对象面板、缩放条 | 打开地图（我的地图 / 游戏自带） |
| --- | --- |
| ![编辑器](docs/screenshots/editor-map.jpg) | ![打开地图](docs/screenshots/editor-open.jpg) |

| 对象面板：2360 个模型分页浏览 | 选中对象：归属、移动、删除、字节内容 |
| --- | --- |
| ![对象面板](docs/screenshots/editor-objects.jpg) | ![对象属性](docs/screenshots/editor-object.jpg) |

▶ 测试：把当前地图直接载入游戏实机开一局：

![测试地图](docs/screenshots/editor-test.jpg)

## 感谢模组作者

本仓库只是一个**整合与移植**：游戏内容、中文剧情、地图和平衡性都来自下面这些作者多年的
成果，没有他们就没有这个安卓版。

- **东方卷轴**（1.3 – 1.4b）：作者 **DarkRain**，首发于
  [英雄世界 heroworld.gamerhome.com](http://heroworld.gamerhome.com)。本数据包的中文剧情、
  中文界面文本、中文地图和字体都来自这个模组。
- **Equilibris**（EQmod 3.5）：由 **Delai** 与 Equilibris 团队（EQ team）制作，
  资料见 [heroes3wog.net](https://heroes3wog.net) 等社区。本数据包的平衡性与新增内容来自它。
- **《英雄无敌 IV》原作**：3DO / New World Computing（2002），版权归 Ubisoft 所有。

也特别感谢上游 [evilHazzarD/ReHoMM4](https://github.com/evilHazzarD/ReHoMM4) 与
[x86recomp](https://github.com/JTM-rootstorm/x86recomp) 的作者：没有他们的重编译移植，
这个安卓版无从谈起。

## 相对上游 v0.5.5 的改动

- **全中文界面**：游戏内设置面板、首次安装引导全部汉化；内置 Noto Sans SC 字体子集，
  中文用系统级字体绘制，不再依赖游戏原有 8 位字库；
- **首次安装引导**：首次启动自动进入安装界面，支持从 GOG 下载、GOG 安装包、
  已有游戏文件夹，或**直接导入数据压缩包（.zip）**；界面以 72 种生物的图鉴拼贴作背景，
  按钮和文字按手机触屏放大；
- **中文模组支持**：东方卷轴（EQmod / Equilibris 3.5）可直接加载——
  中文字体 `8bpp16.fon`、固定地址内存区、60 处模组 hook；
- **标题菜单设置面板**：点击右上角齿轮打开，可调游戏语言 / ReHoMM4 界面语言 / 缩放 /
  侧边栏 / 渲染器 / 跳过开场动画 / 触控板模式 / 同步存档 / 游戏手柄 / 文件夹；另有
  「存档管理」「金手指」（nwc 秘籍一键输入）「地图」（随机地图生成）几个标签页；
- **应用内地图编辑器**：主菜单右上角的地图按钮（🗺，齿轮左边）打开一个用 HTML Canvas
  绘制地图的页面（`editor/`，装在 APK 的 assets 里，与游戏共用地图文件夹）：
  - 打开游戏自带剧本或自己保存的地图；画面用从游戏 `.h4r` 里切出的原版素材按 2:1 等距
    视角绘制——地形/道路/河流/悬崖的元图块，以及 2358 个城镇、矿、宝物、怪物、英雄等
    冒险地图精灵；
  - 刷地形、道路、河流等（含地下层）；放置、移动、修改、删除对象——按原版编辑器的
    分类树（`.aop` 调色板：冒险物体 / 宝物 / 角色 / 装饰物 / 阴云密布 / 战风，33 个小类，
    2200 多个条目）挑选，每项带原版精灵；也可按名字搜索、分页（每页 40 项），可设归属
    （无主 / 红 / 蓝 / 绿 / 橙 / 紫 / 青）；
  - 英雄：原版英雄表 313 位英雄（中文名、职业、性别、原版头像与冒险地图动画），特殊英雄
    另列；选中英雄部队可换英雄、改职业/性别/头像/归属。怪物：74 种生物（原版图标与
    地图动画），以部队形式放置，可改兵种、数量、归属；
  - **通行测试**：红色标出英雄步行无法通过的格子（水/熔岩、建筑、树木、山石、矿藏、部队
    等按原版占位与不可通行属性计算）；
  - 选中对象后可看归属、移动、删除以及内容字节；
  - 改剧本规则（标题、说明、玩家与颜色、队伍、胜负条件）；
  - 底部缩放条 50%–400%：每 25% 一个刻度，拖动即可缩放，一个按钮「回到 100%」；
    另有双指缩放平移、撤销/重做；
  - 保存到「我的地图」（`Maps/My Maps`），回游戏在「新游戏 → 剧本 → 我的地图」里选它
    开局；也可打开游戏自带地图后另存为自己的一份再改；
  - **▶ 测试**：把当前地图直接载入游戏实机开一局（自动重启、选图、开始，几秒后就能在
    游戏里看到实际效果）；
- **触控板模式**：单指移动指针、点击操作，适合手机小屏幕；
- **手机适配**：宽屏与异形屏布局、触控操作（双指右键、双指平移地图）、
  安卓日志权限、静态构建（单个 APK，不需要额外 so 库）、新图标；

## 怎么玩

### 1. 下载安装

- 从 [Releases](https://github.com/ababyq/ReHoMM4/releases) 下载最新
  `reHoMM4-vX.Y.Z-android_arm64.apk`；
- 游戏数据包也在[百度网盘](https://pan.baidu.com/s/1ElN3RCxK6yii7NCSOnMHBw?pwd=6666)
  （提取码 `6666`，见下一节）；
- 安装时允许“未知来源”（APK 为 debug 签名，正式签名版本后续再提供）。

### 2. 准备游戏数据（约 1 GB，只需要装一次）

数据包（`reHoMM4-data-eqmod-utf8.zip`，约 1.04 GB，解压后 1 GB）：

- **百度网盘**：[reHoMM4-data-eqmod-utf8.zip](https://pan.baidu.com/s/1ElN3RCxK6yii7NCSOnMHBw?pwd=6666)
  提取码 `6666`（约 1.04 GB，下载后按下面的“导入 zip 压缩包”安装）；
- 或自行用 GOG 版数据 + 东方卷轴模组制作 zip（详见下文）。

拿到 zip 后任选一种方式安装：

1. **导入 zip 压缩包（推荐）**：把数据包 `.zip` 放到手机任意目录（例如 `Download`），
   首次启动 →“**导入数据压缩包（.zip）**”→ 选择该 zip，等待解包完成；
2. **已有游戏文件夹**：数据已在手机存储上 → “**使用已安装的游戏（选文件夹）**”；
3. **从 GOG 安装**：“登录 GOG.com 并下载”或“从 GOG 安装包安装”。

数据包内容为完整的《英雄无敌 IV：完全版》+ 东方卷轴 EQmod 数据，解压后约 1 GB。
安装器会把数据放到应用私有目录 `Android/data/games.hazzard.heroes4/files/game`。

### 3. 操作

| 操作 | 手机 |
| --- | --- |
| 左键 | 单指轻点 |
| 右键 | 双指轻点 |
| 移动地图 | 双指拖动 |
| 设置 | 标题菜单右上角齿轮 |
| 地图编辑器 | 标题菜单右上角地图按钮（🗺，齿轮左边） |
| 触控板模式 | 设置里打开：单指移动指针、轻点点击 |

### 4. 多人游戏

主菜单 → 多人游戏 → **Direct TCP/IP**，输入对方 IP 即可（需同一局域网或公网可达）。

## 已测试

- 联想拯救者 Y700（Lenovo TB323FU），骁龙 8 Elite，Android 16：标题菜单、设置、
  安装器、导入数据包、进入游戏均正常；
- 其他 arm64 Android 10+ 设备理论上可用，欢迎反馈。

## 已知问题

- 地图编辑器只能编辑单张剧本地图（`.h4c`；多图战役文件会提示不支持），
  暂不支持编辑事件/触发器脚本（事件点、触发条件与动作）；「游戏自带」的地图只读，
  修改请用「另存为」存到「我的地图」；
- APK 使用 debug 签名，首次安装需允许未知来源；
- 菜单静止时日志里会出现 `watchdog: no frame presented` 警告（不影响游玩）；
- 游戏内由原版引擎自绘的部分文字（如启动画面版权信息）仍可能有编码显示问题，
  游戏正文（模组数据）中文显示正常。

## 构建

需要 Android SDK/NDK、CMake、Ninja 和上游 ReHoMM4 的依赖（见 `platforms/`）：

```sh
# 版本号在仓库根目录 VERSION 文件（MAJOR.MINOR.PATCH）
cd platforms/android
./gradlew assembleRelease
```

库源码在 `h4/`，安装器在 `h4/src/install/`，中文词表在 `h4/ui_text/zh.json`，
内嵌字体在 `h4/fonts/`。详见上游文档。

## 反馈与交流

- 问题、建议请提 [GitHub Issues](https://github.com/ababyq/ReHoMM4/issues)；
- 也可以加 QQ：**405434387**（作者本人，欢迎反馈游戏问题、模组兼容问题）。

## 致谢

- **evilHazzarD 和 ReHoMM4 的所有贡献者**——游戏引擎的 x86→C++ 重编译移植与多平台运行时；
- **JTM-rootstorm / x86recomp**——重编译工具链与运行时；
- **东方卷轴**模组的作者 **DarkRain**（英雄世界 / heroworld.gamerhome.com）——
  本数据包里的中文剧情与内容；
- **Equilibris** 模组团队——EQmod 3.5 的内容；
- **HoMM4Deadware（LeoDeadware）**——早期《英雄无敌 IV》移植工作；
- **3DO / New World Computing**——《英雄无敌 IV》原作；
- 以及 SDL3、ffmpeg、DXVK、innoextract、Boost、zlib 等开源项目（见
  `THIRD_PARTY_NOTICES.txt` 与 `licenses/`）；
- **数据整合与打包**：本仓库维护者——只做了数据整合与手机端适配，游戏内容与模组内容
  均归上述各位作者所有。

## 许可

本项目代码以 MIT 许可发布（见 `LICENSE`）。游戏数据与模组内容版权归各自作者所有，
本仓库不包含游戏数据。
