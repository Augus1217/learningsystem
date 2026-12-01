// commands.rs — 前端可透過 invoke 呼叫的 Tauri 命令。
// 所有會改動資料的命令都會即時儲存到本機。

use crate::ai::{AiSettings, AiTask};
use crate::ai_client;
use crate::models::{
    AppData, DrillQuestion, ErrorCause, Question, QuestionType, Subject, Tag, Textbook,
    TextbookPage, Timetable, TimetableSlot, WeaknessReport,
};
use crate::storage;
use tauri_plugin_dialog::DialogExt;

// ---------- 資料載入 / 儲存 ----------

#[tauri::command]
pub fn get_data() -> Result<AppData, String> {
    storage::load()
}

#[tauri::command]
pub fn save_data(data: AppData) -> Result<(), String> {
    storage::save(&data)
}

#[tauri::command]
pub fn export_data(path: String) -> Result<(), String> {
    storage::export_to(&path)
}

/// 讀取使用者選取的文字檔（內容包用）；上限 2 MB。
#[tauri::command]
pub fn read_text_file(path: String) -> Result<String, String> {
    let meta = std::fs::metadata(&path).map_err(|e| format!("讀取檔案失敗: {e}"))?;
    if meta.len() > 2 * 1024 * 1024 {
        return Err("檔案太大（內容包上限 2 MB）".to_string());
    }
    std::fs::read_to_string(&path).map_err(|e| format!("讀取檔案失敗: {e}"))
}

/// v2：匯出時一併帶上插件 storage（前端從 localStorage 收集）。
#[tauri::command]
pub fn export_data_with_plugins(
    path: String,
    plugins: Option<serde_json::Value>,
) -> Result<(), String> {
    storage::export_to_with_plugins(&path, plugins)
}

/// 匯入前先看內容（不動資料），讓使用者確認要覆蓋什麼。
#[tauri::command]
pub fn preview_import(path: String) -> Result<storage::ImportPreview, String> {
    storage::preview_import(&path)
}

/// 匯入資料；回傳摘要（含覆蓋前的備份檔位置）。
#[tauri::command]
pub fn import_data(path: String) -> Result<storage::ImportSummary, String> {
    storage::import_from(&path)
}

#[tauri::command]
pub fn current_data_path() -> Result<String, String> {
    storage::current_data_path()
}

/// 資料位置與健康狀態（設定頁顯示）。
#[tauri::command]
pub fn storage_info() -> Result<storage::StorageInfo, String> {
    storage::storage_info()
}

// ---------- 錯題 ----------

#[tauri::command]
pub fn add_question(mut q: Question) -> Result<AppData, String> {
    if q.id.is_empty() {
        q.id = uuid::Uuid::new_v4().to_string();
    }
    let now = chrono_now();
    q.created_at = now.clone();
    q.updated_at = now;
    let mut data = storage::load()?;
    data.questions.push(q);
    storage::save(&data)?;
    Ok(data)
}

#[tauri::command]
pub fn update_question(q: Question) -> Result<AppData, String> {
    let mut data = storage::load()?;
    if let Some(existing) = data.questions.iter_mut().find(|x| x.id == q.id) {
        let created_at = existing.created_at.clone();
        let mut updated = q;
        updated.created_at = created_at;
        updated.updated_at = chrono_now();
        *existing = updated;
    } else {
        return Err("找不到該錯題".to_string());
    }
    storage::save(&data)?;
    Ok(data)
}

#[tauri::command]
pub fn delete_question(id: String) -> Result<AppData, String> {
    let mut data = storage::load()?;
    data.questions.retain(|q| q.id != id);
    storage::save(&data)?;
    Ok(data)
}

// ---------- 科目 / 錯因 / 標籤 ----------

#[tauri::command]
pub fn add_subject(name: String) -> Result<AppData, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("科目名稱不能空白".to_string());
    }
    let mut data = storage::load()?;
    if data.subjects.iter().any(|s| s.name == name) {
        return Err(format!("已經有「{name}」這個科目了"));
    }
    let order = data.subjects.len() as i32;
    data.subjects.push(Subject {
        id: uuid::Uuid::new_v4().to_string(),
        name,
        color: None,
        sort_order: order,
    });
    storage::save(&data)?;
    Ok(data)
}

/// 科目改名（只改名稱，不動任何關聯）。
#[tauri::command]
pub fn update_subject(id: String, name: String) -> Result<AppData, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("科目名稱不能空白".to_string());
    }
    let mut data = storage::load()?;
    if data.subjects.iter().any(|s| s.id != id && s.name == name) {
        return Err(format!("已經有「{name}」這個科目了"));
    }
    let subj = data
        .subjects
        .iter_mut()
        .find(|s| s.id == id)
        .ok_or_else(|| "找不到科目".to_string())?;
    subj.name = name;
    storage::save(&data)?;
    Ok(data)
}

/// 刪除科目。還有資料引用時拒絕，避免錯題／上課紀錄變成孤兒。
#[tauri::command]
pub fn delete_subject(id: String) -> Result<AppData, String> {
    let mut data = storage::load()?;
    let questions = data.questions.iter().filter(|q| q.subject_id == id).count();
    let logs = data.class_logs.iter().filter(|l| l.subject_id == id).count();
    let textbooks = data.textbooks.iter().filter(|t| t.subject_id == id).count();
    let drills = data.drills.iter().filter(|d| d.subject_id == id).count();
    let reports = data
        .weakness_reports
        .iter()
        .filter(|w| w.subject_id == id)
        .count();
    let total = questions + logs + textbooks + drills + reports;
    if total > 0 {
        return Err(format!(
            "這個科目還有資料（錯題 {questions}、上課紀錄 {logs}、課本 {textbooks}、練習 {drills}、弱點 {reports}），請先刪除那些資料或改到別的科目。"
        ));
    }
    let before = data.subjects.len();
    data.subjects.retain(|s| s.id != id);
    if data.subjects.len() == before {
        return Err("找不到科目".to_string());
    }
    storage::save(&data)?;
    Ok(data)
}

