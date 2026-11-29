// AI 任務的實際執行：所有呼叫都走 OpenAI-compatible /chat/completions。
// 本地 Ollama 與外部 API 用同一套 HTTP 呼叫，差別只在 base_url 與 api_key。

use crate::ai::{AiProvider, AiSettings, AiTask};
pub use crate::ai::AiResult;
use serde_json::{json, Value};

/// 單次請求（指定一把 key；None 表示不帶 Authorization）。
async fn send_once(
    client: &reqwest::Client,
    url: &str,
    body: &Value,
    key: Option<&str>,
) -> Result<String, (Option<u16>, String)> {
    let mut req = client.post(url).json(body);
    if let Some(k) = key {
        if !k.trim().is_empty() {
            req = req.bearer_auth(k.trim());
        }
    }

    let resp = req
        .send()
        .await
        .map_err(|e| (None, format!("AI 請求失敗: {e}")))?;
    let status = resp.status();
    let json_val: Value = resp.json().await.map_err(|e| {
        (
            Some(status.as_u16()),
            format!("AI 回應解析失敗 (status {status}): {e}"),
        )
    })?;

    if !status.is_success() {
        return Err((
            Some(status.as_u16()),
            format!("AI API 回傳錯誤 (status {status}): {json_val}"),
        ));
    }

    let message = json_val
        .get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c| c.get("message"));

    // 一般模型用 content；GLM 等推理模型在 token 被截斷時可能只有 reasoning_content
    message
        .and_then(|m| m.get("content"))
        .and_then(|c| c.as_str())
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            message
                .and_then(|m| m.get("reasoning_content"))
                .and_then(|c| c.as_str())
        })
        .map(|s| s.to_string())
        .ok_or_else(|| (None, format!("無法從 AI 回應提取內容: {json_val}")))
}

/// 呼叫 OpenAI-compatible 的 /chat/completions。
/// 若 provider 設定多把 key，遇到 429／401／402／403 會自動換下一把。
async fn chat_completion(
    provider: &AiProvider,
    model: &str,
    system: &str,
    user: &str,
    images: &[String], // base64 資料 URI，例如 "data:image/png;base64,..."
) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(600))
        .build()
        .map_err(|e| format!("建立 HTTP client 失敗: {e}"))?;
    let url = format!(
        "{}/chat/completions",
        provider.base_url.trim_end_matches('/')
    );

    // 組建訊息：有圖片時用 multimodal 格式（OpenAI vision 格式，Ollama 也支援）。
    let user_content: Value = if images.is_empty() {
        json!(user)
    } else {
        let mut parts: Vec<Value> = vec![json!({"type": "text", "text": user})];
        for img in images {
            parts.push(json!({
                "type": "image_url",
                "image_url": {"url": img}
            }));
        }
        json!(parts)
    };

    let body = json!({
        "model": model,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user_content}
        ],
        "temperature": 0.2,
    });

    let keys = provider.keys();
    let attempts: Vec<Option<&str>> = if keys.is_empty() {
        vec![None]
    } else {
        keys.into_iter().map(Some).collect()
    };

    let mut last_err = String::new();
    for (i, key) in attempts.iter().enumerate() {
        match send_once(&client, &url, &body, *key).await {
            Ok(text) => return Ok(text),
            Err((status, msg)) => {
                // 額度／速率／認證問題才換 Key；其他錯誤（400、404…）換 Key 也沒用
                let retryable =
                    matches!(status, Some(429) | Some(401) | Some(402) | Some(403));
                if retryable && i + 1 < attempts.len() {
                    last_err = msg;
                    continue;
                }
                return Err(if attempts.len() > 1 {
                    format!("{msg}（已嘗試 {} / {} 把 Key）", i + 1, attempts.len())
                } else {
                    msg
                });
            }
        }
    }
    Err(format!("所有 Key 都失敗：{last_err}"))
}

