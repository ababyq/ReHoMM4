# ReHoMM4 for Android · Heroes of Might and Magic IV, recompiled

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

arm64 phones and tablets, Android 10+. One APK, no root.

## Screenshots

| Title menu | Settings (Chinese) |
| --- | --- |
| ![Title menu](docs/screenshots/title-menu.jpg) | ![Settings](docs/screenshots/settings-zh.jpg) |

| First-run installer (Chinese) | Launcher icon |
| --- | --- |
| ![Installer](docs/screenshots/installer-zh.jpg) | ![Icon](docs/screenshots/icon.jpg) |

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
  game folder, or **import a game data archive (.zip)**;
- **Chinese mod support**: 东方卷轴 (EQmod / Equilibris 3.5) loads directly — its
  `8bpp16.fon` Chinese font, a fixed-address mod arena and 60 mod hooks;
- **Settings panel** from the gear at the top right of the title menu: game language,
  interface language, scaling, sidebar, renderer, skip intro, trackpad mode, save sync,
  gamepad, folders;
- **In-app map editor**: the ✎ pencil at the top right of the title menu opens an HTML
  Canvas page (`editor/`, shipped in the APK assets, sharing the game's map folders):
  open the game's own scenarios or ones you saved, paint terrain and roads (underground
  level too), place, move, edit and erase objects (towns, mines, armies, heroes, treasures,
  monsters, ... picked by category from the 2360-model catalog, with owners), edit the
  scenario's rules (title, description, players and colours, teams, victory and loss
  conditions), undo/redo, two-finger zoom and pan, save to your maps, and pick the map
  under New game → Scenario in the game;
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
| Settings | gear at the top right of the title menu |
| Map editor | pencil (✎) at the top right of the title menu |
| Trackpad mode | in the settings: one finger moves the pointer, a tap clicks |

### 4. Multiplayer

Main menu → Multiplayer → **Direct TCP/IP**, enter the other side's IP address (same LAN or a
reachable network).

## Tested

- Lenovo Legion Y700 (Lenovo TB323FU), Snapdragon 8 Elite, Android 16: title menu, settings,
  installer, zip import and playing all work;
- Other arm64 Android 10+ devices should work as well — reports welcome.

## Known issues

- the map editor edits single scenario maps (`.h4c`; multi-map campaign files are refused);
  editing event/trigger scripts (event points, conditions, actions) is not supported yet;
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