#[tauri::command]
pub fn add_error_cause(name: String) -> Result<AppData, String> {
    let mut data = storage::load()?;
    data.error_causes.push(ErrorCause {
        id: uuid::Uuid::new_v4().to_string(),
        name,
        color: None,
    });
    storage::save(&data)?;
    Ok(data)
}

#[tauri::command]
pub fn add_tag(name: String, parent_id: Option<String>) -> Result<AppData, String> {
    let mut data = storage::load()?;
    data.tags.push(Tag {
        id: uuid::Uuid::new_v4().to_string(),
        name,
        parent_id,
        color: None,
    });
    storage::save(&data)?;
    Ok(data)
}

// ---------- AI 設定 ----------

#[tauri::command]
pub fn get_ai_settings() -> Result<AiSettings, String> {
    crate::ai::load_settings()
}

#[tauri::command]
pub fn save_ai_settings(settings: AiSettings) -> Result<(), String> {
    crate::ai::save_settings(&settings)
}

/// 偵測 Ollama 上可用的模型（OpenAI-compatible `/v1/models`）。
#[tauri::command]
pub async fn list_ollama_models(base_url: String) -> Result<Vec<String>, String> {
    let url = format!("{}/models", base_url.trim_end_matches('/'));
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("建立 HTTP client 失敗: {e}"))?;
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("無法連線 Ollama（{url}）: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Ollama 回應 status {}", resp.status()));
    }
    let v: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("解析模型清單失敗: {e}"))?;
    let mut ids: Vec<String> = v
        .get("data")
        .and_then(|d| d.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|m| m.get("id").and_then(|x| x.as_str()).map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();
    ids.sort();
    if ids.is_empty() {
        return Err("Ollama 沒有回傳任何模型".to_string());
    }
    Ok(ids)
}

// ---------- AI 任務 ----------

/// OCR：把一張圖片（base64 data URI）送 AI 辨識題目。
#[tauri::command]
pub async fn ocr_image(
    settings: AiSettings,
    image: String,
) -> Result<ai_client::AiResult, String> {
    let (system, user) = ai_client::ocr_prompt();
    ai_client::run_task(&settings, AiTask::Ocr, system, &user, &[image]).await
}

/// 比對答案：AI 判定使用者答案是否與正確答案等價。
#[tauri::command]
pub async fn grade_answer(
    settings: AiSettings,
    question: String,
    correct: String,
    mine: String,
    images: Option<Vec<String>>,
) -> Result<ai_client::AiResult, String> {
    let (system, mut user) = ai_client::grade_prompt(&correct, &mine, &question);
    let imgs = images.unwrap_or_default();
    if !imgs.is_empty() {
        // 題目有附圖時，讓模型一併看圖再判定（幾何、圖表題很需要）
        user.push_str("\n\n（題目附有圖片，請一併參考圖片內容再判定。）");
    }
    ai_client::run_task(&settings, AiTask::Grade, system, &user, &imgs).await
}

// ---------- 課本 / 弱點分析 / 出題 ----------

/// 開啟系統檔案選擇器，回傳選到的 PDF 路徑。
#[tauri::command]
pub async fn pick_pdf(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let file = app
        .dialog()
        .file()
        .add_filter("PDF", &["pdf"])
        .blocking_pick_file();
    match file {
        Some(f) => {
            let path = f.into_path().map_err(|e| format!("{e:?}"))?;
            Ok(Some(path.to_string_lossy().to_string()))
        }
        None => Ok(None),
    }
}

/// 選擇備份要存到哪裡。
#[tauri::command]
pub async fn pick_save_json(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let file = app
        .dialog()
        .file()
        .add_filter("JSON", &["json"])
        .set_file_name("learningsystem-backup.json")
        .blocking_save_file();
    match file {
        Some(f) => {
            let path = f.into_path().map_err(|e| format!("{e:?}"))?;
            Ok(Some(path.to_string_lossy().to_string()))
        }
        None => Ok(None),
    }
}

/// 選擇要匯入的備份檔。
#[tauri::command]
pub async fn pick_open_json(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let file = app
        .dialog()
        .file()
        .add_filter("JSON", &["json"])
        .blocking_pick_file();
    match file {
        Some(f) => {
            let path = f.into_path().map_err(|e| format!("{e:?}"))?;
            Ok(Some(path.to_string_lossy().to_string()))
        }
        None => Ok(None),
    }
}

/// 用 pdftotext 抽取 PDF 每頁文字（不引入額外 Rust 依賴）。
fn extract_pdf_pages(path: &str) -> Result<Vec<TextbookPage>, String> {
    let output = std::process::Command::new("pdftotext")
        .args(["-layout", "-enc", "UTF-8", path, "-"])
        .output()
        .map_err(|e| {
            format!(
                "找不到 pdftotext（PDF 文字抽取工具）：{e}\n\
                 Linux：sudo apt install poppler-utils\n\
                 macOS：brew install poppler\n\
                 Windows：安裝 poppler 後把 bin 資料夾加進 PATH"
            )
        })?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!("PDF 解析失敗: {err}"));
    }
    let text = String::from_utf8_lossy(&output.stdout);
    // pdftotext 每頁後面會補一個 form feed，結尾常多一個空字串；
    // 只移除「結尾」的空頁，保留中間的空白頁，頁數才正確。
    let mut raw_pages: Vec<&str> = text.split('\u{0C}').collect();
    if raw_pages.last().map(|p| p.trim().is_empty()).unwrap_or(false) {
        raw_pages.pop();
    }
    let pages: Vec<TextbookPage> = raw_pages
        .iter()
        .enumerate()
        .map(|(i, t)| TextbookPage {
            page_no: (i + 1) as i32,
            text: t.trim().to_string(),
        })
        .collect();
    if pages.iter().all(|p| p.text.is_empty()) {
        return Err("PDF 沒有可抽取的文字（可能是掃描檔）".to_string());
    }
    Ok(pages)
}

