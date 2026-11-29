// 資料結構定義 — 遵循「資料不寫死」原則
// 科目、年級、考試、錯因、標籤皆為可擴充；所有 ID 用字串，避免型別綁死。

use serde::{Deserialize, Serialize};

/// 錯因類型。使用者可自訂新增，所以不是 enum，而是開放字串 + 預設值。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ErrorCause {
    pub id: String,
    pub name: String, // 例：「忘記」「觀念不懂」「粗心」，使用者可自訂
    pub color: Option<String>,
}

/// 使用者自訂的科目（不寫死國英數自社）。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Subject {
    pub id: String,
    pub name: String, // 例：「數學」
    pub color: Option<String>,
    pub sort_order: i32,
}

/// 標籤／資料夾，可多層（parent_id）。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Tag {
    pub id: String,
    pub name: String,
    pub parent_id: Option<String>,
    pub color: Option<String>,
}

/// 題型。選擇題存選項；計算／填充題讓使用者輸入答案。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum QuestionType {
    Choice {
        options: Vec<String>,   // 選項文字
        answer_index: i32,      // 正確答案所在的選項 index（-1 表示尚未設定）
    },
    FillIn,                     // 計算／填充題，答案為開放字串
}

/// 重做／測驗時使用者實際作答的內容。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum UserAnswer {
    Choice { selected_index: i32 },
    Text { text: String },
}

/// 舊資料沒有 `kind` 欄位時，一律當成錯題。
fn default_entry_kind() -> String {
    "wrong".to_string()
}

/// 記事本的一筆：預設是錯題，也可以是純知識筆記。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Question {
    pub id: String,
    pub subject_id: String,
    /// 記事類型：`wrong`（錯題）或 `note`（知識筆記，例：新學到的成語）。
    /// 舊資料沒有這個欄位，一律視為錯題。
    #[serde(default = "default_entry_kind")]
    pub kind: String,
    pub exam_name: String,          // 考試名稱（例：八上第二次段考）
    pub exam_date: Option<String>,  // ISO 8601 日期，例：2026-11-20

    /// 題目文字。可能為空（若來源是圖片，主要靠 image_path 或 OCR 文字）。
    pub prompt: String,
    /// 題目圖片路徑（貼上的截圖／照片）。可能同時存在多張。
    pub images: Vec<String>,
    /// OCR 從圖片擷取的文字，供人工修正後回填到 prompt 或 answers。
    pub ocr_text: Option<String>,

    /// 題型與其結構化答案。
    pub qtype: QuestionType,
    /// 正確答案文字（填充題用；選擇題也可放備註）。
    pub correct_answer: String,
    /// 我寫的答案（文字形式，用於紀錄）。
    pub my_answer: String,

    pub error_cause_ids: Vec<String>, // 對應 ErrorCause.id，可多選
    pub important: bool,
    pub tag_ids: Vec<String>,         // 對應 Tag.id

    /// 錯題出現的次數（重做時答錯會 +1，用於統計弱點）。
    pub wrong_count: i32,
    /// 連續答對次數（達門檻後淡出複習池）。
    pub correct_streak: i32,
    /// 間隔重複：下次該複習的日期（YYYY-MM-DD）；空字串＝還沒排過。
    #[serde(default)]
    pub next_review_at: String,
    /// 目前的複習間隔（天）。
    #[serde(default)]
    pub interval_days: i32,
    /// 上次複習的日期（YYYY-MM-DD）。
    #[serde(default)]
    pub last_reviewed_at: String,
    /// 是否已淡出複習池（淡出後仍可搜尋、瀏覽，只是不主動出現在重做）。
    pub retired: bool,

    pub created_at: String, // ISO 8601
    pub updated_at: String,
}

/// AI 針對弱點生成的練習題，獨立於原錯題本。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DrillQuestion {
    pub id: String,
    pub subject_id: String,
    /// 來源弱點描述（例：「分式的加減通分」）。
    pub weakness: String,
    /// 題目文字。
    #[serde(default)]
    pub prompt: String,
    pub qtype: QuestionType,
    pub correct_answer: String,
    pub explanation: String,
    pub created_at: String,
    /// 答對/答錯次數，用於淡出。
    pub correct_streak: i32,
    pub wrong_count: i32,
}

/// 行事曆／日記的一天。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiaryEntry {
    /// 日期，ISO 8601，例：2026-11-24
    pub date: String,
    /// 「預計讀什麼」自由書寫。
    pub plan_text: String,
    /// 「當天實際讀了什麼」自由書寫。
    pub actual_text: String,
    /// 任務清單（可勾完成）。
    pub tasks: Vec<DiaryTask>,
    /// 時間軸：當天實際做了哪些時段。
    #[serde(default)]
    pub time_blocks: Vec<TimeBlock>,
    pub updated_at: String,
}

