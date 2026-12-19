# ReHoMM4 · Heroes of Might and Magic IV, recompiled for Android and Linux

[简体中文](README.md) | **English**

![Title menu](docs/screenshots/title-menu.jpg)

> This is an Android fork of [evilHazzarD/ReHoMM4](https://github.com/evilHazzarD/ReHoMM4).
> The x86→C++ recompilation of the game engine and the cross-platform runtime are the work
> of that project and of [x86recomp](https://github.com/JTM-rootstorm/x86recomp); this fork
> adds the **Android/mobile port, a Chinese interface and the game-data integration** — and
> thanks the original authors and the mod's authors first.
> Heroes of Might and Magic IV (2002) is © Ubisoft / 3DO / New World Computing.
> No game data is included in this repository.

## What it is

Heroes of Might and Magic IV: Complete, together with the Chinese mod **东方卷轴
(EQmod / Equilibris 3.5)**, running **natively** on Android phones — the game's code is
recompiled to C++ and rendered with SDL3 + D3D/DXVK. **It is not an emulator**: no JIT, no
interpreter, it starts and runs like a native app.

arm64 phones and tablets, Android 10+. One APK, no root. A **Linux x86-64 desktop
build** (`HeroesIV-linux-x86_64.tar.gz`) is also provided — see "Linux desktop build"
below.

## Screenshots

| Title menu | Settings (Chinese) |
| --- | --- |
| ![Title menu](docs/screenshots/title-menu.jpg) | ![Settings](docs/screenshots/settings-zh.jpg) |

| First-run installer (Chinese) | Launcher icon |
| --- | --- |
| ![Installer](docs/screenshots/installer-zh.jpg) | ![Icon](docs/screenshots/icon.jpg) |

### Map editor

| Editor: original-art map, object palette, zoom bar | Open a map (my maps / built-in) |
| --- | --- |
| ![Editor](docs/screenshots/editor-map.jpg) | ![Open a map](docs/screenshots/editor-open.jpg) |

| Object palette: 2360 models, browsed page by page | A selected object: owner, move, delete, bytes |
| --- | --- |
| ![Object palette](docs/screenshots/editor-objects.jpg) | ![Object properties](docs/screenshots/editor-object.jpg) |

▶ Test: loads the map straight into the real game:

![Test map](docs/screenshots/editor-test.jpg)

## Thanks to the mod authors

This repository is only an **integration and a port**: the game's content, the Chinese story,
the maps and the balance changes come from other people's years of work — without them there
would be no Android version.

- **东方卷轴** (1.3 – 1.4b) by **DarkRain**, first published at
  [英雄世界 heroworld.gamerhome.com](http://heroworld.gamerhome.com): the Chinese story, the
  Chinese texts, maps and fonts in this data package come from this mod.
- **Equilibris** (EQmod 3.5) by **Delai** and the Equilibris team (see
  [heroes3wog.net](https://heroes3wog.net) and other community sites): the balance changes and
  extra content in this data package come from it.
- **Heroes of Might and Magic IV** (2002) by 3DO / New World Computing, © Ubisoft.

Special thanks to [evilHazzarD/ReHoMM4](https://github.com/evilHazzarD/ReHoMM4) and
[x86recomp](https://github.com/JTM-rootstorm/x86recomp): without that recompilation there would
be no Android version at all.

## Changes since upstream v0.5.5

- **Chinese interface**: the in-game settings panel and the first-run installer are fully
  translated; a Noto Sans SC subset is embedded, so Chinese is drawn by a real CJK font;
- **First-run installer**: GOG sign-in and download, GOG installer files, an already installed
  game folder, or **import a game data archive (.zip)**; the page is backed by a bestiary
  collage of 72 creatures, with buttons and text enlarged for phone touch screens;
- **Chinese mod support**: 东方卷轴 (EQmod / Equilibris 3.5) loads directly — its
  `8bpp16.fon` Chinese font, a fixed-address mod arena and 60 mod hooks;
- **Title menu buttons**: the lower left of the title screen holds two large buttons in the game's
  own parchment-scroll ribbon style, with the scroll taken from the original title menu —
  **Map editor** (top, scroll-and-quill icon) and **Settings** (bottom, wooden wheel icon); the
  icons stand on the ribbon's top edge and the label is written on the parchment. In game the ⚙
  gear at the top right opens the same settings panel (with ☁ beside it when save sync is on).
  The settings panel has five tabs:
  **Basics** (game and interface language, scaling, side panels, renderer, skip intro,
  trackpad mode, gamepad, folders), **Saved games** (save sync and the phone's backup),
  **Maps** (the map editor, the random map generator, importing maps), **Cheats** (one-tap
  nwc codes) and **About** (credits, the project's pages, What's new? and the update check);
- **In-app map editor**: the ribbon button 地图编辑器 at the lower left of the title screen
  opens an HTML Canvas page (`editor/`, shipped in the APK assets, sharing the game's
  map folders):
  - open the game's own scenarios or ones you saved; the map is drawn in 2:1 isometric
    projection with original art extracted from the game's `.h4r` archives — terrain, road,
    river and cliff metatiles, plus 2358 adventure-map sprites (towns, mines, treasures,
    monsters, heroes, ...);
  - the top bar is the original editor's menu bar — **File / Edit / View / Tools / Help**
    (new map, open, save, save as, ▶ test map, back to game; undo, redo, delete selection,
    map properties; grid lines, passability check, height map, switch surface/underground,
    zoom back to 100%; select, terrain, road, rock, forest/mountains, high ground, object
    and erase tools; how-to and about); the current tool and toggles are check-marked;
  - the original toolbox painting tools: select, terrain (automatic transitions between
    terrains), road (automatic kerbs and corners), rock (cave / stone walls), forest and
    mountains (random obstacles by family and density), high ground (raise / lower, adjacent
    corners differ by at most 16) — all on the current level, undoable;
  - place, move, edit and erase objects — picked from the original editor's palette tree
    (the `.aop` files: Adventure
    objects / Artifacts / Characters / Decorations / The Gathering Storm / Winds of War —
    33 groups, 2200+ entries, each with its original sprite), or searched by name and paged
    40 per page, with owners (none / red / blue / green / orange / purple / teal);
  - heroes: the 313 heroes of the original hero table (Chinese names from the game's text,
    class, sex, original portrait and adventure-map animation), special heroes listed too;
    a selected hero army can switch hero or edit class / sex / portrait / owner. Monsters:
    74 creatures (original icons and map animations) placed as armies, with editable kind,
    count and owner;
  - **passability check**: red cells a hero on foot cannot enter (water and lava, buildings,
    trees, rocks, mines, armies, ... from the original footprints and impassable flags);
  - edit the scenario's rules (title, description, players and colours, teams, victory and
    loss conditions);
  - a zoom bar at the bottom (50%–400%, a tick every 25%, drag to zoom, a
    "back to 100%" button), two-finger zoom and pan, undo/redo;
  - save to **My Maps** (`Maps/My Maps`) and pick the map under New game → Scenario → My
    Maps in the game; built-in maps open read-only, use "Save as" to get an editable copy;
  - **▶ Test**: saves the map and loads it straight into the real game — it restarts, picks
    the map and starts the scenario, so you see the result in seconds;
- **Trackpad mode**: one finger moves the pointer, a tap clicks — handy on a small phone;
- **Mobile work**: wide and notched-screen layouts, touch input (two-finger right click,
  two-finger map panning), Android log permissions, static build (one APK, no extra `.so`
  libraries), a new icon;

## How to play

### 1. Install

- Download the latest `reHoMM4-vX.Y.Z-android_arm64.apk` from
  [Releases](https://github.com/ababyq/ReHoMM4/releases) (the game data archive is on
  [Baidu Netdisk](https://pan.baidu.com/s/1ElN3RCxK6yii7NCSOnMHBw?pwd=6666), code `6666`, see
  the next section);
- Allow installing from unknown sources (the APK is debug-signed).

### 2. The game data (about 1 GB, once)

The data archive (`reHoMM4-data-eqmod-utf8.zip`, about 1.04 GB, ~1 GB unpacked):

- **Baidu Netdisk**: [reHoMM4-data-eqmod-utf8.zip](https://pan.baidu.com/s/1ElN3RCxK6yii7NCSOnMHBw?pwd=6666),
  extraction code `6666` (about 1.04 GB; install it with "Import a data archive (.zip)");
- or make a zip from your GOG copy plus the 东方卷轴 mod (see below).

Once you have it, any of:

1. **Import a .zip (recommended)**: put the data archive anywhere on the phone (e.g.
   `Download`), first start → **Import a data archive (.zip)** → pick it;
2. **An installed folder**: the data is already on the phone → **Use an installed game**;
3. **From GOG**: **Sign in to GOG.com and download**, or **Install from GOG installer files**.

The data is Heroes of Might and Magic IV: Complete plus the 东方卷轴 EQmod data, about 1 GB
unpacked; the installer puts it in
`Android/data/games.hazzard.heroes4/files/game`.

### 3. Controls

| Action | Phone |
| --- | --- |
| Left click | one-finger tap |
| Right click | two-finger tap |
| Pan the map | two-finger drag |
| Settings | ribbon button at the lower left of the title screen (in game: the ⚙ gear at the top right) |
| Map editor | ribbon button at the lower left of the title screen (scroll-and-quill icon) |
| Trackpad mode | in the settings: one finger moves the pointer, a tap clicks |

### 4. Multiplayer

Main menu → Multiplayer → **Direct TCP/IP**, enter the other side's IP address (same LAN or a
reachable network).

## Linux desktop build (x86-64)

The same code as the Android app (since 0.7.0, including everything in 0.6.17: the original
parchment ribbon buttons with the new icons, the Chinese interface, the five settings tabs,
cheats, ...), published as `HeroesIV-linux-x86_64.tar.gz`. On Linux the title screen's lower
left shows the "设置" (Settings) parchment ribbon with the wheel icon; the map editor is an
Android WebView app and is not part of the desktop build.

1. Download and unpack `HeroesIV-linux-x86_64.tar.gz`; `cd ReHoMM4/`;
2. run `./ReHoMM4`. On first start the built-in installer unpacks the GOG offline installer
   from `~/Downloads` into `~/.local/share/ReHoMM4/game`; or put an existing game folder there
   (it must contain `heroes4.exe` or `h4mod.exe`);
3. saves and settings live in `~/.local/share/ReHoMM4/player`. Steam Deck notes are in the
   package's `README.txt` (`./install-desktop-entry.sh` adds it to the desktop menu).

Requirements: x86-64 Linux, glibc ≥ 2.36 (Debian 12 / Ubuntu 23.10+ / SteamOS 3), X11 or
XWayland (Wayland desktops) and a Vulkan driver; without Vulkan use
`SDL_RENDER_DRIVER=software ./ReHoMM4` (SDL's software renderer).

Checked on WSLg (Windows 11 WSL2 desktop + Debian 12 rootfs, 2560×1600 fullscreen, software
rendering): the 3DO intro movie plays; with the intro skipped the title screen appears with
the Chinese interface and the bottom-left "设置" parchment ribbon with the wheel icon (the map
editor is Android-only, so the desktop build has no editor button).

## HarmonyOS status

There is no HarmonyOS build yet. DevEco Studio 6 and the API 26 SDK (including the
`openharmony/native` NDK) are installed on the build machine, but no HarmonyOS device or
emulator is attached (`hdc list targets` is empty). Porting also needs three platform layers
first: SDL 3.4.20 has no OpenHarmony video/audio backend (use an SDL with the OHOS backend or
write one), dxvk-native and the x86recomp runtime have no OpenHarmony platform layer
(window/input/threads/memory/installer), plus HAP packaging and an ArkTS shell. That is a
large piece of work left for later.

## Tested

- Lenovo Legion Y700 (Lenovo TB323FU), Snapdragon 8 Elite, Android 16: title menu, settings,
  installer, zip import and playing all work;
- Other arm64 Android 10+ devices should work as well — reports welcome;
- Linux x86-64 desktop build: WSLg (Debian 12 rootfs) boot, intro and title screen (ribbon
  buttons, new icons, Chinese interface) verified as described above; Steam Deck and other
  real machines welcome reports.

## Known issues

- the map editor edits single scenario maps (`.h4c`; multi-map campaign files are refused);
  editing event/trigger scripts (event points, conditions, actions) is not supported yet;
  built-in maps are read-only — use "Save as" to keep an editable copy in My Maps;
- the APK is debug-signed;
- an idle menu logs `watchdog: no frame presented` warnings (harmless);
- some text drawn by the original engine (e.g. the copyright line on the title screen) can
  still show encoding artefacts; the game's own text (mod data) is Chinese and reads fine.

## Building

Android SDK/NDK, CMake, Ninja and the upstream dependencies (see `platforms/`):

```sh
# the version is the VERSION file in the repository root (MAJOR.MINOR.PATCH)
cd platforms/android
./gradlew assembleRelease
```

Linux x86-64 (the Steam Deck / desktop target) uses the upstream flow: fetch the cross
dependencies with `platforms/deps.sh linux-x86_64`, build with `platforms/build.sh
linux-x86_64` and pack with `platforms/linux/package.sh` (result in
`.cache/outputs/linux-x86_64/dist/`). This build was configured in WSL (Ubuntu 22.04) with
clang-14 + lld-14 and the Debian 12 sysroot (`platforms/linux/sysroot.py`), built with Ninja
and packed by `platforms/linux/package.sh`.

The library sources are in `h4/`, the installer in `h4/src/install/`, the Chinese word list in
`h4/ui_text/zh.json`, the embedded fonts in `h4/fonts/` — see the upstream documentation.

## Feedback

- Bugs and ideas: [GitHub Issues](https://github.com/ababyq/ReHoMM4/issues);
- or add the author on QQ: **405434387**.

## Credits

- **evilHazzarD and every ReHoMM4 contributor** — the x86→C++ recompilation and the
  cross-platform runtime;
- **JTM-rootstorm / x86recomp** — the recompiler toolchain and runtime;
- **DarkRain** for the **东方卷轴** mod (英雄世界 / heroworld.gamerhome.com) — the Chinese
  content in this data package;
- the **Equilibris** team for EQmod 3.5;
- **HoMM4Deadware (LeoDeadware)** — the early Heroes IV port;
- **3DO / New World Computing** — the original game;
- SDL3, ffmpeg, DXVK, innoextract, Boost, zlib and the other open-source projects
  (`THIRD_PARTY_NOTICES.txt`, `licenses/`);
- **data integration and packaging**: the maintainer of this fork — the integration and mobile
  work only, the game and mod content belongs to the authors above.

## License

The code of this project is MIT-licensed (see `LICENSE`). The game data and the mod are
© their authors; this repository ships no game data.