#[tauri::command]
pub fn import_textbook(
    path: String,
    subject_id: String,
    title: String,
) -> Result<AppData, String> {
    // 頁數以 PDF 本身為準（掃描檔的文字層可能是空的，但頁面照樣可以轉圖給模型看）
    let page_count = pdf_page_count(&path)?;
    if page_count <= 0 {
        return Err("這份 PDF 沒有頁面（或無法解析）".to_string());
    }
    // 文字層是加分項：抽不到不算失敗（掃描檔就走頁面影像模式）
    let raw_pages = extract_pdf_pages(&path).unwrap_or_default();
    let pages = normalize_pages(raw_pages, page_count);

    let id = uuid::Uuid::new_v4().to_string();
    // 把 PDF 複製進資料夾：原檔被移動、換電腦都還能用
    let pdf_file = match storage::pdf_dir() {
        Ok(dir) => {
            let dest = dir.join(format!("{id}.pdf"));
            match std::fs::copy(&path, &dest) {
                Ok(_) => dest.to_string_lossy().to_string(),
                Err(_) => String::new(),
            }
        }
        Err(_) => String::new(),
    };

    let mut data = storage::load()?;
    data.textbooks.push(Textbook {
        id,
        subject_id,
        title,
        source_path: path,
        pdf_file,
        page_count,
        pages,
        imported_at: chrono_now(),
    });
    storage::save(&data)?;
    Ok(data)
}

#[tauri::command]
pub fn delete_textbook(id: String) -> Result<AppData, String> {
    let mut data = storage::load()?;
    if let Some(tb) = data.textbooks.iter().find(|t| t.id == id) {
        if !tb.pdf_file.is_empty() {
            let _ = std::fs::remove_file(&tb.pdf_file);
        }
    }
    data.textbooks.retain(|t| t.id != id);
    storage::save(&data)?;
    Ok(data)
}

/// 用 pdfinfo 取得頁數（沒有 pdfinfo 時回傳 Err，呼叫端再退回文字頁數）。
fn pdf_page_count(path: &str) -> Result<i32, String> {
    let output = std::process::Command::new("pdfinfo")
        .arg(path)
        .output()
        .map_err(|e| {
            format!(
                "找不到 pdfinfo（PDF 工具）：{e}\n\
                 Linux：sudo apt install poppler-utils\n\
                 macOS：brew install poppler\n\
                 Windows：安裝 poppler 後把 bin 資料夾加進 PATH"
            )
        })?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!("無法讀取這份 PDF：{err}"));
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let pages = text
        .lines()
        .find_map(|l| l.strip_prefix("Pages:"))
        .and_then(|v| v.trim().parse::<i32>().ok());
    match pages {
        Some(n) if n > 0 => Ok(n),
        _ => Err("這份 PDF 沒有頁面（或無法解析）".to_string()),
    }
}

/// 把抽到的文字頁對齊成 1..=page_count，缺的補空白頁。
fn normalize_pages(raw: Vec<TextbookPage>, page_count: i32) -> Vec<TextbookPage> {
    let mut out = Vec::with_capacity(page_count.max(0) as usize);
    for n in 1..=page_count {
        let text = raw
            .iter()
            .find(|p| p.page_no == n)
            .map(|p| p.text.clone())
            .unwrap_or_default();
        out.push(TextbookPage { page_no: n, text });
    }
    out
}

/// 一次分析最多讀幾頁（頁面影像很吃 token 與上傳量）。
const MAX_PAGES_PER_ANALYSIS: i32 = 12;

/// 直接把整本 PDF 送上傳時的大小上限（base64 會再放大約 1/3）。
/// Gemini API 官方上限是 50 MB／1000 頁，這裡留安全邊際。
const MAX_PDF_DIRECT_BYTES: u64 = 18 * 1024 * 1024;

/// 課本 PDF 的實際檔案：優先用資料夾內的副本，沒有才退回原始路徑。
fn textbook_pdf_path(tb: &Textbook) -> Result<std::path::PathBuf, String> {
    for p in [&tb.pdf_file, &tb.source_path] {
        if !p.is_empty() && std::path::Path::new(p).exists() {
            return Ok(std::path::PathBuf::from(p));
        }
    }
    Err("找不到課本 PDF 檔（可能被移動或刪除了）。請重新匯入，或把「閱讀方式」改成純文字。"
        .to_string())
}

/// 把指定頁範圍轉成 JPEG data URI（給具備視覺能力的模型讀，含圖表）。
/// 回傳 (圖片, 實際起始頁, 實際結束頁)。
fn render_pdf_page_images(
    tb: &Textbook,
    page_from: i32,
    page_to: i32,
) -> Result<(Vec<String>, i32, i32), String> {
    render_pdf_page_images_in(tb, page_from, page_to, &storage::tmp_dir()?)
}

