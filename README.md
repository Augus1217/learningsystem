# 學習系統

從國中段考一路用到學測的個人學習系統。Tauri 2 + Rust 後端 + 原生 HTML/CSS/JS 前端，資料完全存在本機。

## 功能

- **記事本**（原「錯題本」）：一個地方放兩種東西——
  - **錯題**：文字輸入或 `Ctrl+V` 貼上截圖；AI OCR 自動帶出題目／選項／答案；科目、考試名稱／日期、錯因、標籤、重要標記；選擇題與計算／填充題都支援。
  - **知識筆記**：學到的新東西（成語、公式、觀念）。欄位換成「主題／內容」「解釋／意思」「例句／補充」，不需要考試資訊與錯因。
  - 兩者共用科目、標籤、搜尋與篩選（可只看錯題／只看知識筆記）。貼上的圖片會先縮到長邊 1600px 再存，避免 `data.json` 被截圖撐大。
  - **選項是圖片的題目**（例如四個數線圖）：新增時勾「選項在圖片裡」，只標 A／B／C／D 不填選項文字；重做時原圖會顯示、選項只顯示字母。OCR 抓不到選項文字時也會自動幫你勾這個。
  - **題目本身有附圖**（幾何圖、表格）：照常貼圖即可，同一題可以放多張（題目圖＋選項圖都行）。重做時圖會顯示在題目下方、而且放大到 340px；任何縮圖點一下都能全螢幕看，按 Esc 或右上 ✕ 關閉。
- **重做測驗**：只挑錯題（知識筆記不會進複習池），開始前可以篩選（科目／標籤／只看今天到期／只看重要／錯 2 次以上）並指定**這次做幾題**或按「全部」；AI 判定答案（支援 `3/4` = `0.75` 這類等價寫法）。
  - **間隔重複**：答對會把「下次複習日」往後推（1→3→7→14→30→60 天），答錯明天再來；連續答對 3 次淡出。
  - **鍵盤操作**：`1`–`4` 選選項、`Enter` 送出／下一題、`N` 下一題。
- **今天（v2 首頁）**：一打開就看到段考／會考學測大字倒數、「今天到期 N 題」「今天任務完成 x/y」與快速連結；其他頁面頂部只留一行倒數，點一下回今天。
- **行事曆**：左邊月曆、右邊當天內容（寬度夠時並排，月曆會固定住）。每天有「今天要讀的」任務清單（Enter 新增、勾選完成、顯示 `2/3` 進度）與「筆記（實際讀了什麼）」自由書寫，600ms 自動儲存。段考、會考／學測的倒數在「今天」頁（支援多天）。
- **進度看板**：每個主科一塊，每塊有數條「進度條」（預設學校進度／作業進度／複習進度，可自己新增、改名）。格子裡的文字由你預先填好（可一次貼多行，例如把目錄整段貼進來），之後**點格子就勾起來，不用照順序**；每條進度條有自己的完成比例與 `3/12`，勾的時候會記下日期。（v2 另外把格子做成可管理項目：每格按**右鍵**可改名／複製／上移／下移／刪除，也能直接拖曳排序。）
  - **同步新增**（預設開）：在學校進度新增一個單元時，作業／複習進度會一起排進同名格子——「老師教到哪，作業就寫到哪、複習到哪」。不需要時可關掉。
  - **子進度**：任何一條進度條都可以再切出「子進度」（例：作業進度 → 習作、講義）。子進度是一行（名稱＋進度條＋`0/2`），點開才看到它自己的格子；母進度的進度條會把子進度一起算進去。子進度之間**不互相同步**（習作和講義是不同東西）。
  - **資料夾（像檔案總管）**：每個科目都有「＋ 新增資料夾」，可以先建立空資料夾（例：第一冊），再從資料夾標頭的「＋ 進度條」放東西進去。資料夾可**改名**、**刪除**（刪除時會連同裡面的進度條，會先確認並顯示數量）、可折疊。要把既有的進度條搬進資料夾，直接**拖曳進度條的標題列**到資料夾上（拖回最上面的未分組區就搬出來），拖曳中目標會用虛線框標示。
  - **落後提醒（由你指定對應）**：作業／複習進度的標頭有「**對應 →**」下拉，自己選要跟哪一條進度比（通常是學校進度）；沒選就不比較。首頁「今天」只列出你設定過的關係，例：`數學　複習進度（對應 學校進度）：2-2 分式的加減、2-3 分式的乘除`。單元名稱對得上就逐格指名，對不上則標示「（以數量估算）」。
