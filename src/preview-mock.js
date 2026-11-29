// preview-mock.js — 瀏覽器預覽專用。
// 只有在「本機 localhost 且沒有 Tauri 環境」時才生效；桌面版會跳過，完全不影響正式資料。
// 用途：用一般瀏覽器打開 index.html，即可預覽／截圖所有畫面。

const isLocalPreview =
  location.hostname === '127.0.0.1' || location.hostname === 'localhost';

if (!window.__TAURI__ && isLocalPreview) {
  const uuid = () =>
    (window.crypto?.randomUUID
      ? window.crypto.randomUUID()
      : 'preview-' + Math.random().toString(36).slice(2));

  // 週課表（預覽用，模仿陽明國中 203 班的結構）
  const TIMETABLE_ROWS = [
    ['國文', '生活科技', '本土語文', '國文', '國文'],
    ['公民', '國文', '國文', '體育', '數學'],
    ['數學', '數學', '音樂', '數學', '理化'],
    ['體育', '童軍', '資訊科技', '歷史', '表演藝術'],
    ['國際視野', '理化', '理化', '英語', '地理'],
    ['閱讀世界', '閱讀萬花筒', '視覺藝術', '健康教育', '英語'],
    ['社團活動', '家政', '英語', '輔導活動', '班級活動'],
    ['社團輔導', '數學輔導', '導師/歷史輔導', '英語輔導', '自然輔導'],
  ];
  const timetableSlots = [];
  TIMETABLE_ROWS.forEach((row, r) => row.forEach((subject, c) => {
    timetableSlots.push({ day: c + 1, period: r + 1, subject });
  }));

  const sample = {
    version: 1,
    subjects: [
      { id: 's1', name: '數學', color: null, sort_order: 0 },
      { id: 's2', name: '國文', color: null, sort_order: 1 },
      { id: 's3', name: '英文', color: null, sort_order: 2 },
      { id: 's4', name: '自然', color: null, sort_order: 3 },
      { id: 's5', name: '社會', color: null, sort_order: 4 },
    ],
    error_causes: [
      { id: 'c1', name: '忘記', color: null },
      { id: 'c2', name: '觀念不懂', color: null },
      { id: 'c3', name: '粗心', color: null },
    ],
    tags: [
      { id: 't1', name: '段考範圍', parent_id: null, color: null },
      { id: 't2', name: '分式', parent_id: null, color: null },
    ],
    questions: [
      {
        id: 'q1', subject_id: 's1', exam_name: '八上第二次段考', exam_date: '2026-11-20',
        prompt: '解方程式：2x + 5 = 17，x = ?', images: [], ocr_text: null,
        qtype: { type: 'fill_in' }, correct_answer: '6', my_answer: '5',
        error_cause_ids: ['c3'], important: true, tag_ids: ['t1'],
        wrong_count: 2, correct_streak: 0, retired: false,
        created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z',
      },
      {
        id: 'q2', subject_id: 's2', exam_name: '八上第二次段考', exam_date: '2026-11-21',
        prompt: '「愛蓮說」的作者是誰？', images: [], ocr_text: null,
        qtype: { type: 'choice', options: ['周敦頤', '陶淵明', '李白', '杜甫'], answer_index: 0 },
        correct_answer: '周敦頤', my_answer: '陶淵明',
        error_cause_ids: ['c2'], important: false, tag_ids: ['t1'],
        wrong_count: 1, correct_streak: 1, retired: false,
        created_at: '2026-11-21T10:00:00Z', updated_at: '2026-11-21T10:00:00Z',
      },
      {
        id: 'q3', subject_id: 's3', exam_name: '平時考', exam_date: '2026-11-18',
        prompt: 'He ___ (go) to school every day.', images: [], ocr_text: null,
        qtype: { type: 'fill_in' }, correct_answer: 'goes', my_answer: 'go',
        error_cause_ids: ['c1'], important: false, tag_ids: ['t1'],
        wrong_count: 3, correct_streak: 0, retired: false,
        created_at: '2026-11-18T10:00:00Z', updated_at: '2026-11-18T10:00:00Z',
      },
      {
        id: 'q4', subject_id: 's2', kind: 'note', exam_name: '', exam_date: null,
        prompt: '罄竹難書', images: [], ocr_text: null,
        qtype: { type: 'fill_in' },
        correct_answer: '形容罪狀極多，多到寫不完（罄：用盡）。',
        my_answer: '他的惡行罄竹難書。',
        error_cause_ids: [], important: true, tag_ids: ['t1'],
        wrong_count: 0, correct_streak: 0, retired: false,
        created_at: '2026-11-22T10:00:00Z', updated_at: '2026-11-22T10:00:00Z',
      },
    ],
    drills: [
      {
        id: 'd1', subject_id: 's1', weakness: '分式的通分與約分', prompt: '1/2 + 1/4 = ?',
        qtype: { type: 'fill_in' }, correct_answer: '3/4',
        explanation: '先找分母的最小公倍數 4，將 1/2 換成 2/4，再加 1/4。',
        created_at: '2026-11-22T10:00:00Z', correct_streak: 0, wrong_count: 0,
      },
      {
        id: 'd2', subject_id: 's1', weakness: '分式的通分與約分', prompt: '下列哪一個分式與 6/8 相等？',
        qtype: { type: 'choice', options: ['3/4', '2/3', '4/6', '5/8'], answer_index: 0 },
        correct_answer: '3/4', explanation: '6/8 分子分母同除以 2，得到 3/4。',
        created_at: '2026-11-22T10:00:00Z', correct_streak: 1, wrong_count: 1,
      },
    ],
    class_logs: [
      {
        id: 'cl1', date: '2026-11-25', period: 1, subject_id: 's1',
        content: '3-2 分式的加減', homework: '課本 p.82 第 1～10 題',
        reviewed: true, created_at: '2026-11-25T01:10:00Z', updated_at: '2026-11-25T01:10:00Z',
      },
      {
        id: 'cl2', date: '2026-11-25', period: 3, subject_id: 's2',
        content: '第九課 愛蓮說', homework: '背第一段、明天小考',
        reviewed: false, created_at: '2026-11-25T02:10:00Z', updated_at: '2026-11-25T02:10:00Z',
      },
      {
        id: 'cl4', date: '2026-11-24', period: 2, subject_id: 's3',
        content: 'Unit 5 Reading', homework: '練習本 p.31',
        reviewed: true, created_at: '2026-11-24T01:10:00Z', updated_at: '2026-11-24T01:10:00Z',
      },
    ],
    progress_board: {
      subjects: [
        {
          subject_id: 's1',
          tracks: [
            {
              id: 'pt1', name: '學校進度',
              cells: [
                { id: 'pc1', label: '2-1 分式', done: true, done_at: '2026-11-20T00:00:00Z' },
                { id: 'pc2', label: '2-2 分式的加減', done: true, done_at: '2026-11-22T00:00:00Z' },
                { id: 'pc3', label: '2-3 分式的乘除', done: true, done_at: '2026-11-24T00:00:00Z' },
                { id: 'pc4', label: '3-1 一元二次方程式', done: false, done_at: '' },
              ],
            },
            {
              id: 'pt2', name: '作業進度',
              cells: [
                { id: 'pc5', label: '習作 p.12–15', done: true, done_at: '2026-11-21T00:00:00Z' },
                { id: 'pc6', label: '講義 2-3', done: false, done_at: '' },
              ],
            },
            {
              id: 'pt3', name: '複習進度',
              cells: [
                { id: 'pc7', label: '2-1 分式', done: true, done_at: '2026-11-23T00:00:00Z' },
                { id: 'pc8', label: '2-2 分式的加減', done: false, done_at: '' },
                { id: 'pc9', label: '2-3 分式的乘除', done: false, done_at: '' },
              ],
            },
          ],
        },
      ],
    },
    timetable: {
      class_code: '203',
      source: 'auto',
      updated_at: '2026-11-24T00:00:00Z',
      slots: timetableSlots,
    },
    diary_entries: [
      {
        date: '2026-11-24', plan_text: '',
        actual_text: '完成分式練習 8 題，錯了 2 題（通分時粗心）。',
        tasks: [
          { id: 'dt1', text: '數學分式練習 10 題', done: true },
          { id: 'dt2', text: '國文愛蓮說注釋', done: false },
          { id: 'dt3', text: '英文單字 20 個', done: false },
        ],
        updated_at: '2026-11-24T20:00:00Z',
      },
    ],
    weakness_reports: [
      {
        id: 'w1', subject_id: 's1', weakness: '分式的通分與約分',
        related_question_ids: ['q1'],
        explanation: '你在分式運算中常忘記先通分，或通分後沒有化簡。建議先熟練最小公倍數，再練習 10 題通分。',
        severity: 0.82, created_at: '2026-11-22T10:00:00Z',
      },
    ],
    textbooks: [
      {
        id: 'tb1', subject_id: 's1', title: '國中數學 2上（預覽）',
        source_path: '/preview/math.pdf', pdf_file: '/preview/math.pdf', page_count: 3,
        pages: [
          { page_no: 1, text: '第一章 乘法公式\n(a+b)^2 = a^2 + 2ab + b^2' },
          { page_no: 2, text: '第二章 分式\n分式的加減需要先通分。' },
          { page_no: 3, text: '分式的乘除與約分。' },
        ],
        imported_at: '2026-11-20T10:00:00Z',
      },
    ],
    profile: {
      grade: '國二',
      grade_school_year: 2026,
      next_exam_name: '八上第三次段考',
      next_exam_dates: ['2026-11-25', '2026-11-26'],
      big_exam_name: '',
      big_exam_dates: [],
      exam_congrats_shown_for: '',
      onboarding_completed: false,
    },
  };

  const aiSettings = {
    providers: [
      {
        id: 'local-ollama', name: '本地 Ollama', base_url: 'http://localhost:11434/v1',
        api_key: null, api_keys: [],
        models: ['qwen3.5:0.8b', 'qwen3.5:2b', 'qwen3.5:4b', 'qwen3.5:9b'],
      },
      {
        id: 'nvidia-nim', name: 'NVIDIA NIM — GLM 5.3 Flash',
        base_url: 'https://integrate.api.nvidia.com/v1',
        api_key: null, api_keys: ['preview-key-1', 'preview-key-2'],
        models: ['z-ai/glm-5.3-flash'],
      },
      {
        id: 'google-gemini', name: 'Google Gemini（免費額度）',
        base_url: 'https://generativelanguage.googleapis.com/v1beta/openai',
        api_key: null, api_keys: ['preview-gemini-key'],
        models: [
          'gemini-3.5-flash-lite', 'gemini-3.8-flash',
          'gemini-3.1-flash-lite', 'gemma-4-31b-it',
        ],
      },
    ],
    task_config: {
      ocr_provider_id: 'local-ollama', ocr_model: 'qwen3.5:9b',
      grade_provider_id: 'local-ollama', grade_model: 'qwen3.5:9b',
      weakness_provider_id: 'local-ollama', weakness_model: 'qwen3.5:9b',
      generate_provider_id: 'local-ollama', generate_model: 'qwen3.5:9b',
    },
  };

  const params = new URLSearchParams(location.search);
  if (params.get('skipOnboarding') === '1') {
    sample.profile.onboarding_completed = true;
  }
  if (params.get('congrats') === '1') {
    // 預覽：段考剛考完，應跳出祝賀
    sample.profile.onboarding_completed = true;
    sample.profile.next_exam_dates = ['2026-11-20', '2026-11-21'];
    sample.profile.exam_congrats_shown_for = '';
  }
  if (params.get('advance') === '1') {
    // 預覽：上一個學年度是國二，應自動升為國三
    sample.profile.onboarding_completed = true;
    sample.profile.grade = '國二';
    sample.profile.grade_school_year = 2025;
  }

  const invoke = async (cmd, args = {}) => {
    switch (cmd) {
      case 'get_data':
        return sample;
      case 'get_ai_settings':
        return aiSettings;
      case 'current_data_path':
        return '(瀏覽器預覽模式 — 不會寫入檔案)';
      case 'storage_info':        return {
          root: '(瀏覽器預覽模式)',
          data_path: '(瀏覽器預覽模式 — 不會寫入檔案)',
          backups_dir: '(瀏覽器預覽模式)',
          portable: false,
          env_override: false,
          os: 'browser',
          data_bytes: 128 * 1024,
          backup_count: 3,
          questions: sample.questions.length,
          drills: sample.drills.length,
          diary: sample.diary_entries.length,
          textbooks: sample.textbooks.length,
          images_inline: 0,
        };
      case 'fetch_timetable':
        return {
          class_code: args.classCode || '203',
          source: 'auto',
          updated_at: new Date().toISOString(),
          slots: timetableSlots,
        };
      case 'preview_import':
        return {
          kind: 'backup',
          format: 2,
          app_version: '0.1.0',
          exported_at: '2026-11-25T00:00:00Z',
          source_os: 'linux',
          source_host: 'preview-laptop',
          questions: 12,
          drills: 4,
          diary: 9,
          textbooks: 1,
          subjects: 5,
          tags: 3,
          has_ai_settings: true,
          ai_providers: 2,
          grade: '國二',
          warnings: [],
        };
      case 'import_data':
        return {
          kind: 'backup',
          format: 2,
          questions: sample.questions.length,
          drills: sample.drills.length,
          diary: sample.diary_entries.length,
          backup_path: '(預覽模式：不會真的備份)',
        };
      case 'save_data':
        return null;
      case 'save_ai_settings':
        if (args.settings) Object.assign(aiSettings, args.settings);
        return null;
      case 'list_ollama_models':
        return ['qwen3.5:0.8b', 'qwen3.5:2b', 'qwen3.5:4b', 'qwen3.5:9b'];
      case 'pick_pdf':
      case 'pick_save_json':
      case 'pick_open_json':
        return null;
      case 'add_subject':
        if (sample.subjects.some(s => s.name === args.name)) {
          throw new Error(`已經有「${args.name}」這個科目了`);
        }
        sample.subjects.push({
          id: uuid(), name: args.name, color: null, sort_order: sample.subjects.length,
        });
        return sample;
      case 'update_subject': {
        const sub = sample.subjects.find(s => s.id === args.id);
        if (sub) sub.name = args.name;
        return sample;
      }
      case 'delete_subject': {
        const used = sample.questions.some(q => q.subject_id === args.id)
          || (sample.class_logs || []).some(l => l.subject_id === args.id);
        if (used) throw new Error('這個科目還有資料，不能刪除');
        sample.subjects = sample.subjects.filter(s => s.id !== args.id);
        return sample;
      }
      case 'add_error_cause':
        sample.error_causes.push({ id: uuid(), name: args.name, color: null });
        return sample;
      case 'add_tag':
        sample.tags.push({
          id: uuid(), name: args.name, parent_id: args.parentId || null, color: null,
        });
        return sample;
      case 'add_question': {
        const q = { ...args.q, id: uuid() };
        sample.questions.push(q);
        return sample;
      }
      case 'update_question': {
        const i = sample.questions.findIndex(q => q.id === args.q.id);
        if (i >= 0) sample.questions[i] = args.q;
        return sample;
      }
      case 'delete_question':
        sample.questions = sample.questions.filter(q => q.id !== args.id);
        return sample;
      case 'update_drill': {
        const i = sample.drills.findIndex(d => d.id === args.d.id);
        if (i >= 0) sample.drills[i] = args.d;
        return sample;
      }
      case 'delete_drill':
        sample.drills = sample.drills.filter(d => d.id !== args.id);
        return sample;
      case 'delete_weakness_report':
        sample.weakness_reports = sample.weakness_reports.filter(w => w.id !== args.id);
        return sample;
      case 'delete_textbook':
        sample.textbooks = sample.textbooks.filter(t => t.id !== args.id);
        return sample;
      case 'ocr_image':
        return {
          text: '{"prompt":"預覽題目：2x + 5 = 17","options":[],"answer":"6"}',
          json: { prompt: '預覽題目：2x + 5 = 17', options: [], answer: '6' },
          model_used: 'preview', provider_used: 'preview',
        };
      case 'grade_answer':
        return {
          text: '{"correct":true,"reason":"預覽模式：判定流程正常"}',
          json: { correct: true, reason: '預覽模式：判定流程正常' },
          model_used: 'preview', provider_used: 'preview',
        };
      case 'import_textbook':
        return sample;
      case 'analyze_weakness':
        return sample;
      case 'generate_drills':
        return sample;
      case 'export_data':
        return null;
      default:
        return sample;
    }
  };

  window.__TAURI__ = { core: { invoke } };
}