fn render_pdf_page_images_in(
    tb: &Textbook,
    page_from: i32,
    page_to: i32,
    tmp_base: &std::path::Path,
) -> Result<(Vec<String>, i32, i32), String> {
    let pdf = textbook_pdf_path(tb)?;
    let from = page_from.max(1).min(tb.page_count.max(1));
    let last = page_to.max(from).min(tb.page_count.max(1));
    let to = last.min(from + MAX_PAGES_PER_ANALYSIS - 1);

    let dir = tmp_base.join(format!("render-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).map_err(|e| format!("無法建立暫存資料夾: {e}"))?;

    let output = std::process::Command::new("pdftoppm")
        .args(["-jpeg", "-r", "120", "-f"])
        .arg(from.to_string())
        .arg("-l")
        .arg(to.to_string())
        .arg(&pdf)
        .arg(dir.join("page"))
        .output()
        .map_err(|e| {
            format!(
                "找不到 pdftoppm（PDF 轉圖工具）：{e}\n\
                 Linux：sudo apt install poppler-utils\n\
                 macOS：brew install poppler\n\
                 Windows：安裝 poppler 後把 bin 資料夾加進 PATH"
            )
        })?;

    if !output.status.success() {
        let _ = std::fs::remove_dir_all(&dir);
        return Err(format!(
            "PDF 轉成頁面圖片失敗：{}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }

    let mut files: Vec<std::path::PathBuf> = std::fs::read_dir(&dir)
        .map_err(|e| format!("讀取暫存資料夾失敗: {e}"))?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| {
            p.extension()
                .map(|x| x.eq_ignore_ascii_case("jpg") || x.eq_ignore_ascii_case("jpeg"))
                .unwrap_or(false)
        })
        .collect();
    files.sort();

    let mut images = Vec::with_capacity(files.len());
    for f in &files {
        let bytes = std::fs::read(f).map_err(|e| format!("讀取頁面圖片失敗: {e}"))?;
        images.push(format!("data:image/jpeg;base64,{}", base64_encode(&bytes)));
    }
    let _ = std::fs::remove_dir_all(&dir);

    if images.is_empty() {
        return Err("PDF 轉圖後沒有任何頁面（可能是受保護的 PDF）".to_string());
    }
    Ok((images, from, to))
}

/// 把整本 PDF 變成 data URI。
/// Gemini 的 OpenAI 相容端點接受 `image_url` + `data:application/pdf;base64,…`（已實測可讀頁面內容），
/// 所以不需要另外走原生 generateContent。
fn pdf_data_uri(tb: &Textbook) -> Result<String, String> {
    let path = textbook_pdf_path(tb)?;
    let size = std::fs::metadata(&path)
        .map_err(|e| format!("讀取 PDF 檔案資訊失敗: {e}"))?
        .len();
    if size > MAX_PDF_DIRECT_BYTES {
        return Err(format!(
            "這份 PDF 有 {:.1} MB，超過直接上傳的安全上限（{} MB）。請改用「頁面影像」（只送指定頁）或「純文字」。",
            size as f64 / 1024.0 / 1024.0,
            MAX_PDF_DIRECT_BYTES / 1024 / 1024
        ));
    }
    let bytes = std::fs::read(&path).map_err(|e| format!("讀取 PDF 失敗: {e}"))?;
    Ok(format!("data:application/pdf;base64,{}", base64_encode(&bytes)))
}

/// 極簡 base64 編碼（避免為了一個函式新增相依）。
fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((bytes.len() + 2) / 3 * 4);
    for chunk in bytes.chunks(3) {
        let b = [
            chunk[0],
            *chunk.get(1).unwrap_or(&0),
            *chunk.get(2).unwrap_or(&0),
        ];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 63) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

fn truncate_chars(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max).collect();
        out.push_str("\n…（內容過長，已截斷）");
        out
    }
}

/// 結合錯題與課本頁範圍，請 AI 分析弱點。
/// `mode`：`pages`（預設，把頁面轉成圖片，看得到圖表）或 `text`（只送抽取的文字）。
#[tauri::command]
pub async fn analyze_weakness(
    settings: AiSettings,
    subject_id: String,
    textbook_id: String,
    page_from: i32,
    page_to: i32,
    mode: Option<String>,
) -> Result<AppData, String> {
    let data = storage::load()?;
    let tb = data
        .textbooks
        .iter()
        .find(|t| t.id == textbook_id)
        .cloned()
        .ok_or_else(|| "找不到課本".to_string())?;

    let mode_str = mode.as_deref().unwrap_or("pages");

    // 課本內容：整本 PDF／頁面影像／純文字
    let mut images: Vec<String> = Vec::new();
    let pages_block: String;
    match mode_str {
        "text" => {
            let mut pages_text = String::new();
            for p in &tb.pages {
                if p.page_no >= page_from && p.page_no <= page_to {
                    pages_text.push_str(&format!("\n--- 第 {} 頁 ---\n{}", p.page_no, p.text));
                }
            }
            if pages_text.trim().is_empty() {
                return Err(
                    "指定頁範圍沒有文字內容（可能是掃描檔）。請把「閱讀方式」改成頁面影像。"
                        .to_string(),
                );
            }
            pages_block = format!(
                "課本內容（第 {page_from}～{page_to} 頁）：\n{}",
                truncate_chars(&pages_text, 15000)
            );
        }
        "pdf" => {
            // Gemini 的 OpenAI 相容端點接受 `image_url` + application/pdf（已實測），
            // 整本送過去，再用文字指定只看哪幾頁。
            images.push(pdf_data_uri(&tb)?);
            pages_block = format!(
                "以下附上整本課本 PDF（共 {} 頁）。請只針對第 {page_from}～{page_to} 頁的內容分析，其他頁可忽略。",
                tb.page_count
            );
        }
        _ => {
            let (imgs, from, to) = render_pdf_page_images(&tb, page_from, page_to)?;
            images = imgs;
            let mut note = format!(
                "以下是課本第 {from}～{to} 頁的頁面影像（共 {} 張），請直接閱讀影像內容（含圖表、公式）。",
                images.len()
            );
            if to < page_to {
                note.push_str(&format!(
                    "\n（一次最多讀 {MAX_PAGES_PER_ANALYSIS} 頁，這次只到第 {to} 頁。）"
                ));
            }
            pages_block = note;
        }
    }

    // 同科目的錯題，依錯誤次數排序
    let mut qs: Vec<&Question> = data
        .questions
        .iter()
        .filter(|q| q.subject_id == subject_id)
        .collect();
    qs.sort_by(|a, b| b.wrong_count.cmp(&a.wrong_count));
    let mut qlist = String::new();
    for q in qs.iter().take(40) {
        let causes: Vec<&str> = q
            .error_cause_ids
            .iter()
            .filter_map(|id| {
                data.error_causes
                    .iter()
                    .find(|c| &c.id == id)
                    .map(|c| c.name.as_str())
            })
            .collect();
        qlist.push_str(&format!(
            "- id={}｜錯 {} 次｜重要={}｜錯因={}｜題目：{}｜正確答案：{}｜我的答案：{}\n",
            q.id,
            q.wrong_count,
            q.important,
            causes.join("、"),
            truncate_chars(&q.prompt, 200),
            truncate_chars(&q.correct_answer, 100),
            truncate_chars(&q.my_answer, 100),
        ));
    }
    if qlist.is_empty() {
        qlist.push_str("（這個科目目前沒有錯題紀錄）\n");
    }

    let subject_name = data
        .subjects
        .iter()
        .find(|s| s.id == subject_id)
        .map(|s| s.name.clone())
        .unwrap_or_default();

    let system = "你是學習診斷助教。根據學生的錯題與課本內容，找出學生真正的弱點（觀念不理解、容易混淆、粗心等），並輸出 JSON。";
    let user = format!(
        "科目：{subject_name}\n\n\
         學生錯題：\n{qlist}\n\
         {pages_block}\n\n\
         請先讀懂課本內容（含圖表），再對照學生的錯題，找出 1～5 個具體弱點。\n\
         每個弱點要說明是哪個觀念、為什麼錯、建議怎麼補。\n\
         只輸出 JSON，格式：\n\
         {{\"weaknesses\":[{{\"weakness\":\"弱點名稱\",\"explanation\":\"說明與建議\",\"severity\":0.0到1.0,\"related_question_ids\":[\"錯題id\"]}}]}}"
    );

    let res =
        ai_client::run_task(&settings, AiTask::WeaknessAnalysis, system, &user, &images).await?;
    let parsed = res.json.ok_or_else(|| {
        format!(
            "AI 回應不是有效 JSON：{}",
            truncate_chars(&res.text, 500)
        )
    })?;
    let arr = parsed
        .get("weaknesses")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "AI 回應缺少 weaknesses 陣列".to_string())?;

    let mut data = storage::load()?;
    let mut added = 0;
    for w in arr {
        let weakness = w
            .get("weakness")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if weakness.is_empty() {
            continue;
        }
        let explanation = w
            .get("explanation")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let severity = w
            .get("severity")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.5)
            .clamp(0.0, 1.0) as f32;
        let related: Vec<String> = w
            .get("related_question_ids")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| x.as_str().map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default();

        data.weakness_reports.push(WeaknessReport {
            id: uuid::Uuid::new_v4().to_string(),
            subject_id: subject_id.clone(),
            weakness,
            related_question_ids: related,
            explanation,
            severity,
            created_at: chrono_now(),
        });
        added += 1;
    }
    if added == 0 {
        return Err("AI 沒有產出可用的弱點分析".to_string());
    }
    storage::save(&data)?;
    Ok(data)
}