- **會考／學測預估**：依年級自動判斷（國中→會考、高中→學測）。會考用「5 月第三個六、日」；學測用「1 月第三個五、六、日」，若離農曆春節太近就往前一週。欄位留空即自動使用預設，也可手動覆蓋；預估日期僅供參考，實際以官方公告為準。
- **自動升年級與段考祝賀**：以 9 月為學年度界線，跨學年度自動升年級（國一→…→高三；國中↔高中時自動切換會考／學測預設）。段考最後一天過後 30 天內第一次啟動，會跳出「段考結束了」祝賀，接著引導輸入下一次段考日期；祝賀只跳一次，考完超過 30 天就不再打擾。
- **課本弱點（暫時隱藏）**：程式、資料與 AI 設定都保留，但選單與頁面已從介面移除（2026-11-25 使用者要求「先暫時移除，現在加入太雜」）。要恢復：把 `src/index.html` 裡 `課本弱點` 那兩段註解拿掉、`src/app.js` 的 `AI_TASKS` 兩個 `hidden: true` 刪掉即可。原本的行為如下：
  - **直接送整本 PDF（Gemini 預設）**：把 PDF 當附件交給模型，用文字指定只看哪幾頁；最快、也讀得到圖表與掃描頁。上限 18 MB（Gemini 官方 50 MB／1000 頁，這裡留安全邊際）。
  - **頁面影像**：用 `pdftoppm` 把指定頁轉成 JPEG 餵給模型，任何視覺模型（Gemma、GLM、`qwen3.5:9b`）都能用；一次最多 12 頁。
  - **純文字**：只送 `pdftotext` 抽出的文字，最省 token，但看不到圖表。
  - 相容性註記：Gemini 的 OpenAI 相容端點實測**接受** `image_url` + `data:application/pdf;base64`；NVIDIA NIM 同一個位置則回 422（只吃 text＋image），所以在 NIM 上請用「頁面影像」。
