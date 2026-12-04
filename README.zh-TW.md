# ReHoMM4 手機版 · 英雄無敵 IV Android 重編譯移植

[简体中文](README.md) | [English](README.en.md) | **繁體中文**

![標題選單](docs/screenshots/title-menu.jpg)

> 本專案是 [evilHazzarD/ReHoMM4](https://github.com/evilHazzarD/ReHoMM4) 的 Android 手機
> 衍生版本。遊戲引擎的 x86→C++ 重編譯移植與跨平台執行環境來自上游專案與
> [x86recomp](https://github.com/JTM-rootstorm/x86recomp)，本倉庫只做了**手機端適配、
> 中文介面與遊戲資料整合**，並首先感謝原作者與模組作者的付出。
> 《英雄無敵 IV》（Heroes of Might and Magic IV，2002）版權歸 Ubisoft / 3DO /
> New World Computing 所有，本專案不附帶任何遊戲資料。

## 這是什麼

把 2002 年的《英雄無敵 IV：完全版》連同中文模組 **東方卷軸（EQmod / Equilibris 3.5）**
一起放到 Android 手機上**原生執行**——遊戲程式碼被重編譯成 C++，用 SDL3 + D3D/DXVK 渲染，
**不是模擬器**，沒有 JIT 與直譯器。

支援 arm64 Android 10+，單一 APK 安裝，無需 root。

## 截圖

| 標題選單 | 設定（中文） |
| --- | --- |
| ![標題選單](docs/screenshots/title-menu.jpg) | ![設定](docs/screenshots/settings-zh.jpg) |

| 首次安裝引導（中文） | 桌面圖示 |
| --- | --- |
| ![安裝器](docs/screenshots/installer-zh.jpg) | ![圖示](docs/screenshots/icon.jpg) |

## 感謝模組作者

本倉庫只是一個**整合與移植**：遊戲內容、中文劇情、地圖和平衡性都來自下面這些作者多年的
成果，沒有他們就沒有這個 Android 版。

- **東方卷軸**（1.3 – 1.4b）：作者 **DarkRain**，首發於
  [英雄世界 heroworld.gamerhome.com](http://heroworld.gamerhome.com)。本資料包的中文劇情、
  中文介面文本、中文地圖和字型都來自這個模組。
- **Equilibris**（EQmod 3.5）：由 **Delai** 與 Equilibris 團隊（EQ team）製作，
  資料見 [heroes3wog.net](https://heroes3wog.net) 等社群。本資料包的平衡性與新增內容來自它。
- **《英雄無敵 IV》原作**：3DO / New World Computing（2002），版權歸 Ubisoft 所有。

也特別感謝上游 [evilHazzarD/ReHoMM4](https://github.com/evilHazzarD/ReHoMM4) 與
[x86recomp](https://github.com/JTM-rootstorm/x86recomp) 的作者：沒有他們的重編譯移植，
這個 Android 版無從談起。

## 相對上游 v0.5.5 的改動

- **全中文介面**：遊戲內設定面板、首次安裝引導全部中文化，內嵌 Noto Sans SC 字型子集；
- **首次安裝引導**：支援 GOG 下載、GOG 安裝包、已有遊戲資料夾，或**直接匯入資料壓縮檔
  （.zip）**；
- **中文模組支援**：東方卷軸（EQmod / Equilibris 3.5）可直接載入——中文 `8bpp16.fon`
  字型、固定位址記憶體區、60 處模組 hook；
- **標題選單設定面板**：右上角齒輪開啟，可調遊戲語言 / 介面語言 / 縮放 / 側邊欄 /
  渲染器 / 跳過開場動畫 / 觸控板模式 / 同步存檔 / 遊戲手把 / 資料夾；
- **觸控板模式**：單指移動指標、輕點操作；
- **手機適配**：寬螢幕與異形螢幕佈局、觸控操作（雙指右鍵、雙指平移地圖）、Android 日誌
  權限、靜態建置（單一 APK，不需額外 so）、新圖示；
- **地圖編輯器調研**：`docs/map-editor.md` 記錄移植 `c_e_mod.exe` 的可行性與排期，尚未實作。

## 怎麼玩

### 1. 安裝

- 從 [Releases](https://github.com/ababyq/ReHoMM4/releases) 下載
  `reHoMM4-vX.Y.Z-android_arm64.apk`（或百度網盤，連結待補充）；
- 安裝時允許「未知來源」（APK 為 debug 簽章）。

### 2. 準備遊戲資料（約 1 GB，只需一次）

資料包（`reHoMM4-data-eqmod.zip`，約 1.04 GB，解壓後 1 GB）：

- **百度網盤**：連結待補充（提取碼見網盤分享頁）；
- 或自行用 GOG 版資料 + 東方卷軸模組製作 zip（詳見下文）。

拿到 zip 後任選一種方式安裝：

1. **匯入 zip（推薦）**：把資料包 `.zip` 放到手機任一目錄，首次啟動 →「**匯入資料壓縮檔
   （.zip）**」→ 選擇該 zip；
2. **已有遊戲資料夾**：「**使用已安裝的遊戲（選資料夾）**」；
3. **從 GOG 安裝**：「登入 GOG.com 並下載」或「從 GOG 安裝包安裝」。

安裝器會把資料放到 `Android/data/games.hazzard.heroes4/files/game`。

### 3. 操作

| 操作 | 手機 |
| --- | --- |
| 左鍵 | 單指輕點 |
| 右鍵 | 雙指輕點 |
| 移動地圖 | 雙指拖動 |
| 設定 | 標題選單右上角齒輪 |
| 觸控板模式 | 設定中開啟：單指移動指標、輕點點擊 |

### 4. 多人遊戲

主選單 → 多人遊戲 → **Direct TCP/IP**，輸入對方 IP（同一區域網路或可達網路）。

## 已測試

- 聯想拯救者 Y700（Lenovo TB323FU），驍龍 8 Elite，Android 16：標題選單、設定、安裝器、
  匯入資料包、進入遊戲均正常；
- 其他 arm64 Android 10+ 裝置理論上可用。

## 已知問題

- **地圖編輯器（c_e_mod.exe）尚未移植**；
- APK 為 debug 簽章；
- 選單靜止時日誌會出現 `watchdog: no frame presented` 警告（不影響遊玩）；
- 遊戲內由原版引擎自繪的少量文字（如版權資訊）仍可能有編碼顯示問題，模組正文中文正常。

## 建置

需要 Android SDK/NDK、CMake、Ninja 與上游依賴（見 `platforms/`）：

```sh
cd platforms/android
./gradlew assembleRelease
```

版本號在倉庫根目錄 `VERSION` 檔案；程式庫在 `h4/`，安裝器在 `h4/src/install/`，
中文詞表在 `h4/ui_text/zh.json`，內嵌字型在 `h4/fonts/`。

## 致謝

- **evilHazzarD 與 ReHoMM4 的所有貢獻者**——x86→C++ 重編譯移植與跨平台執行環境；
- **JTM-rootstorm / x86recomp**——重編譯工具鏈與執行環境；
- **DarkRain** 製作的 **東方卷軸** 模組（英雄世界 / heroworld.gamerhome.com）；
- **Equilibris** 團隊——EQmod 3.5 內容；
- **HoMM4Deadware（LeoDeadware）**——早期《英雄無敵 IV》移植；
- **3DO / New World Computing**——原作；
- SDL3、ffmpeg、DXVK、innoextract、Boost、zlib 等開源專案；
- **資料整合與打包**：本倉庫維護者——只做了資料整合與手機端適配，遊戲內容與模組內容
  均歸上述各位作者所有。

## 授權

本專案程式碼以 MIT 授權（見 `LICENSE`）。遊戲資料與模組內容版權歸各自作者所有，
本倉庫不包含遊戲資料。