/// 依某個弱點出練習題。
#[tauri::command]
pub async fn generate_drills(
    settings: AiSettings,
    weakness_report_id: String,
    count: i32,
) -> Result<AppData, String> {
    let data = storage::load()?;
    let wr = data
        .weakness_reports
        .iter()
        .find(|w| w.id == weakness_report_id)
        .ok_or_else(|| "找不到弱點報告".to_string())?
        .clone();
    let subject_name = data
        .subjects
        .iter()
        .find(|s| s.id == wr.subject_id)
        .map(|s| s.name.clone())
        .unwrap_or_default();

    let related: Vec<&Question> = data
        .questions
        .iter()
        .filter(|q| wr.related_question_ids.contains(&q.id))
        .collect();
    let mut related_text = String::new();
    for q in related.iter().take(5) {
        related_text.push_str(&format!(
            "- 題目：{}\n  正確答案：{}\n",
            truncate_chars(&q.prompt, 200),
            truncate_chars(&q.correct_answer, 100)
        ));
    }

    let n = count.clamp(1, 20);
    let system = "你是命題老師。針對學生弱點出練習題，難度由淺入深，並輸出 JSON。";
    let user = format!(
        "科目：{subject_name}\n弱點：{}\n說明：{}\n相關錯題：\n{related_text}\n\
         請出 {n} 題針對這個弱點的練習題。選擇題需有 2～4 個選項；計算／填充題只需正確答案。\n\
         只輸出 JSON，格式：\n\
         {{\"questions\":[{{\"type\":\"choice\",\"prompt\":\"題目\",\"options\":[\"A\",\"B\"],\"answer_index\":0,\"correct_answer\":\"\",\"explanation\":\"詳解\"}},{{\"type\":\"fill_in\",\"prompt\":\"題目\",\"options\":[],\"answer_index\":-1,\"correct_answer\":\"答案\",\"explanation\":\"詳解\"}}]}}",
        wr.weakness, wr.explanation
    );

    let res =
        ai_client::run_task(&settings, AiTask::GenerateQuestions, system, &user, &[]).await?;
    let parsed = res.json.ok_or_else(|| {
        format!(
            "AI 回應不是有效 JSON：{}",
            truncate_chars(&res.text, 500)
        )
    })?;
    let arr = parsed
        .get("questions")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "AI 回應缺少 questions 陣列".to_string())?;

    let mut data = storage::load()?;
    let mut added = 0;
    for item in arr {
        let prompt = item
            .get("prompt")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if prompt.is_empty() {
            continue;
        }
        let explanation = item
            .get("explanation")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let correct_raw = item
            .get("correct_answer")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let qtype_json = item
            .get("type")
            .and_then(|v| v.as_str())
            .unwrap_or("fill_in");
        let options: Vec<String> = item
            .get("options")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| x.as_str().map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default();

        let (qtype, correct_answer) = if qtype_json == "choice" && options.len() >= 2 {
            let mut idx = item
                .get("answer_index")
                .and_then(|v| {
                    v.as_i64()
                        .or_else(|| v.as_str().and_then(|s| s.trim().parse().ok()))
                })
                .unwrap_or(-1);
            if idx < 0 || idx as usize >= options.len() {
                idx = options
                    .iter()
                    .position(|o| o.trim() == correct_raw.trim())
                    .map(|i| i as i64)
                    .unwrap_or(0);
            }
            (
                QuestionType::Choice {
                    options: options.clone(),
                    answer_index: idx as i32,
                },
                options[idx as usize].clone(),
            )
        } else {
            (QuestionType::FillIn, correct_raw)
        };
        if correct_answer.trim().is_empty() {
            continue;
        }

        data.drills.push(DrillQuestion {
            id: uuid::Uuid::new_v4().to_string(),
            subject_id: wr.subject_id.clone(),
            weakness: wr.weakness.clone(),
            prompt: prompt.clone(),
            qtype,
            correct_answer,
            explanation,
            created_at: chrono_now(),
            correct_streak: 0,
            wrong_count: 0,
        });
        added += 1;
    }
    if added == 0 {
        return Err("AI 沒有產出可用的題目".to_string());
    }
    storage::save(&data)?;
    Ok(data)
}

