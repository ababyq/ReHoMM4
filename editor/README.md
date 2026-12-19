# 应用内地图编辑器（ReHoMM4）

标题画面左下角的「地图编辑器」丝带按钮（原版卷轴丝带 + 新图标）打开它：`EditorActivity`（`platforms/android/.../EditorActivity.java`）
用一个全屏 WebView 加载 APK assets 里的 `editor/` 页面，页面用 HTML + Canvas 2D 绘制
《英雄无敌 IV》的剧本地图（`.h4c`）。同一套文件也能直接在电脑浏览器里打开（此时没有
`window.H4E` 桥，改用文件选择框读/存本地 `.h4c`）。

## 文件

- `index.html` / `style.css`：界面骨架与样式（顶栏、侧栏调色板、画布、对话框）。顶栏是
  原版编辑器式的菜单栏：**文件 / 编辑 / 查看 / 工具 / 帮助**（`#menubar`，每项一个下拉
  菜单 `.dd`，当前工具与开关带 ✓）；原按钮的 id 全部保留在菜单项上，旧自动化测试不变。
- `js/h4c.js`：`.h4c` 格式的解码/编码（容器 `H4CAMPAIGN` + 版本 + gzip；地图头、剧本
  规则、玩家、队伍、胜负条件、bitset、对象体、地形；文本按 cp437 无损往返 GBK 中文）。
  编码结果与官方 EQmod 地图逐字节一致（655 张全过，见下）。
- `js/transitions.js`：地形 / 道路 / 河流 / 岩石的过渡与优先级（移植原版随机地图生成器
  `transitions.py` 的规则与过渡表）：给定一层的地形、岸边与道路，算出每个格子的过渡掩码；
  界面按当前编辑的地面/地下层、岩石与道路实时生成，保存时随格子的 `transitions` 字段
  写回地图。
- `js/app.js`：编辑器本体——等距 2:1 菱形画布渲染、顶部菜单栏（文件/编辑/查看/工具/帮助）、
  原版工具箱顺序的绘制工具（选择 / 地形 / 道路 / 岩石 / 森林·山脉障碍 / 高地；对象 /
  擦除）、对象目录
  与搜索（每页 40 项，底部固定分页栏：共 N 项 · 第 x/y 页 + 首页/上一页/下一页/末页；搜索、
  清空、切分类回到第 1 页）、原版 `.aop` 分类树（调色板 → 大类 → 小类 → 物体）、
  英雄/怪物部队（放置、属性面板里换原版英雄/改职业性别头像、改兵种数量归属）、
  通行测试 / 网格线 / 高度图（明暗 + 高度数字）叠层、属性对话框、新建/打开/另存、撤销重做、双指缩放平移、底部
  缩放条（50%–400%，25% 一格的刻度，拖动缩放，显示百分比，「100%」一键适应屏幕）、
  脏标记与退出确认、保存（`H4E` 桥）与浏览器回退、以及「▶ 测试」（保存后实机加载，见下）。
- `data/catalog.js`：对象目录，由 `tools/mine_catalog.mjs` 从官方 EQmod 地图语料里
  挖掘生成（2360 个模型、类型/分类/占地、可设归属的模型、军队体模板等）。
- `data/palette.js`：原版编辑器的调色板分类树（`tools/mine_palette.py` 解析
  `Data/current.aop`）：6 个调色板（剧本 / 阴云密布 / 战风）、33 个小类（冒险物体 10 类、
  宝物 6 类、角色{英雄, 怪物}、装饰物 10 类……）→ 原版条目对应的模型名/英雄/怪物。
- `data/pass.js`：每个对象模型的占地通行位图（`tools/mine_pass.py` 从
  `adv_object.*.h4d` 的 footprint 与不可通行标志提取），给「通行测试」用。
