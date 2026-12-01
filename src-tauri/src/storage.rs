// 儲存層：本機資料讀寫、匯出／匯入、自動備份。
//
// 資料位置解析順序（越前面越優先）：
// 1. 環境變數 `LEARNINGSYSTEM_HOME`：自訂／可攜，資料與 AI 設定都放這個資料夾
// 2. 可攜模式：執行檔旁邊有 `portable.txt` 或 `data/` 資料夾 → `<執行檔目錄>/data`
// 3. 平台預設：
//    - Linux: `$XDG_DATA_HOME` 或 `~/.local/share` → `learningsystem/data.json`
//    - macOS: `~/Library/Application Support/learningsystem/data.json`
//    - Windows: `%APPDATA%\learningsystem\data.json`

use crate::ai::AiSettings;
use crate::models::AppData;
use crate::timeutil;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// 備份檔保留份數（自動每日備份 + 匯入前備份共用同一個資料夾）。
const BACKUP_KEEP: usize = 10;
/// 自動備份的最小間隔。
const DAILY_BACKUP_EVERY: Duration = Duration::from_secs(24 * 60 * 60);
/// 匯出檔的標記與格式版本。
pub const BACKUP_KIND: &str = "learningsystem-backup";
pub const BACKUP_FORMAT: u32 = 2;

// ---------------------------------------------------------------
// 資料位置
// ---------------------------------------------------------------

/// 環境變數指定的資料根目錄。
pub fn env_root() -> Option<PathBuf> {
    let v = std::env::var("LEARNINGSYSTEM_HOME").ok()?;
    let v = v.trim();
    if v.is_empty() {
        None
    } else {
        Some(PathBuf::from(v))
    }
}

/// 可攜模式：執行檔旁有 `portable.txt` 或 `data/` 就使用它。
pub fn portable_root() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?.to_path_buf();
    if dir.join("portable.txt").exists() || dir.join("data").is_dir() {
        Some(dir.join("data"))
    } else {
        None
    }
}

/// 實際使用的資料根目錄。
pub fn storage_root() -> PathBuf {
    if let Some(root) = env_root() {
        return root;
    }
    if let Some(root) = portable_root() {
        return root;
    }
    platform_data_dir().join("learningsystem")
}

fn platform_data_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Some(p) = std::env::var_os("APPDATA") {
            return PathBuf::from(p);
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home).join("Library/Application Support");
        }
    }
    if let Ok(xdg) = std::env::var("XDG_DATA_HOME") {
        if !xdg.trim().is_empty() {
            return PathBuf::from(xdg);
        }
    }
    if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home).join(".local/share");
    }
    PathBuf::from(".")
}

fn data_path_in(root: &Path) -> PathBuf {
    root.join("data.json")
}

fn backups_dir_in(root: &Path) -> PathBuf {
    root.join("backups")
}

fn ensure_dir(dir: &Path) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("無法建立資料目錄 {}: {e}", dir.display()))
}

/// 目前資料檔路徑（會確保目錄存在）。
pub fn data_path() -> Result<PathBuf, String> {
    let root = storage_root();
    ensure_dir(&root)?;
    Ok(data_path_in(&root))
}

/// 課本 PDF 副本資料夾（可攜：跟著資料走）。
pub fn pdf_dir() -> Result<PathBuf, String> {
    let dir = storage_root().join("pdfs");
    ensure_dir(&dir)?;
    Ok(dir)
}

/// 暫存資料夾（渲染 PDF 頁面用，用完就刪）。
pub fn tmp_dir() -> Result<PathBuf, String> {
    let dir = storage_root().join("tmp");
    ensure_dir(&dir)?;
    Ok(dir)
}

/// 回傳目前資料檔路徑（供前端顯示）。
pub fn current_data_path() -> Result<String, String> {
    Ok(data_path()?.to_string_lossy().to_string())
}

/// 資料位置與健康狀態摘要（設定頁顯示，也方便確認搬遷是否完整）。
#[derive(Debug, Clone, Serialize)]
pub struct StorageInfo {
    pub root: String,
    pub data_path: String,
    pub backups_dir: String,
    pub portable: bool,
    pub env_override: bool,
    pub os: String,
    pub data_bytes: u64,
    pub backup_count: usize,
    pub questions: usize,
    pub drills: usize,
    pub diary: usize,
    pub textbooks: usize,
    pub images_inline: usize,
}