#[tauri::command]
pub fn update_drill(d: DrillQuestion) -> Result<AppData, String> {
    let mut data = storage::load()?;
    if let Some(existing) = data.drills.iter_mut().find(|x| x.id == d.id) {
        *existing = d;
    } else {
        return Err("找不到該練習題".to_string());
    }
    storage::save(&data)?;
    Ok(data)
}

#[tauri::command]
pub fn delete_drill(id: String) -> Result<AppData, String> {
    let mut data = storage::load()?;
    data.drills.retain(|d| d.id != id);
    storage::save(&data)?;
    Ok(data)
}

#[tauri::command]
pub fn delete_weakness_report(id: String) -> Result<AppData, String> {
    let mut data = storage::load()?;
    data.weakness_reports.retain(|w| w.id != id);
    storage::save(&data)?;
    Ok(data)
}

// ---------- 學校課表（陽明國中） ----------

/// 陽明國中課表查詢（ASP）。班級代碼 3 位數字，例：203。
const TIMETABLE_URL: &str = "http://163.16.247.132/pclass/eng_class/new_class.asp";

#[tauri::command]
pub async fn fetch_timetable(class_code: String) -> Result<Timetable, String> {
    let code = class_code.trim().to_string();
    if code.len() != 3 || !code.chars().all(|c| c.is_ascii_digit()) {
        return Err("班級代碼要是 3 位數字，例如 203（2 年級 3 班）".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| format!("建立連線失敗: {e}"))?;
    let url = format!("{TIMETABLE_URL}?iD1={code}");
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("連不上學校課表網站（{url}）：{e}"))?;
    if !resp.status().is_success() {
        return Err(format!("課表網站回應 {}", resp.status()));
    }
    let html = resp.text().await.map_err(|e| format!("讀取課表內容失敗: {e}"))?;
    let slots = parse_timetable(&html);
    if slots.is_empty() {
        return Err(
            "解析不到課表：請確認班級代碼是否正確（例：203），或學校網站是否改版。".to_string(),
        );
    }
    Ok(Timetable {
        class_code: code,
        source: "auto".to_string(),
        updated_at: chrono_now(),
        slots,
    })
}

/// 從課表 HTML 抓出「第N節 × 週一~週五」的科目。
/// 頁面每一列是一個節次：前兩格是節次與時間，接著五個 `class="tg-iets"` 是各天的科目。
fn parse_timetable(html: &str) -> Vec<TimetableSlot> {
    let mut out = Vec::new();
    for row in split_rows(html) {
        let Some(period) = row_period(&row) else { continue };
        if !(1..=8).contains(&period) {
            continue;
        }
        for (i, subject) in subject_cells(&row).iter().enumerate().take(5) {
            if subject.is_empty() {
                continue;
            }
            out.push(TimetableSlot {
                day: (i + 1) as u8,
                period,
                subject: subject.clone(),
            });
        }
    }
    out
}

fn split_rows(html: &str) -> Vec<String> {
    let lower = html.to_ascii_lowercase();
    let mut starts = Vec::new();
    let mut idx = 0;
    while let Some(p) = lower[idx..].find("<tr") {
        let abs = idx + p;
        starts.push(abs);
        idx = abs + 3;
    }
    let mut rows = Vec::with_capacity(starts.len());
    for (i, &s) in starts.iter().enumerate() {
        let e = starts.get(i + 1).copied().unwrap_or(html.len());
        rows.push(html[s..e].to_string());
    }
    rows
}

/// 從 `<td class="tg-de9o">第3節…` 取得節次。
fn row_period(row: &str) -> Option<i32> {
    let pos = row.find("tg-de9o")?;
    let rest = &row[pos + "tg-de9o".len()..];
    let rest = rest.trim_start_matches(['"', ' ', '\t', '\r', '\n']);
    let text: String = rest.chars().take_while(|&c| c != '<').collect();
    let text = text.trim();
    let start = text.find('第')? + '第'.len_utf8();
    let digits: String = text[start..]
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect();
    digits.parse().ok()
}