/// 時間軸的一個時段（例：19:00–20:30 數學 3-2）。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TimeBlock {
    pub id: String,
    /// HH:MM
    pub start: String,
    /// HH:MM
    pub end: String,
    #[serde(default)]
    pub text: String,
    /// 選填：連結到進度格子，用來算每科時數。
    #[serde(default)]
    pub subject_id: String,
    #[serde(default)]
    pub track_id: String,
    #[serde(default)]
    pub cell_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiaryTask {
    pub id: String,
    pub text: String,
    pub done: bool,
}

/// 進度條上的一個格子：一格代表一個進度（例：2-1 分式）。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ProgressCell {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub done: bool,
    /// 勾選時間（ISO 8601）；空字串代表沒記錄
    #[serde(default)]
    pub done_at: String,
}

/// 一條進度條（例：學校進度、作業進度、複習進度）。
/// 每條進度條有自己的格子，不共用。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct ProgressTrack {
    pub id: String,
    pub name: String,
    /// 所屬資料夾（空字串＝未分組）
    #[serde(default)]
    pub folder: String,
    pub cells: Vec<ProgressCell>,
    /// 子進度條（例：作業進度 → 習作、講義）。有子進度時這條就變成「分類」。
    #[serde(default)]
    pub children: Vec<ProgressTrack>,
    /// 這條進度要跟哪一條比對（存對方的 track id）；空字串＝不比對。
    #[serde(default)]
    pub linked_track_id: String,
    /// 比對方式：label（逐格名稱）／count（只比數量）／percent（比百分比）
    #[serde(default)]
    pub link_mode: String,
}

/// 一個科目的進度看板（多條進度條）。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct SubjectProgress {
    pub subject_id: String,
    pub tracks: Vec<ProgressTrack>,
    /// 這個科目底下的資料夾（可以空著，等之後再放進度條）
    #[serde(default)]
    pub folders: Vec<String>,
}

/// 所有科目的進度看板。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct ProgressBoard {
    pub subjects: Vec<SubjectProgress>,
}

/// 課表的一格：星期幾、第幾節、科目名稱。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TimetableSlot {
    /// 1＝週一 … 5＝週五
    pub day: u8,
    /// 1～8
    pub period: i32,
    pub subject: String,
}

/// 一週課表（自動從學校網站抓，或手動填）。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Timetable {
    /// 班級代碼，例：203
    pub class_code: String,
    /// `auto`（學校網站）或 `manual`（手動填）
    pub source: String,
    pub updated_at: String,
    pub slots: Vec<TimetableSlot>,
}

/// 上課紀錄：某一節課老師教了什麼（與日記的「自己讀了什麼」分開）。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClassLog {
    pub id: String,
    /// 日期，ISO 8601，例：2026-11-25
    pub date: String,
    /// 節次 1～8；0 表示未指定。
    #[serde(default)]
    pub period: i32,
    pub subject_id: String,
    /// 教到哪裡／教了什麼。
    pub content: String,
    /// 作業、小考提醒（可留空）。
    #[serde(default)]
    pub homework: String,
    /// 這節是否已複習。
    #[serde(default)]
    pub reviewed: bool,
    pub created_at: String,
    pub updated_at: String,
}

/// 弱點分析的結果（AI 生成，可供使用者參考）。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WeaknessReport {
    pub id: String,
    pub subject_id: String,
    /// 弱點描述。
    pub weakness: String,
    /// 相關的錯題 id。
    pub related_question_ids: Vec<String>,
    /// AI 給的說明／建議。
    pub explanation: String,
    /// 弱點嚴重程度，0.0～1.0。
    pub severity: f32,
    pub created_at: String,
}

/// 課本（PDF 匯入後抽取的文字內容）。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Textbook {
    pub id: String,
    pub subject_id: String,
    pub title: String,
    /// 原始 PDF 路徑（僅供參考，不保證檔案仍存在）。
    pub source_path: String,
    /// 匯入時複製到資料夾內的 PDF（`<資料夾>/pdfs/<id>.pdf`）。
    /// 分析時用它把頁面轉成圖片餵給模型；空字串代表沒有副本。
    #[serde(default)]
    pub pdf_file: String,
    pub page_count: i32,
    pub pages: Vec<TextbookPage>,
    pub imported_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextbookPage {
    pub page_no: i32,
    pub text: String,
}

/// 使用者個人資料（年級、下一次段考、大型考試）。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct UserProfile {
    /// 例：國二、高二；可為 None（使用者跳過）。
    pub grade: Option<String>,
    /// 下一次段考名稱，例：八上第三次段考。
    pub next_exam_name: String,
    /// 段考日期（ISO 8601），可能不只一天。
    pub next_exam_dates: Vec<String>,
    /// 大型考試名稱，例：115 會考、學測。
    pub big_exam_name: String,
    /// 大型考試日期（ISO 8601），可能不只一天。
    pub big_exam_dates: Vec<String>,
    /// 設定年級時的學年度起始年（9 月為界）；0 表示尚未記錄。
    pub grade_school_year: i32,
    /// 已祝賀過的段考 key（日期字串），避免重複跳出。
    pub exam_congrats_shown_for: String,
    /// 是否完成首次歡迎流程。
    pub onboarding_completed: bool,
}