pub fn storage_info() -> Result<StorageInfo, String> {
    let root = storage_root();
    ensure_dir(&root)?;
    let data = load()?;
    let data_path = data_path_in(&root);
    let data_bytes = fs::metadata(&data_path).map(|m| m.len()).unwrap_or(0);
    let images_inline = data
        .questions
        .iter()
        .map(|q| q.images.len())
        .sum::<usize>();
    Ok(StorageInfo {
        root: root.to_string_lossy().to_string(),
        data_path: data_path.to_string_lossy().to_string(),
        backups_dir: backups_dir_in(&root).to_string_lossy().to_string(),
        portable: portable_root().is_some() && env_root().is_none(),
        env_override: env_root().is_some(),
        os: std::env::consts::OS.to_string(),
        data_bytes,
        backup_count: list_backups(&backups_dir_in(&root)).len(),
        questions: data.questions.len(),
        drills: data.drills.len(),
        diary: data.diary_entries.len(),
        textbooks: data.textbooks.len(),
        images_inline,
    })
}

// ---------------------------------------------------------------
// 讀寫
// ---------------------------------------------------------------

/// 載入資料；若檔案不存在，回傳預設空資料。
pub fn load() -> Result<AppData, String> {
    load_at(&storage_root())
}

fn load_at(root: &Path) -> Result<AppData, String> {
    let path = data_path_in(root);
    if !path.exists() {
        return Ok(AppData {
            version: 1,
            ..Default::default()
        });
    }
    let raw = fs::read_to_string(&path)
        .map_err(|e| format!("讀取資料失敗（{}）: {e}", path.display()))?;
    serde_json::from_str(&raw).map_err(|e| format!("資料格式錯誤（{}）: {e}", path.display()))
}

/// 儲存資料（原子寫入；每天第一次寫入前自動留一份備份）。
pub fn save(data: &AppData) -> Result<(), String> {
    save_at(&storage_root(), data)
}

fn save_at(root: &Path, data: &AppData) -> Result<(), String> {
    ensure_dir(root)?;
    let path = data_path_in(root);
    maybe_daily_backup(root, &path);
    let raw = serde_json::to_string_pretty(data).map_err(|e| format!("序列化資料失敗: {e}"))?;
    write_atomic(&path, &raw)
}

fn write_atomic(path: &Path, raw: &str) -> Result<(), String> {
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, raw).map_err(|e| format!("寫入暫存檔失敗: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // 個人筆記只給自己讀寫
        let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
    }
    fs::rename(&tmp, path).map_err(|e| format!("替換資料檔失敗: {e}"))?;
    Ok(())
}

// ---------------------------------------------------------------
// 備份
// ---------------------------------------------------------------

fn list_backups(dir: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = match fs::read_dir(dir) {
        Ok(rd) => rd
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| {
                p.file_name()
                    .map(|n| {
                        let n = n.to_string_lossy();
                        n.starts_with("data-") && n.ends_with(".json")
                    })
                    .unwrap_or(false)
            })
            .collect(),
        Err(_) => Vec::new(),
    };
    // 檔名含時間戳，字串排序即時間排序（新 → 舊）
    out.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
    out
}

fn rotate_backups(dir: &Path) {
    for old in list_backups(dir).into_iter().skip(BACKUP_KEEP) {
        let _ = fs::remove_file(old);
    }
}

/// 每天第一次存檔前，把目前的 data.json 複製到 backups/。
/// 這樣誤刪或匯入錯檔都還能救回來，而且不用每次存檔都做。
fn maybe_daily_backup(root: &Path, data_path: &Path) {
    if !data_path.exists() {
        return;
    }
    let dir = backups_dir_in(root);
    let fresh = list_backups(&dir)
        .first()
        .and_then(|p| fs::metadata(p).ok())
        .and_then(|m| m.modified().ok())
        .map(|t| SystemTime::now().duration_since(t).unwrap_or_default() < DAILY_BACKUP_EVERY)
        .unwrap_or(false);
    if fresh {
        return;
    }
    if fs::create_dir_all(&dir).is_err() {
        return;
    }
    let name = format!("data-{}.json", timeutil::stamp_now());
    if fs::copy(data_path, dir.join(&name)).is_err() {
        return;
    }
    rotate_backups(&dir);
}