fn subject_cells(row: &str) -> Vec<String> {
    let lower = row.to_ascii_lowercase();
    let mut out = Vec::new();
    let mut idx = 0;
    while let Some(p) = lower[idx..].find("tg-iets") {
        let start = idx + p;
        let end = lower[start + 7..]
            .find("tg-iets")
            .map(|q| start + 7 + q)
            .unwrap_or(row.len());
        out.push(extract_subject(&row[start..end]));
        idx = start + 7;
    }
    out
}

/// 取 `<font color='#CC3333'>科目</font>` 裡的科目，去掉標籤與空白。
fn extract_subject(chunk: &str) -> String {
    let lower = chunk.to_ascii_lowercase();
    let Some(fpos) = lower.find("<font") else {
        return String::new();
    };
    let after = &chunk[fpos..];
    let body_start = after.find('>').map(|g| g + 1).unwrap_or(after.len());
    let body = &after[body_start..];
    let end = body
        .to_ascii_lowercase()
        .find("</font>")
        .unwrap_or(body.len());
    let text = strip_tags(&body[..end]).replace("&nbsp;", " ");
    text.chars()
        .filter(|c| !c.is_whitespace() && *c != '\u{00a0}')
        .collect()
}

fn strip_tags(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for c in s.chars() {
        match c {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(c),
            _ => {}
        }
    }
    out
}

// ---------- 工具 ----------

/// 回傳現在的 ISO 8601 時間字串（UTC）。
fn chrono_now() -> String {
    crate::timeutil::iso_now()
}