- `art/`：原版冒险地图的画面素材（不入库，由 `tools/extract_art.py` 从游戏的 `.h4r`
  资源包切出）：`terr/<地形资源>.<1|2>.webp` 是 64×32 的地形元图块（61 张，水/草/沙/雪/
  岩浆/地下/魔法地形/河流/道路等），`obj/<序号>.webp` 是 2358 个对象的原版冒险地图
  小人/城镇/矿山等精灵图（按 `adv_object.<模型名>.h4d` 的图层合成），`manifest.js` 记录
  地形键与「模型名 → 精灵图文件 + 锚点/占地」的对照。共约 10 MB。`bestiary.webp` 是
  72 个生物的图鉴拼图（`extract_bestiary.py`），给首次启动的导入页当背景。
- `art/actors.js`、`art/heroes/`、`art/creature_icons/`：英雄与生物的冒险地图动画
  （`tools/extract_actors.py`）：`actors.js` 里有 313 位英雄（`text.h4r` 的中文名、
  职业/性别/头像编号/所属城镇，以及 `adv_actor` 地图动画的锚点与帧序列说明）、12 个特殊
  英雄、74 种生物（中文名、生物图标、地图动画）和它们引用的帧图 `art/actors/*.webp`；
  `heroes/<英雄>.webp` 是从原版 `HeroPortraits` 图集切出的 64×64 英雄头像，给英雄面板、
  英雄列表和角色→英雄调色板用。
- `tools/make_install_bg.py`：`art/bestiary.webp` → `h4/art/install_bg.h4bg`（1600×1000
  调色板 + zlib，262 KB；**不入库**，CMake 配置前要先跑它），由 `h4/cmake/install_bg.cmake`
  转成 `install_bg.inc` 编进 `h4/src/install/installer.cpp` 的导入页背景。
- `js/bundle.js`：`js/h4c.js` + `js/app.js` 拼成的单文件（WebView 里 `file://` 下 ES
  module 被 CORS 拦截）；APK 打包时拷的是它。改完 `js/*.js` 要重新 `bundle`。
- `tools/`：`bundle.mjs`（拼 bundle）、`mine_catalog.mjs`（重建目录）、`roundtrip.mjs`
  （格式往返测试）、`ui_test.mjs`（无头 Chrome/Edge 的端到端 UI 测试，带 H4E 桥模拟）、
  `extract_art.py`（切原版素材）、`extract_bestiary.py`（切 72 个生物的战斗精灵并拼成图鉴
  背景）、`make_install_bg.py`（图鉴 → 导入页内嵌背景）、`art_preview.mjs`（无头浏览器
  打开真实地图截图预览）、`extract_actors.py`（切英雄头像/生物图标/英雄与生物的地图
  动画）、`mine_palette.py`（`.aop` → `data/palette.js`）、`mine_pass.py`（对象占位与
  不可通行标志 → `data/pass.js`）。

## 常用命令（Node 18+，本机在 `D:\Program Files\nodejs\node.exe`）

```sh
cd editor
node tools/bundle.mjs                       # 重新生成 js/bundle.js
node tools/roundtrip.mjs <官方地图目录>      # 解码再编码，对象体/地形逐字节比对
node tools/mine_catalog.mjs <官方地图目录>   # 重建 data/catalog.js（约 20 秒）
node tools/ui_test.mjs <官方地图目录>        # 无头浏览器 UI 冒烟测试（需 Chrome 或 Edge）
python tools/extract_art.py                  # 重新切原版素材 → editor/art（约 40 秒；需 Pillow 的 WebP）
python tools/extract_bestiary.py             # 切 72 个生物的战斗精灵 → editor/art/bestiary.webp
python tools/make_install_bg.py              # 图鉴 → h4/art/install_bg.h4bg（CMake 配置/编译前必需）
python tools/extract_actors.py               # 英雄头像、生物图标、英雄/生物冒险地图动画 → editor/art
python tools/mine_palette.py                 # 原版 .aop 分类树 → editor/data/palette.js（默认读 E:\Game\...\Data）
python tools/mine_pass.py                    # 对象通行位图 → editor/data/pass.js
node tools/art_preview.mjs <某张地图.h4c> <输出.png>   # 截一张真实地图的编辑器画面
```

