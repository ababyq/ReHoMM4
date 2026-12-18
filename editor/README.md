# 应用内地图编辑器（ReHoMM4）

主菜单右上角的 ✎ 按钮打开它：`EditorActivity`（`platforms/android/.../EditorActivity.java`）
用一个全屏 WebView 加载 APK assets 里的 `editor/` 页面，页面用 HTML + Canvas 2D 绘制
《英雄无敌 IV》的剧本地图（`.h4c`）。同一套文件也能直接在电脑浏览器里打开（此时没有
`window.H4E` 桥，改用文件选择框读/存本地 `.h4c`）。

## 文件

- `index.html` / `style.css`：界面骨架与样式（顶栏、侧栏调色板、画布、对话框）。
- `js/h4c.js`：`.h4c` 格式的解码/编码（容器 `H4CAMPAIGN` + 版本 + gzip；地图头、剧本
  规则、玩家、队伍、胜负条件、bitset、对象体、地形；文本按 cp437 无损往返 GBK 中文）。
  编码结果与官方 EQmod 地图逐字节一致（655 张全过，见下）。
- `js/app.js`：编辑器本体——等距 2:1 菱形画布渲染、选择/地形/对象/擦除模式、对象目录
  与搜索、属性对话框、新建/打开/另存、撤销重做、双指缩放平移、脏标记与退出确认、
  保存（`H4E` 桥）与浏览器回退。
- `data/catalog.js`：对象目录，由 `tools/mine_catalog.mjs` 从官方 EQmod 地图语料里
  挖掘生成（2360 个模型、类型/分类/占地、可设归属的模型、军队体模板等）。
- `js/bundle.js`：`js/h4c.js` + `js/app.js` 拼成的单文件（WebView 里 `file://` 下 ES
  module 被 CORS 拦截）；APK 打包时拷的是它。改完 `js/*.js` 要重新 `bundle`。
- `tools/`：`bundle.mjs`（拼 bundle）、`mine_catalog.mjs`（重建目录）、`roundtrip.mjs`
  （格式往返测试）、`ui_test.mjs`（无头 Chrome/Edge 的端到端 UI 测试，带 H4E 桥模拟）。

## 常用命令（Node 18+，本机在 `D:\Program Files\nodejs\node.exe`）

```sh
cd editor
node tools/bundle.mjs                       # 重新生成 js/bundle.js
node tools/roundtrip.mjs <官方地图目录>      # 解码再编码，对象体/地形逐字节比对
node tools/mine_catalog.mjs <官方地图目录>   # 重建 data/catalog.js（约 20 秒）
node tools/ui_test.mjs <官方地图目录>        # 无头浏览器 UI 冒烟测试（需 Chrome 或 Edge）
```

`<官方地图目录>` 是原版/EQmod 的 `maps` 目录（本机语料：`E:\Android\game_data\Heroes4 EQmod\maps`，
719 个 `.h4c`，其中 655 个剧本、64 个战役；战役容器编辑时会提示不支持）。

## 与安卓的接口

- `platforms/android/app/src/main/java/games/hazzard/heroes4/EditorActivity.java`：
  WebView、沉浸式全屏、输入法底边距、`@JavascriptInterface` 的 `H4E` 桥。
- 桥方法：`listMaps`（玩家地图目录 + 游戏自带地图目录）、`readFile`、`saveMap`（写
  `…/files/player/data/h4/install/maps/My Maps/<名字>.h4c`）、`exit`。
- 保存位置固定在玩家地图目录下的 `My Maps` 子文件夹。游戏“新游戏 → 剧本”的列表会把
  这个文件夹显示为 `[My Maps]`（字母开头的文件夹排在自带的中文文件夹前面，一眼能看到），
  点进去就是编辑器保存的剧本。文件夹名用 ASCII：游戏把文件名当自己的 GBK 字节显示，而
  Java 这边写的是 UTF-8，中文名在游戏里会显示成乱码（自带的中文文件夹是数据包里的 GBK
  字节，Java 连打开都做不到）。旧版本存在 `maps` 根目录或旧文件夹里的剧本在列表读取时
  自动移进 `My Maps`。生成器写到 `RandomMaps/` 的地图仍和以前一样出现在“我的地图”里。
- 游戏每次打开“新游戏 → 剧本”都会重新读地图目录（实测：启动后新建的文件夹/地图在随后
  打开的列表里立刻出现），编辑器里保存的地图回到游戏后直接出现在“新游戏 → 剧本 →
  `[My Maps]`”里，不用重启。
- 主菜单图标在 `h4/src/menu_button_drawn.cpp`（`H4_EDITOR`，词条 `Editor` 在
  `h4/ui_text/zh.json`）；`H4E` 回调由 `h4/src/menu_button_android.cpp` 的
  `h4::native::OpenEditor` 接到 `HeroesActivity.h4OpenEditor()`。
- 打包脚本 `platforms/android/package_apk2.sh` 把 `index.html`、`style.css`、
  `js/bundle.js`、`data/catalog.js` 拷进 APK 的 `assets/editor/`。

## 已知限制

- 只编辑单张剧本地图；多图战役文件拒绝打开。
- 事件/触发器脚本（事件点、触发条件与动作）还不能编辑：对象以数据体整体保留，
  移动/归属/占地可改，未知类型按原始字节存回。
- 对象目录来自官方地图里出现过的模型；没在语料里出现的模型不在列表里。

## 格式与来源

`.h4c` 格式依据公开的社区文档与对官方地图的逐字节比对（`h4r` 的 H4C 文档、社区
`homm4-random-map-generator` 的 Python 实现），再以 655 张官方地图做往返校验：
`roundtrip.mjs` 的结果是全部字节一致（`decode(encode(decode(x))) == x`）。