#[cfg(test)]
mod tests {
    use super::{
        base64_encode, normalize_pages, parse_timetable, pdf_data_uri,
        render_pdf_page_images_in, textbook_pdf_path, truncate_chars, MAX_PDF_DIRECT_BYTES,
    };
    use crate::models::{Textbook, TextbookPage};

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("test-data")
            .join(format!("cmd-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn sample_textbook(pdf: &std::path::Path, pages: i32) -> Textbook {
        Textbook {
            id: "tb1".into(),
            subject_id: "s1".into(),
            title: "測試".into(),
            source_path: pdf.to_string_lossy().to_string(),
            pdf_file: pdf.to_string_lossy().to_string(),
            page_count: pages,
            pages: vec![],
            imported_at: String::new(),
        }
    }

    #[test]
    fn parses_school_timetable_rows() {
        // 擷取自陽明國中課表頁面的結構（只留需要的部分）
        let html = r##"
        <table class="tg">
          <tr><th colspan="8">115學年度第1學期203 班級課表</th></tr>
          <tr><th>星期<br>week</th><th>一<br>Mon</th><th>二<br>Tue</th>
              <th>三<br>Wed</th><th>四<br>Thu</th><th>五<br>Fri</th></tr>
          <tr>
            <td class="tg-de9o">早自習<div>morning</div></td>
            <td class="tg-x567">07:30</td>
            <TD class="tg-iets"><a href="#">&nbsp;</a></td>
            <TD class="tg-iets"><a href="#">&nbsp;</a></td>
            <TD class="tg-iets"><a href="#">&nbsp;</a></td>
            <TD class="tg-iets"><a href="#">&nbsp;</a></td>
            <TD class="tg-iets"><a href="#">&nbsp;</a></td>
          </tr>
          <TR>
            <td class="tg-de9o">第1節<div>1st class</div></td>
            <td class="tg-x567">08:25</td>
            <TD class="tg-iets"><font color='#CC3333'>國    文</font><br>
              <div>Mandarin</div>&nbsp;廖OO</a></TD>
            <TD class="tg-iets"><font color='#CC3333'>生活科技</font><br>&nbsp;李OO</a></TD>
            <TD class="tg-iets"><font color='#CC3333'>本土語文</font><br>&nbsp;張OO</a></TD>
            <TD class="tg-iets"><font color='#CC3333'>國    文</font><br>&nbsp;廖OO</a></TD>
            <TD class="tg-iets"><font color='#CC3333'>國    文</font><br>&nbsp;廖OO</a></TD>
          </TR>
          <TR>
            <td class="tg-de9o">第2節<div>2nd class</div></td>
            <td class="tg-x567">09:20</td>
            <TD class="tg-iets"><font color='#CC3333'>公    民</font><br>&nbsp;王OO</a></TD>
            <TD class="tg-iets"><font color='#CC3333'>國文</font><br>&nbsp;廖OO</a></TD>
            <TD class="tg-iets"><font color='#CC3333'>國文</font><br>&nbsp;廖OO</a></TD>
            <TD class="tg-iets"><font color='#CC3333'>體育</font><br>&nbsp;陳OO</a></TD>
            <TD class="tg-iets"><font color='#CC3333'>數學</font><br>&nbsp;林OO</a></TD>
          </TR>
        </table>"##;

        let slots = parse_timetable(html);
        // 早自習不算節次；第 1、2 節各 5 天 → 10 筆
        assert_eq!(slots.len(), 10);
        assert!(slots.iter().all(|s| s.period == 1 || s.period == 2));
        let monday_first = slots
            .iter()
            .find(|s| s.day == 1 && s.period == 1)
            .unwrap();
        assert_eq!(monday_first.subject, "國文", "科目內的多餘空白要清掉");
        let friday_second = slots
            .iter()
            .find(|s| s.day == 5 && s.period == 2)
            .unwrap();
        assert_eq!(friday_second.subject, "數學");
    }

    /// 真的連到學校網站抓課表（需要網路，平常不會跑）。
    /// 手動驗證：cargo test --lib -- --ignored fetch_real_timetable
    #[tokio::test]
    #[ignore = "需要網路"]
    async fn fetch_real_timetable() {
        let tt = super::fetch_timetable("203".to_string()).await.unwrap();
        assert!(tt.slots.len() >= 35, "只抓到 {} 節", tt.slots.len());
        assert!(tt.slots.iter().any(|s| s.subject == "國文"));
        assert_eq!(tt.class_code, "203");
    }

    #[test]
    fn parses_real_school_page_fixture() {
        // 真實抓下來的陽明國中 203 班課表（tests/fixtures）。網站若改版，這個測試會先壞。
        let html = include_str!("../tests/fixtures/timetable_203.html");
        let slots = parse_timetable(html);
        assert_eq!(slots.len(), 40, "8 節 × 5 天");
        let monday_1 = slots.iter().find(|s| s.day == 1 && s.period == 1).unwrap();
        assert_eq!(monday_1.subject, "國文");
        let friday_8 = slots.iter().find(|s| s.day == 5 && s.period == 8).unwrap();
        assert_eq!(friday_8.subject, "自然輔導");
        assert!(slots.iter().all(|s| (1..=5).contains(&s.day) && (1..=8).contains(&s.period)));
    }

    #[test]
    fn empty_timetable_cells_are_skipped() {
        let html = r##"<tr><td class="tg-de9o">第3節</td>
            <TD class="tg-iets"><a href="#">&nbsp;</a></td></tr>"##;
        assert!(parse_timetable(html).is_empty());
    }

    #[test]
    fn truncate_keeps_short_text() {
        assert_eq!(truncate_chars("abc", 5), "abc");
    }

    #[test]
    fn truncate_cuts_long_text() {
        let out = truncate_chars("abcdef", 3);
        assert!(out.starts_with("abc"));
        assert!(out.contains("已截斷"));
    }

    #[test]
    fn base64_matches_known_vectors() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foob"), "Zm9vYg==");
        assert_eq!(base64_encode(b"fooba"), "Zm9vYmE=");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn normalize_pages_pads_missing_pages() {
        // 掃描檔：文字層只有零星幾頁，仍要補成完整頁數
        let raw = vec![
            TextbookPage { page_no: 1, text: "a".into() },
            TextbookPage { page_no: 3, text: "c".into() },
        ];
        let out = normalize_pages(raw, 4);
        assert_eq!(out.len(), 4);
        assert_eq!(out[0].text, "a");
        assert_eq!(out[1].text, "");
        assert_eq!(out[2].text, "c");
        assert_eq!(out[3].page_no, 4);
    }

    #[test]
    fn normalize_pages_handles_zero() {
        assert!(normalize_pages(vec![], 0).is_empty());
    }

    #[test]
    fn pdf_path_prefers_copy_then_source() {
        let dir = temp_dir("pdfpath");
        let copy = dir.join("copy.pdf");
        let src = dir.join("src.pdf");
        std::fs::write(&copy, b"%PDF-1.4").unwrap();
        std::fs::write(&src, b"%PDF-1.4").unwrap();

        let mut tb = sample_textbook(&src, 1);
        tb.pdf_file = copy.to_string_lossy().to_string();
        assert_eq!(textbook_pdf_path(&tb).unwrap(), copy);

        // 副本不見了 → 退回原始路徑
        tb.pdf_file = dir.join("missing.pdf").to_string_lossy().to_string();
        assert_eq!(textbook_pdf_path(&tb).unwrap(), src);

        // 兩個都不見 → 明確錯誤
        tb.source_path = dir.join("missing2.pdf").to_string_lossy().to_string();
        assert!(textbook_pdf_path(&tb).is_err());
    }

    #[test]
    fn pdf_data_uri_encodes_small_file() {
        let dir = temp_dir("pdfuri");
        let pdf = dir.join("a.pdf");
        std::fs::write(&pdf, b"%PDF-1.4 tiny").unwrap();
        let tb = sample_textbook(&pdf, 1);
        let uri = pdf_data_uri(&tb).unwrap();
        assert!(uri.starts_with("data:application/pdf;base64,"));
        assert!(uri.len() > 30);
    }

    #[test]
    fn pdf_data_uri_rejects_oversize_file() {
        let dir = temp_dir("pdfuri-big");
        let pdf = dir.join("big.pdf");
        // 稀疏檔：只設長度，不實際佔用磁碟
        let f = std::fs::File::create(&pdf).unwrap();
        f.set_len(MAX_PDF_DIRECT_BYTES + 1).unwrap();
        drop(f);
        let tb = sample_textbook(&pdf, 1);
        let err = pdf_data_uri(&tb).unwrap_err();
        assert!(err.contains("超過直接上傳"), "got: {err}");
    }

    /// 真的呼叫 pdftoppm 把 PDF 轉成 JPEG data URI（環境缺 ps2pdf／pdftoppm 就跳過）。    #[test]
    fn renders_pdf_pages_to_data_uris() {
        let dir = temp_dir("render");
        let ps = dir.join("p.ps");
        std::fs::write(
            &ps,
            "%!PS\n/Helvetica findfont 24 scalefont setfont\n72 700 moveto (HELLO) show\nshowpage\n",
        )
        .unwrap();
        let pdf = dir.join("p.pdf");
        let conv = std::process::Command::new("ps2pdf").arg(&ps).arg(&pdf).output();
        if !matches!(&conv, Ok(o) if o.status.success()) || !pdf.exists() {
            eprintln!("跳過：這個環境沒有 ps2pdf");
            return;
        }

        let tb = sample_textbook(&pdf, 1);
        let (imgs, from, to) = render_pdf_page_images_in(&tb, 1, 1, &dir).unwrap();
        assert_eq!((from, to), (1, 1));
        assert_eq!(imgs.len(), 1);
        assert!(imgs[0].starts_with("data:image/jpeg;base64,"));
        assert!(imgs[0].len() > 500, "圖片太小，可能轉檔失敗");

        // 用完的暫存資料夾要清掉
        let leftovers = std::fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().starts_with("render-"))
            .count();
        assert_eq!(leftovers, 0);
    }
}