/// 立刻做一份備份（匯入前使用），回傳備份檔路徑。
fn backup_now(root: &Path) -> Result<PathBuf, String> {
    let data_path = data_path_in(root);
    let dir = backups_dir_in(root);
    fs::create_dir_all(&dir).map_err(|e| format!("無法建立備份目錄: {e}"))?;
    let mut path = dir.join(format!("data-{}.json", timeutil::stamp_now()));
    // 同一秒內連續匯入時避免覆蓋
    let mut n = 1;
    while path.exists() {
        path = dir.join(format!("data-{}-{n}.json", timeutil::stamp_now()));
        n += 1;
    }
    if data_path.exists() {
        fs::copy(&data_path, &path).map_err(|e| format!("備份目前資料失敗: {e}"))?;
        let _ = fs::copy(&data_path, data_path.with_extension("json.bak"));
    } else {
        // 還沒有資料檔也要留紀錄，避免「以為有備份」
        fs::write(&path, "{}").map_err(|e| format!("建立備份失敗: {e}"))?;
    }
    rotate_backups(&dir);
    Ok(path)
}

// ---------------------------------------------------------------
// 匯出 / 匯入
// ---------------------------------------------------------------

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SourceInfo {
    #[serde(default)]
    pub os: String,
    #[serde(default)]
    pub hostname: String,
}

/// 匯出檔格式（v2）：帶版本與來源資訊，AI 設定不含金鑰。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupEnvelope {
    pub kind: String,
    pub format: u32,
    pub app_version: String,
    pub exported_at: String,
    pub source: SourceInfo,
    pub data: AppData,
    #[serde(default)]
    pub ai_settings: Option<AiSettings>,
    /// 插件自己的 localStorage 內容（key → JSON 字串）。舊備份沒有這個欄位。
    #[serde(default)]
    pub plugins: Option<serde_json::Value>,
}

fn hostname() -> String {
    if let Ok(h) = std::env::var("HOSTNAME") {
        if !h.trim().is_empty() {
            return h.trim().to_string();
        }
    }
    fs::read_to_string("/etc/hostname")
        .map(|s| s.trim().to_string())
        .unwrap_or_default()
}

/// 拿掉 API key 的 AI 設定（備份檔會分享、上傳，金鑰不該跟著跑）。
fn strip_keys(mut settings: AiSettings) -> AiSettings {
    for p in &mut settings.providers {
        p.api_key = None;
        p.api_keys.clear();
    }
    settings
}

/// 匯出資料到指定路徑（含 AI 供應商設定，但不含 API Key）。
pub fn export_to(path: &str) -> Result<(), String> {
    export_to_with_plugins(path, None)
}

/// 匯出資料＋插件 storage。
pub fn export_to_with_plugins(
    path: &str,
    plugins: Option<serde_json::Value>,
) -> Result<(), String> {
    let data = load()?;
    let ai_settings = crate::ai::load_settings().ok().map(strip_keys);
    let envelope = BackupEnvelope {
        kind: BACKUP_KIND.to_string(),
        format: BACKUP_FORMAT,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        exported_at: timeutil::iso_now(),
        source: SourceInfo {
            os: std::env::consts::OS.to_string(),
            hostname: hostname(),
        },
        data,
        ai_settings,
        plugins,
    };
    let raw = serde_json::to_string_pretty(&envelope)
        .map_err(|e| format!("序列化匯出資料失敗: {e}"))?;
    fs::write(path, raw).map_err(|e| format!("寫入匯出檔失敗: {e}"))?;
    Ok(())
}