/// 整個 App 的資料檔結構（匯出／匯入用）。
/// `#[serde(default)]` 確保舊版資料檔缺少新欄位時仍可讀取（向後相容）。
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct AppData {
    pub version: u32,
    pub subjects: Vec<Subject>,
    pub error_causes: Vec<ErrorCause>,
    pub tags: Vec<Tag>,
    pub questions: Vec<Question>,
    pub drills: Vec<DrillQuestion>,
    pub diary_entries: Vec<DiaryEntry>,
    /// 上課紀錄（每節課一筆）。
    pub class_logs: Vec<ClassLog>,
    /// 一週課表（用來帶出每天的節次與科目）。
    pub timetable: Timetable,
    /// 各科進度看板。
    pub progress_board: ProgressBoard,
    pub weakness_reports: Vec<WeaknessReport>,
    pub textbooks: Vec<Textbook>,
    pub profile: UserProfile,
}
#[cfg(test)]
mod tests {
    use super::*;

    fn base_question_json(qtype: &str) -> String {
        format!(
            r#"{{
                "id":"q1","subject_id":"s1","exam_name":"段考","exam_date":null,
                "prompt":"1+1=?","images":[],"ocr_text":null,
                "qtype":{qtype},
                "correct_answer":"2","my_answer":"3",
                "error_cause_ids":[],"important":false,"tag_ids":[],
                "wrong_count":0,"correct_streak":0,"retired":false,
                "created_at":"","updated_at":""
            }}"#
        )
    }

    /// 迴歸探針：qtype 必須是巢狀物件，不能再被 flatten 到最外層。
    #[test]
    fn qtype_is_nested_fill_in() {
        let q: Question =
            serde_json::from_str(&base_question_json(r#"{"type":"fill_in"}"#)).unwrap();
        assert!(matches!(q.qtype, QuestionType::FillIn));
    }

    #[test]
    fn qtype_is_nested_choice() {
        let q: Question = serde_json::from_str(&base_question_json(
            r#"{"type":"choice","options":["1","2"],"answer_index":1}"#,
        ))
        .unwrap();
        match q.qtype {
            QuestionType::Choice {
                options,
                answer_index,
            } => {
                assert_eq!(options, vec!["1", "2"]);
                assert_eq!(answer_index, 1);
            }
            _ => panic!("應為選擇題"),
        }
    }

    /// 舊資料檔沒有 textbooks 欄位時仍要能讀（向後相容）。
    #[test]
    fn question_without_kind_defaults_to_wrong() {
        let json = format!(
            r#"{{"id":"q1","subject_id":"s1","exam_name":"","exam_date":null,
                "prompt":"成語：罄竹難書","images":[],"ocr_text":null,
                "qtype":{{"type":"fill_in"}},
                "correct_answer":"形容罪狀極多","my_answer":"",
                "error_cause_ids":[],"important":false,"tag_ids":[],
                "wrong_count":0,"correct_streak":0,"retired":false,
                "created_at":"","updated_at":""}}"#
        );
        let q: Question = serde_json::from_str(&json).unwrap();
        assert_eq!(q.kind, "wrong");
    }

    #[test]
    fn question_without_review_schedule_is_readable() {
        let json = r#"{"id":"q1","subject_id":"s1","exam_name":"","exam_date":null,
            "prompt":"1+1","images":[],"ocr_text":null,
            "qtype":{"type":"fill_in"},"correct_answer":"2","my_answer":"",
            "error_cause_ids":[],"important":false,"tag_ids":[],
            "wrong_count":1,"correct_streak":0,"retired":false,
            "created_at":"","updated_at":""}"#;
        let q: Question = serde_json::from_str(json).unwrap();
        assert_eq!(q.next_review_at, "");
        assert_eq!(q.interval_days, 0);
    }

    #[test]
    fn class_log_defaults_optional_fields() {
        let json = r#"{"id":"c1","date":"2026-11-25","subject_id":"s1",
                       "content":"3-2 分式的加減","created_at":"","updated_at":""}"#;
        let log: ClassLog = serde_json::from_str(json).unwrap();
        assert_eq!(log.period, 0);
        assert!(log.homework.is_empty());
        assert!(!log.reviewed);
    }

    #[test]
    fn appdata_defaults_missing_new_fields() {        let json = r#"{
            "version":1,"subjects":[],"error_causes":[],"tags":[],
            "questions":[],"drills":[],"diary_entries":[],"weakness_reports":[]
        }"#;
        let data: AppData = serde_json::from_str(json).unwrap();
        assert!(data.textbooks.is_empty());
        assert!(data.class_logs.is_empty());
        assert!(!data.profile.onboarding_completed);
        assert!(data.profile.next_exam_dates.is_empty());
    }
}