- **AI 設定**：本地 Ollama（0.8b／2b／4b／9b）與外部 OpenAI-compatible（NVIDIA NIM GLM 5.3 Flash）；OCR／答案比對／弱點分析／出題可各自指定模型；多把 API Key 會自動輪替。
- **錯題分佈**（進度頁下方）：依科目、依錯因的長條圖，以及「最常錯的題目」前 5 名。
- **快捷鍵**：任何頁面 `Ctrl+N` 新增記事；在任何頁面 `Ctrl+V` 貼上截圖會直接開新記事並帶入圖片。
- **首次啟動引導**：吉祥物「小習」問好、介紹 App、詢問年級、下一次段考與會考／學測日期（都可跳過；可加多天）。之後可在設定頁修改。
- **本機儲存＋備份**：側邊欄「匯出備份／匯入還原」使用原生檔案選擇器。匯出檔是有版本標記的信封格式（`kind`／`format`／`exported_at`／來源裝置），含 AI 供應商設定但**不含 API Key**；匯入前會先顯示摘要（筆數、來源、警告）再確認，覆蓋前自動把舊資料存進 `backups/`（保留最近 10 份）。每天第一次存檔也會自動留一份備份。
- **內容包（v2）**：純資料的進度包，可在「設定 → 內容包」匯入，或在「插件」頁從 registry 一鍵套用。同名合併、已勾的格子不會被改，可以重複套用（老師加範圍就再套一次）。範例：`content-packs/八上三段-數學.json`。
- **插件頁（v2）**：側邊欄「插件」列出所有已安裝插件（含停用的），可啟用／停用／移除；下方可讀 registry、一鍵安裝程式插件或套用內容包。預設讀 [learningsystem-plugins](https://github.com/Augus1217/learningsystem-plugins) 的 registry；讀不到時用 App 內建的本機備援。
- **搬遷到其他裝置**：見下方「資料位置」——支援可攜模式與自訂資料夾，整個資料夾複製就能帶走。

## 介面規則

前端只有一套設計 token，定義在 `src/style.css` 最上面；新增畫面時沿用既有 class，不要另外發明字級或顏色。

- **字級**：12（說明、徽章、計數）／13（控制項、按鈕）／14（正文）／15（卡片標題）／18（區塊標題）／22（頁面標題）；數字另有 30（統計）與 44（倒數）。
- **間距**：4／8／12／16／20／24／32。
- **圓角**：6（徽章）／9（輸入框、按鈕）／14（卡片）／999（進度條）。
- **顏色**：介面只用品牌 indigo、中性 slate、語意色（成功／警告／危險）。科目色只出現在科目徽章與卡片左緣，不用在按鈕或整片背景。
- **按鈕**：一般 34px、小 28px；和輸入框同一排時用 34px，避免高低不齊。同一排按鈕大小一致。
- **排列**：頁面標題在左、動作在右；卡片標題在左、動作在右；工具列（`.filters`）裡的控制項同高、間距 8px。
- **版面**：今天頁是三欄儀表板；記事本在寬螢幕排成兩欄卡片流；進度頁科目卡與設定頁卡片在寬螢幕排成兩欄。
- **動態**：頁面切換用 View Transitions 的 fade-through（不支援時改成卡片依序進場）；按鈕／卡片 hover、勾選、進度條、日曆、modal／toast 都有動畫。只動 `transform` 與 `opacity`；`prefers-reduced-motion` 是分項關閉，不用全域 `animation: none`。

## 開發環境

Ubuntu／Debian 為例：

```bash
sudo apt install -y \
  libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev \
  poppler-utils
cargo install tauri-cli --version "^2"
```

- Rust 1.77+
- Node.js 非必要（前端是原生 JS，不需要 bundler）
- Ollama 可選（本地模型）
- `poppler-utils` 提供 `pdftotext`，課本 PDF 匯入需要

## 執行

```bash
./run-debug.sh
```

或手動：

```bash
cargo tauri build --debug --no-bundle
./src-tauri/target/debug/learningsystem
```

> 注意：不要直接執行 `cargo tauri dev` 編出來的執行檔。dev 版需要 CLI 內建的 dev server（127.0.0.1:1430），直接跑會顯示 `Connection refused`。

### 給 Electron 使用者的對照

| Electron | 這個專案 |
|---|---|
| `npm start` / `electron .` | `cargo tauri dev`（或 `npm start`） |
| `npm run build` + electron-builder | `cargo tauri build`（或 `npm run build`） |
| 直接跑打包後的執行檔 | `npm run debug`（debug 版，可獨立執行） |
| `npm test` | `npm test`（底層是 `cargo test --lib`） |

這個專案不需要 `npm install`：前端是原生 HTML/CSS/JS，沒有 npm 依賴；`package.json` 只是把常用指令包成 npm scripts。

## 瀏覽器預覽（開發用）

前端是純 HTML/CSS/JS，可以不用啟動 Tauri，直接用瀏覽器預覽：

```bash
python3 -m http.server 8765 --bind 127.0.0.1 -d src
```

打開 `http://127.0.0.1:8765/index.html`。沒有 Tauri 時，`src/preview-mock.js` 會提供假資料，讓所有畫面可操作；加上 `?skipOnboarding=1` 可跳過首次引導。桌面版不會載入這份假資料。

## 測試

```bash
cd src-tauri
cargo test --lib
```

會考／學測日期規則（Node）：

```bash
node --test tests/exam_dates.test.mjs
```

目前涵蓋：資料結構序列化、舊資料向後相容、AI JSON 解析、日期換算、文字截斷、多 Key 選擇、會考／學測預設日期推算與自動升年級（Node 14 項）；以及資料夾解析、備份輪替、每日備份、匯出不含金鑰、匯入驗證與跨裝置還原、PDF 頁數對齊、base64、PDF 轉頁面影像、上課紀錄欄位相容、陽中課表解析（Rust 41 項）。另外有一個需要網路的 `#[ignore]` 測試會真的連學校網站抓課表：

```bash
cd src-tauri && cargo test --lib -- --ignored fetch_real_timetable
```

## 打包

```bash
./build.sh
```

產物在：

- `src-tauri/target/release/bundle/deb/*.deb`
- `src-tauri/target/release/bundle/appimage/*.AppImage`

> AppImage 打包可能需要 `libfuse2` 或網路下載 linuxdeploy；若失敗，可先只產 `.deb`。

## 資料位置

解析順序（越前面越優先）：

1. 環境變數 `LEARNINGSYSTEM_HOME`：自訂資料夾，資料與 AI 設定都放這裡
2. **可攜模式**：執行檔旁邊有 `portable.txt`（或 `data/` 資料夾）→ 資料存到 `<執行檔目錄>/data`
3. 平台預設：

| 平台 | 資料 | AI 設定（含 API Key） |
|---|---|---|
| Linux | `~/.local/share/learningsystem/data.json`（尊重 `XDG_DATA_HOME`） | `~/.config/learningsystem/ai_settings.json`（權限 600） |
| macOS | `~/Library/Application Support/learningsystem/data.json` | 同左 |
| Windows | `%APPDATA%\learningsystem\data.json` | 同左 |

可攜模式下 AI 設定會跟資料放同一個資料夾，整個資料夾複製到另一台電腦就能直接接著用。

其他檔案：

| 內容 | 路徑 |
|---|---|
| 自動備份 | `<資料夾>/backups/data-YYYYMMDD-HHMMSS.json`（保留最近 10 份） |
| 匯入前備份 | `<資料夾>/data.json.bak` 與 `backups/` 各一份 |
| 課本 PDF 副本 | `<資料夾>/pdfs/<課本id>.pdf`（刪除課本時一併刪除） |

設定頁最下方「資料位置與搬遷」會顯示目前路徑、檔案大小、筆數與備份份數。

```bash
# 臨時換一個資料夾啟動（例如測試或放在同步資料夾）
LEARNINGSYSTEM_HOME="$HOME/Nextcloud/learningsystem" ./src-tauri/target/debug/learningsystem
```

## AI 設定

1. **本地 Ollama**：設定 →「一鍵設定本地 Ollama」，會自動偵測已安裝模型。
2. **Google Gemini（免費額度）**：設定 →「Gemini 免費預設」，貼上 Key（多把用逗號分隔）。
   - Base URL：`https://generativelanguage.googleapis.com/v1beta/openai`（Gemini 的 OpenAI 相容端點，沿用同一套呼叫）
   - 預設模型與任務分配（依 AI Studio 顯示的免費額度）：

     | 模型 | 免費額度（參考） | 用在哪 |
     |---|---|---|
     | `gemini-3.5-flash-lite` | 15 RPM／250K TPM／500 RPD | OCR、答案比對、出題（量最大） |
     | `gemini-3.8-flash` | 5 RPM／250K TPM／20 RPD | 弱點分析（一天 20 次，用完可在任務指派改回 lite） |
     | `gemini-3.1-flash-lite` | 15 RPM／250K TPM／500 RPD | 備援 |
     | `gemma-4-31b-it` | 30 RPM／16K TPM／14.4K RPD | 大量短題批改（context 只有 16K，不適合課本頁） |

   - 支援看圖與頁面影像；PDF 位元組這個端點同樣不收，課本請用「頁面影像」模式。
3. **NVIDIA NIM**：設定 →「NVIDIA NIM 預設」，貼上 Key（多把用逗號分隔）。
   - Base URL：`https://integrate.api.nvidia.com/v1`
   - Model：`z-ai/glm-5.3-flash`
4. **任務指派**：OCR／答案比對／弱點分析／出題可分開選供應商與模型。
5. **多 Key 輪替**：遇到 429／401／402／403 會自動換下一把；其他錯誤不會白換。

建議：OCR／答案比對用較小的 `gemini-3.5-flash-lite` 或 `qwen3.5:4b`（快），弱點分析／出題用 `gemini-3.8-flash`、`qwen3.5:9b` 或 GLM 5.3 Flash（較聰明）。

## 已知限制

- 課本 PDF 需要 `pdftotext`／`pdfinfo`／`pdftoppm`（Linux `poppler-utils`、macOS `brew install poppler`、Windows 需自行安裝並加入 PATH），找不到時會提示各平台安裝方式。掃描檔可用（走頁面影像模式），但沒有文字層時無法用純文字模式。
- 題目圖片以 data URI 存在 JSON 內（貼上時已縮圖壓縮）；累積上千張仍會讓 `data.json` 變大，匯出／匯入也會跟著慢。
- 考前瀏覽的進階挑題方式尚未實作。
- 尚未產出正式發行版（AppImage／.deb 需執行 `build.sh`）。程式碼已跨平台（資料路徑、時間、路徑分隔都走平台判斷），但只在 Linux 實測過。

## 專案結構

```
src/                      前端（index.html / style.css / app.js）
src-tauri/src/models.rs   資料結構（科目、記事／錯題、日記、上課紀錄、課本、弱點、練習）
src-tauri/src/storage.rs  本機儲存、原子寫入、自動備份、匯出／匯入（跨平台資料夾）
src-tauri/src/timeutil.rs 時間工具（ISO 字串、備份檔時間戳，不依賴 chrono）
src-tauri/src/ai.rs       AI 供應商與任務設定
src-tauri/src/ai_client.rs OpenAI-compatible 呼叫、多 Key 輪替、JSON 解析
src-tauri/src/commands.rs Tauri 命令（錯題、日記、課本、弱點、出題）
src-tauri/src/lib.rs      命令註冊與 App 建構
規格表.md                 需求規格（專案根目錄）
```
