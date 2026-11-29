// AI 串接抽象層
// 所有 AI 功能都走這裡。支援本地 Ollama 與通用 OpenAI-compatible 外部 API。
// 每個「任務」（OCR / 答案比對 / 弱點分析 / 出題）可獨立指定模型設定。

use serde::{Deserialize, Serialize};

/// AI 供應商設定。
/// 本地走 Ollama（OpenAI-compatible，base URL 例：http://localhost:11434/v1），
/// 外部走通用 OpenAI-compatible（填 base URL + API key）。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiProvider {
    pub id: String,
    pub name: String,
    /// OpenAI-compatible 的 base URL，例：
    /// - 本地 Ollama: http://localhost:11434/v1
    /// - 外部: https://api.openai.com/v1 等
    pub base_url: String,
    /// API key（單把；保留給舊設定相容）。
    pub api_key: Option<String>,
    /// 多把 API key，遇到 429／401／402／403 會自動輪替。
    #[serde(default)]
    pub api_keys: Vec<String>,
    /// 此供應商可用的模型清單。
    pub models: Vec<String>,
}

impl AiProvider {
    /// 回傳所有可用的 key（去空白、去空字串）。
    /// 若 `api_keys` 為空，就退回舊的單把 `api_key`。
    pub fn keys(&self) -> Vec<&str> {
        let mut out: Vec<&str> = self
            .api_keys
            .iter()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .collect();
        if out.is_empty() {
            if let Some(k) = self.api_key.as_deref() {
                let k = k.trim();
                if !k.is_empty() {
                    out.push(k);
                }
            }
        }
        out
    }
}

/// AI 任務類型。
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AiTask {
    /// 從圖片 OCR 出題目文字。
    Ocr,
    /// 比對使用者答案與正確答案是否等價。
    Grade,
    /// 根據錯題 + 課本範圍分析弱點。
    WeaknessAnalysis,
    /// 從弱點處出題。
    GenerateQuestions,
}

/// 每個任務使用哪個供應商、哪個模型。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AiTaskConfig {
    pub ocr_provider_id: Option<String>,
    pub ocr_model: Option<String>,
    pub grade_provider_id: Option<String>,
    pub grade_model: Option<String>,
    pub weakness_provider_id: Option<String>,
    pub weakness_model: Option<String>,
    pub generate_provider_id: Option<String>,
    pub generate_model: Option<String>,
}

/// 整個 AI 設定檔。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AiSettings {
    pub providers: Vec<AiProvider>,
    pub task_config: AiTaskConfig,
}

/// AI 呼叫的抽象結果。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiResult {
    pub text: String,
    /// JSON 結構化輸出（若任務要求）。
    pub json: Option<serde_json::Value>,
    pub model_used: String,
    pub provider_used: String,
}

/// 回傳 AI 設定檔的路徑。
/// - 可攜模式（`LEARNINGSYSTEM_HOME` 或執行檔旁有 `portable.txt`）：與資料放同一個資料夾
/// - 一般：Linux `~/.config/learningsystem/ai_settings.json`，macOS／Windows 用平台設定目錄
pub fn settings_path() -> Result<std::path::PathBuf, String> {
    if let Some(root) = crate::storage::env_root().or_else(crate::storage::portable_root) {
        std::fs::create_dir_all(&root).map_err(|e| format!("無法建立 AI 設定目錄: {e}"))?;
        return Ok(root.join("ai_settings.json"));
    }
    let dir = config_dir().join("learningsystem");
    std::fs::create_dir_all(&dir).map_err(|e| format!("無法建立 AI 設定目錄: {e}"))?;
    Ok(dir.join("ai_settings.json"))
}

/// 取得平台設定目錄；若環境變數不可用則 fallback。
fn config_dir() -> std::path::PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Some(p) = std::env::var_os("APPDATA") {
            return std::path::PathBuf::from(p);
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(home) = std::env::var_os("HOME") {
            return std::path::PathBuf::from(home).join("Library/Application Support");
        }
    }
    if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME") {
        if !xdg.trim().is_empty() {
            return std::path::PathBuf::from(xdg);
        }
    }
    if let Some(home) = std::env::var_os("HOME") {
        return std::path::PathBuf::from(home).join(".config");
    }
    std::path::PathBuf::from(".")
}

/// 讀取 AI 設定；檔案不存在時回傳預設值。
pub fn load_settings() -> Result<AiSettings, String> {
    let path = settings_path()?;
    if !path.exists() {
        return Ok(AiSettings::default());
    }
    let raw = std::fs::read_to_string(&path).map_err(|e| format!("讀取 AI 設定失敗: {e}"))?;
    serde_json::from_str(&raw).map_err(|e| format!("AI 設定格式錯誤: {e}"))
}

/// 儲存 AI 設定（含 API key，權限 0600）。
pub fn save_settings(settings: &AiSettings) -> Result<(), String> {
    let path = settings_path()?;
    let raw = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("序列化 AI 設定失敗: {e}"))?;
    std::fs::write(&path, raw).map_err(|e| format!("寫入 AI 設定失敗: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // 內含 API key，只給自己讀寫
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

/// 解析 task_config，回傳 (provider, model)。
/// 若該任務未設定，回傳 None，呼叫端要決定如何 fallback。
pub fn resolve_model(
    settings: &AiSettings,
    task: AiTask,
) -> Option<(&AiProvider, &str)> {
    let cfg = &settings.task_config;
    let (pid, model) = match task {
        AiTask::Ocr => (&cfg.ocr_provider_id, &cfg.ocr_model),
        AiTask::Grade => (&cfg.grade_provider_id, &cfg.grade_model),
        AiTask::WeaknessAnalysis => (&cfg.weakness_provider_id, &cfg.weakness_model),
        AiTask::GenerateQuestions => (&cfg.generate_provider_id, &cfg.generate_model),
    };
    let pid = pid.as_ref()?;
    let model = model.as_ref()?;
    let provider = settings.providers.iter().find(|p| &p.id == pid)?;
    Some((provider, model.as_str()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn provider(api_key: Option<&str>, api_keys: Vec<&str>) -> AiProvider {
        AiProvider {
            id: "p".into(),
            name: "test".into(),
            base_url: "http://localhost".into(),
            api_key: api_key.map(|s| s.to_string()),
            api_keys: api_keys.into_iter().map(|s| s.to_string()).collect(),
            models: vec!["m".into()],
        }
    }

    /// 多把 Key 優先，且會去掉空白與空字串。
    #[test]
    fn keys_prefers_multi_and_trims() {
        let p = provider(Some("single"), vec![" k1 ", "", "k2"]);
        assert_eq!(p.keys(), vec!["k1", "k2"]);
    }

    /// 沒有多把 Key 時，退回舊的單把欄位。
    #[test]
    fn keys_falls_back_to_single() {
        let p = provider(Some(" single "), vec![]);
        assert_eq!(p.keys(), vec!["single"]);
    }

    /// 本地 Ollama 沒有 Key 時回傳空陣列。
    #[test]
    fn keys_empty_for_local() {
        let p = provider(None, vec![]);
        assert!(p.keys().is_empty());
    }
}