重新生成素材的顺序：`extract_art.py` → `extract_bestiary.py` → `make_install_bg.py` →
`extract_actors.py` → `mine_palette.py` → `mine_pass.py` → `bundle.mjs`，然后再配置/编译
`h4`（CMake 读 `h4/art/install_bg.h4bg`，缺了会报错提示跑 `make_install_bg.py`；打包脚本
拷 `editor/art/`、`editor/data/`）。

`extract_art.py` 默认读 `E:\Game\windows\Heroes4 EQmod\Data`（`--data` 可改目录）：从
`heroes4.h4r` / `x2.h4r` / `storm.h4r` / `equi.h4r` / `new_mod.h4r` 等资源包里读
`terrain.terrain.<资源>` 的地形元图块（10×10 个 64×32 图块，按 `h4r` 的 `Terrain` 规则
裁出 640×352 的元图）和 `adv_object.<模型>.h4d` 的图层（底图+帧、影子）合成精灵图；
`models` 名单取自 `data/catalog.js`。

`<官方地图目录>` 是原版/EQmod 的 `maps` 目录（本机语料：`E:\Android\game_data\Heroes4 EQmod\maps`，
719 个 `.h4c`，其中 655 个剧本、64 个战役；战役容器编辑时会提示不支持）。

## 与安卓的接口

- `platforms/android/app/src/main/java/games/hazzard/heroes4/EditorActivity.java`：
  WebView、沉浸式全屏、输入法底边距、`@JavascriptInterface` 的 `H4E` 桥。
- 桥方法：`listMaps`（玩家地图目录 + 游戏自带地图目录）、`readFile`、`saveMap`（写
  `…/files/player/data/h4/install/maps/My Maps/<名字>.h4c`）、`testMap`（把 My Maps 里的
  地图交给游戏实机加载，见下）、`exit`。