/// 匯入前的預覽（讓使用者先看清楚要覆蓋什麼）。
#[derive(Debug, Clone, Serialize)]
pub struct ImportPreview {
    /// `backup`（新版匯出檔）或 `legacy`（舊版純資料檔）
    pub kind: String,
    pub format: u32,
    pub app_version: String,
    pub exported_at: String,
    pub source_os: String,
    pub source_host: String,
    pub questions: usize,
    pub drills: usize,
    pub diary: usize,
    pub textbooks: usize,
    pub subjects: usize,
    pub tags: usize,
    pub has_ai_settings: bool,
    pub ai_providers: usize,
    pub grade: String,
    /// 備份裡有幾個插件 storage key（只給預覽顯示）。
    #[serde(default)]
    pub plugin_count: usize,
    #[serde(default)]
    pub has_plugins: bool,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ImportSummary {
    #[serde(flatten)]
    pub preview: ImportPreview,
    pub backup_path: String,
    /// 插件 storage 的內容，前端負責寫回 localStorage。
    #[serde(default)]
    pub plugins: Option<serde_json::Value>,
}

#[derive(Debug)]
struct ParsedImport {
    data: AppData,
    ai_settings: Option<AiSettings>,
    plugins: Option<serde_json::Value>,
    preview: ImportPreview,
}

fn parse_import(raw: &str) -> Result<ParsedImport, String> {
    let value: serde_json::Value = serde_json::from_str(raw)
        .map_err(|e| format!("匯入檔不是有效的 JSON: {e}"))?;

    let mut warnings: Vec<String> = Vec::new();
    let is_backup = value.get("kind").and_then(|k| k.as_str()) == Some(BACKUP_KIND);

    let (data, ai_settings, plugins, kind, format, app_version, exported_at, source) = if is_backup {
        let env: BackupEnvelope = serde_json::from_value(value)
            .map_err(|e| format!("備份檔格式錯誤: {e}"))?;
        if env.format > BACKUP_FORMAT {
            warnings.push(format!(
                "備份檔格式較新（format {}），可能有欄位讀不進來；建議先更新程式。",
                env.format
            ));
        }
        (
            env.data,
            env.ai_settings,
            env.plugins,
            "backup".to_string(),
            env.format,
            env.app_version,
            env.exported_at,
            env.source,
        )
    } else {
        // 舊版匯出檔：整個檔案就是 AppData。先確認它「看起來像」本系統的資料，
        // 免得隨便一個 JSON 就把資料清空。
        let looks_like_data = [
            "questions",
            "subjects",
            "error_causes",
            "tags",
            "diary_entries",
            "textbooks",
            "drills",
            "profile",
        ]
        .iter()
        .any(|k| value.get(*k).is_some());
        if !looks_like_data {
            return Err("這不是學習系統的備份檔（找不到任何資料欄位）".to_string());
        }
        let data: AppData =
            serde_json::from_value(value).map_err(|e| format!("備份檔格式錯誤: {e}"))?;
        (
            data,
            None,
            None,
            "legacy".to_string(),
            1,
            String::new(),
            String::new(),
            SourceInfo::default(),
        )
    };

    if data.questions.is_empty() && data.diary_entries.is_empty() && data.drills.is_empty() {
        warnings.push("這個備份沒有任何錯題、練習或日記，匯入後會變成空白。".to_string());
    }
    if data.subjects.is_empty() {
        warnings.push("備份裡沒有科目清單，匯入後可能無法分類。".to_string());
    }

    let ai_providers = ai_settings
        .as_ref()
        .map(|s| s.providers.len())
        .unwrap_or(0);
    let plugin_count = plugins
        .as_ref()
        .and_then(|v| v.as_object())
        .map(|o| o.len())
        .unwrap_or(0);

    let preview = ImportPreview {
        kind,
        format,
        app_version,
        exported_at,
        source_os: source.os,
        source_host: source.hostname,
        questions: data.questions.len(),
        drills: data.drills.len(),
        diary: data.diary_entries.len(),
        textbooks: data.textbooks.len(),
        subjects: data.subjects.len(),
        tags: data.tags.len(),
        has_ai_settings: ai_settings.is_some(),
        ai_providers,
        grade: data.profile.grade.clone().unwrap_or_default(),
        plugin_count,
        has_plugins: plugin_count > 0,
        warnings,
    };

    Ok(ParsedImport {
        data,
        ai_settings,
        plugins,
        preview,
    })
}

/// 只讀檔並回傳摘要，不動任何資料。
pub fn preview_import(path: &str) -> Result<ImportPreview, String> {
    let raw = fs::read_to_string(path).map_err(|e| format!("讀取匯入檔失敗: {e}"))?;
    Ok(parse_import(&raw)?.preview)
}

/// 從指定路徑匯入資料（覆蓋目前資料）。
/// 覆蓋前會把目前資料存進 `backups/`（保留最近 10 份）。
pub fn import_from(path: &str) -> Result<ImportSummary, String> {
    let raw = fs::read_to_string(path).map_err(|e| format!("讀取匯入檔失敗: {e}"))?;
    let parsed = parse_import(&raw)?;
    let root = storage_root();
    ensure_dir(&root)?;

    let backup_path = backup_now(&root)?;
    save_at(&root, &parsed.data)?;

    // AI 供應商設定：補上這台電腦沒有的，既有的金鑰不會被清掉
    if let Some(imported) = parsed.ai_settings {
        if !imported.providers.is_empty() {
            let mut current = crate::ai::load_settings().unwrap_or_default();
            merge_ai_settings(&mut current, imported);
            let _ = crate::ai::save_settings(&current);
        }
    }

    Ok(ImportSummary {
        preview: parsed.preview,
        backup_path: backup_path.to_string_lossy().to_string(),
        plugins: parsed.plugins,
    })
}

/// 匯入的供應商：同 id 保留本機金鑰與模型，新 id 直接加入。
fn merge_ai_settings(current: &mut AiSettings, imported: AiSettings) {
    for mut p in imported.providers {
        match current.providers.iter_mut().find(|x| x.id == p.id) {
            Some(existing) => {
                if existing.api_keys.is_empty() && existing.api_key.is_none() {
                    existing.api_key = p.api_key.take();
                    existing.api_keys = std::mem::take(&mut p.api_keys);
                }
                if existing.models.is_empty() {
                    existing.models = p.models;
                }
                if existing.base_url.trim().is_empty() {
                    existing.base_url = p.base_url;
                }
            }
            None => current.providers.push(p),
        }
    }
    let t = imported.task_config;
    let c = &mut current.task_config;
    if c.ocr_provider_id.is_none() {
        c.ocr_provider_id = t.ocr_provider_id;
        c.ocr_model = t.ocr_model;
    }
    if c.grade_provider_id.is_none() {
        c.grade_provider_id = t.grade_provider_id;
        c.grade_model = t.grade_model;
    }
    if c.weakness_provider_id.is_none() {
        c.weakness_provider_id = t.weakness_provider_id;
        c.weakness_model = t.weakness_model;
    }
    if c.generate_provider_id.is_none() {
        c.generate_provider_id = t.generate_provider_id;
        c.generate_model = t.generate_model;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{DiaryEntry, Question, QuestionType, Subject};
    use std::sync::atomic::{AtomicUsize, Ordering};

    static SEQ: AtomicUsize = AtomicUsize::new(0);
    /// 會改動 `LEARNINGSYSTEM_HOME` 的測試要排隊，避免互相干擾。
    static ENV_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    /// 測試用暫存目錄：放在 target/ 下（不佔 tmpfs、不會被清）。
    fn temp_root(tag: &str) -> PathBuf {
        let n = SEQ.fetch_add(1, Ordering::SeqCst);
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("test-data")
            .join(format!("{tag}-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn sample_data() -> AppData {
        AppData {
            version: 1,
            subjects: vec![Subject {
                id: "s1".into(),
                name: "數學".into(),
                color: None,
                sort_order: 0,
            }],
            questions: vec![Question {
                id: "q1".into(),
                subject_id: "s1".into(),
                kind: "wrong".into(),
                exam_name: "段考".into(),
                exam_date: Some("2026-11-20".into()),
                prompt: "1+1=?".into(),
                images: vec!["data:image/png;base64,AAA".into()],
                ocr_text: None,
                qtype: QuestionType::FillIn,
                correct_answer: "2".into(),
                my_answer: "3".into(),
                error_cause_ids: vec![],
                important: false,
                tag_ids: vec![],
                wrong_count: 1,
                correct_streak: 0,
                retired: false,
                next_review_at: String::new(),
                interval_days: 0,
                last_reviewed_at: String::new(),
                created_at: "2026-11-20T00:00:00Z".into(),
                updated_at: "2026-11-20T00:00:00Z".into(),
            }],
            diary_entries: vec![DiaryEntry {
                date: "2026-11-24".into(),
                plan_text: String::new(),
                actual_text: "讀了分式".into(),
                tasks: vec![],
                time_blocks: vec![],
                updated_at: "2026-11-24T20:00:00Z".into(),
            }],
            ..Default::default()
        }
    }

    #[test]
    fn save_then_load_roundtrip() {
        let root = temp_root("roundtrip");
        let data = sample_data();
        save_at(&root, &data).unwrap();
        let back = load_at(&root).unwrap();
        assert_eq!(back.questions.len(), 1);
        assert_eq!(back.questions[0].prompt, "1+1=?");
        assert_eq!(back.diary_entries.len(), 1);
    }

    #[test]
    fn missing_data_file_is_empty_not_error() {
        let root = temp_root("missing");
        let data = load_at(&root).unwrap();
        assert!(data.questions.is_empty());
        assert_eq!(data.version, 1);
    }

    #[test]
    fn envelope_roundtrip_keeps_data_and_marks_kind() {
        let raw = serde_json::to_string(&BackupEnvelope {
            kind: BACKUP_KIND.to_string(),
            format: BACKUP_FORMAT,
            app_version: "0.1.0".into(),
            exported_at: "2026-11-25T00:00:00Z".into(),
            source: SourceInfo {
                os: "linux".into(),
                hostname: "test".into(),
            },
            data: sample_data(),
            ai_settings: None,
            plugins: None,
        })
        .unwrap();
        let parsed = parse_import(&raw).unwrap();
        assert_eq!(parsed.preview.kind, "backup");
        assert_eq!(parsed.preview.questions, 1);
        assert_eq!(parsed.preview.diary, 1);
        assert_eq!(parsed.preview.source_os, "linux");
        assert!(parsed.preview.warnings.is_empty());
    }

    #[test]
    fn legacy_plain_appdata_is_accepted() {
        let raw = serde_json::to_string(&sample_data()).unwrap();
        let parsed = parse_import(&raw).unwrap();
        assert_eq!(parsed.preview.kind, "legacy");
        assert_eq!(parsed.preview.questions, 1);
    }

    #[test]
    fn unrelated_json_is_rejected() {
        let err = parse_import(r#"{"hello":"world"}"#).unwrap_err();
        assert!(err.contains("不是學習系統的備份檔"), "got: {err}");
    }

    #[test]
    fn broken_json_is_rejected() {
        assert!(parse_import("{not json").is_err());
    }

    #[test]
    fn empty_backup_warns() {
        let raw = serde_json::to_string(&AppData::default()).unwrap();
        let parsed = parse_import(&raw).unwrap();
        assert!(parsed
            .preview
            .warnings
            .iter()
            .any(|w| w.contains("沒有任何錯題")));
    }

    #[test]
    fn import_backs_up_previous_data_and_replaces_it() {
        let root = temp_root("import");
        let mut old = sample_data();
        old.questions[0].prompt = "舊題".into();
        save_at(&root, &old).unwrap();

        let mut new_data = sample_data();
        new_data.questions[0].prompt = "新題".into();
        let import_file = root.join("incoming.json");
        fs::write(&import_file, serde_json::to_string(&new_data).unwrap()).unwrap();

        // 直接走 import_from 需要 storage_root；這裡測底層流程
        let backup = backup_now(&root).unwrap();
        assert!(backup.exists());
        save_at(&root, &new_data).unwrap();

        let loaded = load_at(&root).unwrap();
        assert_eq!(loaded.questions[0].prompt, "新題");
        let backup_raw = fs::read_to_string(backup).unwrap();
        assert!(backup_raw.contains("舊題"));
    }

    #[test]
    fn storage_info_reports_counts_and_paths() {
        let _guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let root = temp_root("info");
        std::env::set_var("LEARNINGSYSTEM_HOME", &root);
        save(&sample_data()).unwrap();
        let info = storage_info().unwrap();
        std::env::remove_var("LEARNINGSYSTEM_HOME");
        assert_eq!(info.questions, 1);
        assert_eq!(info.diary, 1);
        assert_eq!(info.images_inline, 1);
        assert_eq!(info.questions, 1);
        assert!(info.data_path.ends_with("data.json"), "{}", info.data_path);
        assert!(info.data_bytes > 0);
    }

    #[test]
    fn daily_backup_is_created_once_and_not_every_save() {
        let root = temp_root("daily");
        let dir = backups_dir_in(&root);
        // 第一次存檔時還沒有舊資料，不需要備份
        save_at(&root, &sample_data()).unwrap();
        assert!(list_backups(&dir).is_empty());
        // 第二次存檔前會把舊檔備份起來
        save_at(&root, &sample_data()).unwrap();
        assert_eq!(list_backups(&dir).len(), 1);
        // 同一天內再存幾次都不會再多備份
        save_at(&root, &sample_data()).unwrap();
        save_at(&root, &sample_data()).unwrap();
        assert_eq!(list_backups(&dir).len(), 1);
    }

    #[test]
    fn backups_are_rotated_to_keep_limit() {
        let root = temp_root("rotate");
        let dir = backups_dir_in(&root);
        fs::create_dir_all(&dir).unwrap();
        for i in 0..(BACKUP_KEEP + 5) {
            fs::write(dir.join(format!("data-20260101-0000{i:02}.json")), "{}").unwrap();
        }
        rotate_backups(&dir);
        assert_eq!(list_backups(&dir).len(), BACKUP_KEEP);
    }

    #[test]
    fn strip_keys_removes_every_api_key() {
        use crate::ai::{AiProvider, AiSettings, AiTaskConfig};
        let settings = AiSettings {
            providers: vec![AiProvider {
                id: "p".into(),
                name: "P".into(),
                base_url: "http://x/v1".into(),
                api_key: Some("secret-1".into()),
                api_keys: vec!["secret-2".into()],
                models: vec!["m".into()],
            }],
            task_config: AiTaskConfig::default(),
        };
        let stripped = strip_keys(settings);
        assert!(stripped.providers[0].api_key.is_none());
        assert!(stripped.providers[0].api_keys.is_empty());
        assert_eq!(stripped.providers[0].base_url, "http://x/v1");
    }

    #[test]
    fn merge_keeps_local_keys_when_import_has_none() {
        use crate::ai::{AiProvider, AiSettings, AiTaskConfig};
        let provider = |keys: Vec<&str>| AiProvider {
            id: "p".into(),
            name: "P".into(),
            base_url: "http://x/v1".into(),
            api_key: None,
            api_keys: keys.into_iter().map(String::from).collect(),
            models: vec!["m".into()],
        };
        let mut current = AiSettings {
            providers: vec![provider(vec!["local-key"])],
            task_config: AiTaskConfig::default(),
        };
        let imported = AiSettings {
            providers: vec![provider(vec![])],
            task_config: AiTaskConfig::default(),
        };
        merge_ai_settings(&mut current, imported);
        assert_eq!(current.providers.len(), 1);
        assert_eq!(current.providers[0].api_keys, vec!["local-key".to_string()]);
    }

    #[test]
    fn merge_adds_new_provider_from_import() {
        use crate::ai::{AiProvider, AiSettings, AiTaskConfig};
        let mut current = AiSettings::default();
        let imported = AiSettings {
            providers: vec![AiProvider {
                id: "new".into(),
                name: "新供應商".into(),
                base_url: "http://y/v1".into(),
                api_key: None,
                api_keys: vec![],
                models: vec!["m2".into()],
            }],
            task_config: AiTaskConfig::default(),
        };
        merge_ai_settings(&mut current, imported);
        assert_eq!(current.providers.len(), 1);
        assert_eq!(current.providers[0].id, "new");
    }

    #[test]
    fn env_root_overrides_platform_default() {
        // 這個測試會改動行程環境變數，因此只驗證「有設定時優先採用」。
        let _guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let probe = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("test-data")
            .join("env-probe");
        std::env::set_var("LEARNINGSYSTEM_HOME", &probe);
        let root = storage_root();
        std::env::remove_var("LEARNINGSYSTEM_HOME");
        assert_eq!(root, probe);
    }

    #[test]
    fn export_strips_keys_and_import_restores_on_another_root() {
        use crate::ai::{AiProvider, AiSettings, AiTaskConfig};
        let _guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());

        // --- 來源裝置 ---
        let src = temp_root("e2e-src");
        std::env::set_var("LEARNINGSYSTEM_HOME", &src);
        save(&sample_data()).unwrap();
        crate::ai::save_settings(&AiSettings {
            providers: vec![AiProvider {
                id: "nvidia".into(),
                name: "NVIDIA".into(),
                base_url: "https://integrate.api.nvidia.com/v1".into(),
                api_key: None,
                api_keys: vec!["secret-key-abc".into()],
                models: vec!["z-ai/glm-5.3-flash".into()],
            }],
            task_config: AiTaskConfig::default(),
        })
        .unwrap();

        let out = src.join("backup.json");
        export_to(out.to_str().unwrap()).unwrap();
        let raw = fs::read_to_string(&out).unwrap();
        assert!(
            !raw.contains("secret-key-abc"),
            "匯出檔不可以包含 API key"
        );

        let pv = preview_import(out.to_str().unwrap()).unwrap();
        assert_eq!(pv.kind, "backup");
        assert_eq!(pv.questions, 1);
        assert!(pv.has_ai_settings);
        assert_eq!(pv.ai_providers, 1);
        std::env::remove_var("LEARNINGSYSTEM_HOME");

        // --- 另一台裝置（全新資料夾）---
        let dst = temp_root("e2e-dst");
        std::env::set_var("LEARNINGSYSTEM_HOME", &dst);
        let summary = import_from(out.to_str().unwrap()).unwrap();
        assert_eq!(summary.preview.questions, 1);
        assert!(Path::new(&summary.backup_path).exists(), "匯入前應先備份");
        let loaded = load().unwrap();
        assert_eq!(loaded.questions[0].prompt, "1+1=?");
        // AI 供應商設定也帶過去了（金鑰要自己補）
        let ai = crate::ai::load_settings().unwrap();
        assert_eq!(ai.providers.len(), 1);
        assert!(ai.providers[0].api_keys.is_empty());
        std::env::remove_var("LEARNINGSYSTEM_HOME");
    }

    #[test]
    fn export_with_plugins_roundtrips() {
        let _guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());

        let src = temp_root("plugins-src");
        std::env::set_var("LEARNINGSYSTEM_HOME", &src);
        save(&sample_data()).unwrap();

        let plugins = serde_json::json!({
            "ls2:stats:foo": "{\"n\":1}",
            "ls2:plugins": "{\"enabled:stats\":false}"
        });
        let out = src.join("backup.json");
        export_to_with_plugins(out.to_str().unwrap(), Some(plugins)).unwrap();
        let raw = fs::read_to_string(&out).unwrap();
        assert!(raw.contains("ls2:stats:foo"), "插件 storage 應寫進備份");

        let pv = preview_import(out.to_str().unwrap()).unwrap();
        assert_eq!(pv.plugin_count, 2);
        assert!(pv.has_plugins);
        std::env::remove_var("LEARNINGSYSTEM_HOME");

        let dst = temp_root("plugins-dst");
        std::env::set_var("LEARNINGSYSTEM_HOME", &dst);
        let summary = import_from(out.to_str().unwrap()).unwrap();
        let got = summary.plugins.expect("匯入摘要應帶回插件 storage");
        assert_eq!(got["ls2:stats:foo"], "{\"n\":1}");
        assert_eq!(got["ls2:plugins"], "{\"enabled:stats\":false}");
        std::env::remove_var("LEARNINGSYSTEM_HOME");
    }
}