/// 把模型回應的字串嘗試解析成 JSON（去除 markdown code fence；
/// 若 JSON 夾在說明文字中，也會擷取第一個 { 到最後一個 } 再試）。
fn parse_json(text: &str) -> Option<Value> {
    let cleaned = text
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim()
        .to_string();
    if let Ok(v) = serde_json::from_str::<Value>(&cleaned) {
        return Some(v);
    }
    let start = cleaned.find('{')?;
    let end = cleaned.rfind('}')?;
    if end > start {
        serde_json::from_str(&cleaned[start..=end]).ok()
    } else {
        None
    }
}

/// 執行一個 AI 任務。settings 決定用哪個 provider/model。
pub async fn run_task(
    settings: &AiSettings,
    task: AiTask,
    system: &str,
    user: &str,
    images: &[String],
) -> Result<AiResult, String> {
    // 找出這個任務該用的 provider + model
    let (pid, model) = match task {
        AiTask::Ocr => (
            settings.task_config.ocr_provider_id.as_deref(),
            settings.task_config.ocr_model.as_deref(),
        ),
        AiTask::Grade => (
            settings.task_config.grade_provider_id.as_deref(),
            settings.task_config.grade_model.as_deref(),
        ),
        AiTask::WeaknessAnalysis => (
            settings.task_config.weakness_provider_id.as_deref(),
            settings.task_config.weakness_model.as_deref(),
        ),
        AiTask::GenerateQuestions => (
            settings.task_config.generate_provider_id.as_deref(),
            settings.task_config.generate_model.as_deref(),
        ),
    };

    let (pid, model) = match (pid, model) {
        (Some(p), Some(m)) => (p, m),
        _ => return Err(format!("AI 任務 {:?} 尚未設定 provider/model", task)),
    };

    let provider = settings
        .providers
        .iter()
        .find(|p| p.id == pid)
        .ok_or_else(|| format!("找不到 provider: {pid}"))?;

    let text = chat_completion(provider, model, system, user, images).await?;
    let json = parse_json(&text);

    Ok(AiResult {
        text,
        json,
        model_used: model.to_string(),
        provider_used: provider.name.clone(),
    })
}

// ---- 任務的 system prompt 與輸入組裝 ----

pub fn ocr_prompt() -> (&'static str, String) {
    (
        "你是一個題目 OCR 助手。從使用者提供的圖片中辨識題目文字、選項與答案，輸出 JSON。",
        "請從圖片中辨識：\n\
         - prompt: 題目文字\n\
         - options: 選項陣列（選擇題用，非選擇題給空陣列）\n\
         - answer: 正確答案文字\n\
         只輸出 JSON，格式：\n\
         {\"prompt\": \"...\", \"options\": [\"...\"], \"answer\": \"...\"}\n\
         若無把握請留空字串，不要編造。".to_string(),
    )
}

/// 答案比對。回傳 JSON: {correct: bool, reason: string}
pub fn grade_prompt(correct: &str, mine: &str, question: &str) -> (&'static str, String) {
    (
        "你是嚴謹的數學/學科助教，負責判定使用者答案是否正確。",
        format!(
            "題目：{question}\n\
             正確答案：{correct}\n\
             使用者答案：{mine}\n\
             \n\
             判斷使用者答案是否與正確答案「數學上等價」（如 3/4 = 0.75 等價算對）。\n\
             只輸出 JSON：\n\
             {{\"correct\": true/false, \"reason\": \"簡短理由\"}}"
        ),
    )
}

#[cfg(test)]
mod tests {
    use super::parse_json;

    /// 迴歸探針：模型常把 JSON 包在 ```json fence 裡。
    #[test]
    fn parses_fenced_json() {
        let v = parse_json("```json\n{\"correct\": true}\n```").unwrap();
        assert_eq!(v.get("correct").and_then(|x| x.as_bool()), Some(true));
    }

    /// 迴歸探針：JSON 夾在說明文字中間時也要能擷取。
    #[test]
    fn parses_json_inside_prose() {
        let v = parse_json("好的，結果如下：\n{\"correct\": false, \"reason\": \"錯\"}\n請參考。")
            .unwrap();
        assert_eq!(v.get("correct").and_then(|x| x.as_bool()), Some(false));
    }

    #[test]
    fn rejects_non_json() {
        assert!(parse_json("這不是 JSON").is_none());
    }
}