- 「▶ 测试」：页面先把当前地图存到 My Maps（有未保存修改会先保存；新地图/自带地图先弹
  另存对话框），再调 `testMap`；`EditorActivity` 过 450 ms 启动 `RestartActivity`（它把
  `--test-map=<文件名>` 作为 `args` 交给新的 `HeroesActivity` 进程），重启后
  `h4/src/main.cpp` 把 `--test-map=` 交给 `h4/src/resolution.cpp` 的 `SetTestMap`，其
  `TestMapTick`（在消息循环每轮由 `RefreshRandomMapOverlay` 调用）用运行时的
  `kTestPointer` 合成点击（与手指触摸同一条指针路径，1280×1024 布局的客户区坐标）：
  主菜单「新游戏」→ 弹出菜单「剧本」→ 把剧本列表指到 `C:\Heroes4\maps\My Maps\` 并重新
  读取、选中 `<文件名>.h4c`、让列表滚到它并重画 → 「下一个」→「开始」。之后游戏用自己
  的规则载入并开始这张图（日志有 `h4: test map:` 开头的行，出现 `in the game` 即进入
  冒险地图画面；中途打开或开始失败会打印原因）。所以测的是真实的载入/游玩流程。
- 保存位置固定在玩家地图目录下的 `My Maps` 子文件夹。游戏“新游戏 → 剧本”的列表会把
  这个文件夹显示为 `[My Maps]`（字母开头的文件夹排在自带的中文文件夹前面，一眼能看到），
  点进去就是编辑器保存的剧本。文件夹名用 ASCII：游戏把文件名当自己的 GBK 字节显示，而
  Java 这边写的是 UTF-8，中文名在游戏里会显示成乱码（自带的中文文件夹是数据包里的 GBK
  字节，Java 连打开都做不到）。旧版本存在 `maps` 根目录或旧文件夹里的剧本在列表读取时
  自动移进 `My Maps`。生成器写到 `RandomMaps/` 的地图仍和以前一样出现在“我的地图”里。
- 游戏每次打开“新游戏 → 剧本”都会重新读地图目录（实测：启动后新建的文件夹/地图在随后
  打开的列表里立刻出现），编辑器里保存的地图回到游戏后直接出现在“新游戏 → 剧本 →
  `[My Maps]`”里，不用重启。
- 主菜单图标在 `h4/src/menu_button_drawn.cpp`（`H4_EDITOR`，图标 🗺，词条 `Editor` 在
  `h4/ui_text/zh.json`）；`H4E` 回调由 `h4/src/menu_button_android.cpp` 的
  `h4::native::OpenEditor` 接到 `HeroesActivity.h4OpenEditor()`。
- 打包脚本 `platforms/android/package_apk2.sh` 把 `index.html`、`style.css`、
  `js/bundle.js`、`data/catalog.js`、`art/` 拷进 APK 的 `assets/editor/`。

## 导入页面（安装器）

`h4/src/install/installer.cpp`（首次启动、游戏数据还没装时的页面）用图鉴拼图当背景：
`h4/art/install_bg.h4bg` 由 `h4/cmake/install_bg.cmake` 转成 `install_bg.inc` 编进
`installer.cpp`（1600×1000 的调色板图 + zlib，按安全区缩放居中铺满，背景线性压暗让文字
清楚），标题、说明和四个按钮放大并加阴影，按钮高度和间距随字号走；语言选择和原有功能
不变。`H4_INSTALL_DEBUG` 可让安装器在已有游戏数据的目录里单独显示以便测试
（`--install-auto` 等选项见 `main.cpp`）。

## 已知限制

- 只编辑单张剧本地图；多图战役文件拒绝打开。
- 画面是自己按 `h4r` 的规则用原版素材重画的（2:1 等距投影）：地形用「均匀铺设」规则
  （每 5 格一组的元图块交错叠出 64×32 的地表格子，即游戏对没有存过渡数据的地图的画法），
  所以编辑器里新画的、以及没有过渡数据的官方地图，地面与游戏内一致；有过渡数据的官方
  地图在编辑器里会看到地形交界处的拼接比游戏里生硬（那些过渡掩码 `transitions` 没有
  用在编辑器画面里，但存盘时原样保留）。道路按普通元图块叠画，没有过渡。
- 英雄与怪物部队在地图上用原版冒险地图动画（`adv_actor`）；没有对应 `adv_actor` 的
  （如某些特殊英雄、城堡/矿里的守军）仍显示为表情小图标；其余 2358 个对象直接显示
  原版精灵。
- 事件/触发器脚本（事件点、触发条件与动作）还不能编辑：对象以数据体整体保留，
  移动/归属/占地可改，未知类型按原始字节存回。
- 对象目录来自官方地图里出现过的模型；没在语料里出现的模型不在列表里。原版 `.aop`
  里有、但语料目录里没有的对象条目（地图物件、事件等）暂不显示在分类树里，可按名字
  搜索目录中的模型。
- 通行测试按英雄**步行**计算：水/熔岩/河流、所有对象按 `adv_object` 的不可通行位
  （含桥梁的「可通行覆盖」）以及部队所在格；不考虑飞行/航海/英雄的探路技能。
- 英雄在属性面板里改职业/性别/头像后，地图上显示的动画按职业+性别取通用英雄动画；
  特殊英雄在游戏里可能有专用脚本，这里只写入头像/职业/性别字节。

## 格式与来源

`.h4c` 格式依据公开的社区文档与对官方地图的逐字节比对（`h4r` 的 H4C 文档、社区
`homm4-random-map-generator` 的 Python 实现），再以 655 张官方地图做往返校验：
`roundtrip.mjs` 的结果是全部字节一致（`decode(encode(decode(x))) == x`）。
