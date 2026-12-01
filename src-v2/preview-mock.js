// v2 瀏覽器預覽用的假後端。桌機（Tauri）不會啟用。
// localStorage 持久化；?fresh=1 清掉假資料、?onboarding=1 重新看引導。
(function () {
  const isLocalPreview =
    location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  if (window.__TAURI__ || !isLocalPreview) return;

  const KEY_DATA = 'ls2-mock-data';
  const KEY_AI = 'ls2-mock-ai';
  const params = new URLSearchParams(location.search);
  if (params.get('fresh') === '1') { localStorage.removeItem(KEY_DATA); localStorage.removeItem(KEY_AI); }

  const uid = () => (crypto.randomUUID && crypto.randomUUID()) ||
    'mock-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const now = () => new Date().toISOString();
  const dateOffset = d => {
    const t = new Date(); t.setDate(t.getDate() + d);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  };

  function defaultData() {
    const subs = ['國文', '英文', '數學', '自然', '社會'].map(n => ({ id: uid(), name: n }));
    const byName = n => subs.find(s => s.name === n).id;
    const causes = [
      { id: uid(), name: '粗心' },
      { id: uid(), name: '觀念不懂' },
      { id: uid(), name: '忘記' },
    ];
    const tags = [
      { id: uid(), name: '段考範圍', parentId: null },
      { id: uid(), name: '觀念', parentId: null },
    ];
    const questions = [
      {
        id: uid(), subject_id: byName('數學'), kind: 'wrong',
        exam_name: '八上第二次段考', exam_date: dateOffset(-14),
        prompt: '解方程式：2x + 5 = 17，x = ？', images: [], ocr_text: null,
        qtype: { type: 'fill_in' }, correct_answer: '6', my_answer: '5',
        error_cause_ids: [causes[0].id], important: true, tag_ids: [tags[0].id],
        wrong_count: 2, correct_streak: 0, retired: false,
        next_review_at: dateOffset(0), interval_days: 1, last_reviewed_at: dateOffset(-1),
        created_at: now(), updated_at: now(),
      },
      {
        id: uid(), subject_id: byName('國文'), kind: 'wrong',
        exam_name: '八上第二次段考', exam_date: dateOffset(-14),
        prompt: '「愛蓮說」的作者是誰？', images: [], ocr_text: null,
        qtype: { type: 'choice', options: ['周敦頤', '陶淵明', '李白', '杜甫'], answer_index: 0 },
        correct_answer: '周敦頤', my_answer: '陶淵明',
        error_cause_ids: [causes[1].id], important: false, tag_ids: [tags[1].id],
        wrong_count: 1, correct_streak: 1, retired: false,
        next_review_at: dateOffset(3), interval_days: 3, last_reviewed_at: dateOffset(0),
        created_at: now(), updated_at: now(),
      },
      {
        id: uid(), subject_id: byName('英文'), kind: 'wrong',
        exam_name: '平時考', exam_date: dateOffset(-4),
        prompt: 'He ____ (go) to school every day.', images: [], ocr_text: null,
        qtype: { type: 'fill_in' }, correct_answer: 'goes', my_answer: 'go',
        error_cause_ids: [causes[2].id], important: false, tag_ids: [tags[0].id],
        wrong_count: 1, correct_streak: 0, retired: false,
        next_review_at: dateOffset(0), interval_days: 1, last_reviewed_at: dateOffset(-2),
        created_at: now(), updated_at: now(),
      },
      {
        id: uid(), subject_id: byName('國文'), kind: 'note',
        exam_name: '', exam_date: null,
        prompt: '罄竹難書', images: [], ocr_text: null,
        qtype: { type: 'fill_in' }, correct_answer: '形容罪狀極多，多到寫不完', my_answer: '他的惡行罄竹難書。',
        error_cause_ids: [], important: true, tag_ids: [],
        wrong_count: 0, correct_streak: 0, retired: false,
        next_review_at: '', interval_days: 0, last_reviewed_at: '',
        created_at: now(), updated_at: now(),
      },
    ];
    const onboarding = params.get('onboarding') === '1' ? false : true;
    return {
      version: 2,
      subjects: subs,
      error_causes: causes,
      tags,
      questions,
      diary_entries: [{
        date: dateOffset(0),
        tasks: [{ id: uid(), text: '數學分式練習 10 題', done: false }],
        time_blocks: [
          { id: uid(), start: '19:00', end: '20:30', text: '數學 3-2', subject_id: byName('數學'), track_id: '', cell_id: '' },
          { id: uid(), start: '21:15', end: '21:55', text: '國文預習', subject_id: byName('國文'), track_id: '', cell_id: '' },
        ],
        actual_text: '今天讀了分式，卡在配方法。', updated_at: now(),
      }],
      progress_board: {
        subjects: [
          {
            subject_id: byName('數學'),
            folders: ['學校', '作業'],
            tracks: [
              {
                id: uid(), name: '課本', folder: '學校',
                cells: [
                  { id: uid(), label: '3-2 利用十字交乘法因式分解', done: true, done_at: now() },
                  { id: uid(), label: '4-1 因式分解解一元二次方程式', done: true, done_at: now() },
                  { id: uid(), label: '4-2 配方法解一元二次方程式', done: false, done_at: '' },
                  { id: uid(), label: '4-3 應用問題', done: false, done_at: '' },
                  { id: uid(), label: '5 統計資料處理', done: false, done_at: '' },
                ],
                children: [], linked_track_id: '', link_mode: 'label',
              },
              {
                id: uid(), name: '習作', folder: '作業',
                cells: [
                  { id: uid(), label: '3-2 利用十字交乘法因式分解', done: true, done_at: now() },
                  { id: uid(), label: '4-1 因式分解解一元二次方程式', done: false, done_at: '' },
                  { id: uid(), label: '4-2 配方法解一元二次方程式', done: false, done_at: '' },
                ],
                children: [], linked_track_id: '', link_mode: 'label',
              },
              {
                id: uid(), name: '講義', folder: '作業',
                cells: [
                  { id: uid(), label: '4-1 例題 1-5', done: false, done_at: '' },
                  { id: uid(), label: '4-2 例題 1-3', done: false, done_at: '' },
                ],
                children: [], linked_track_id: '', link_mode: 'label',
              },
            ],
          },
          {
            subject_id: byName('國文'),
            folders: ['學校'],
            tracks: [
              {
                id: uid(), name: '課本', folder: '學校',
                cells: [{ id: uid(), label: 'L7 張釋之執法', done: false, done_at: '' }],
                children: [], linked_track_id: '', link_mode: 'label',
              },
            ],
          },
        ],
      },
      class_logs: [], textbooks: [], weakness_reports: [], drills: [],
      profile: {
        grade: '國二',
        grade_school_year: 2026,
        next_exam_name: '八上第三次段考',
        next_exam_dates: [dateOffset(12), dateOffset(13)],
        big_exam_name: '',
        big_exam_dates: [],
        onboarding_completed: onboarding,
        exam_congrats_shown_for: '',
      },
    };
  }

  const MOCK_PACK = {
    name: '八上三段進度包（數學）',
    version: '1.0.0',
    kind: 'content',
    applies: 'progress',
    content: {
      subject: '數學',
      folders: [
        {
          name: '學校',
          tracks: [{
            name: '課本',
            cells: [
              '3-1 乘法公式',
              '3-2 利用十字交乘法因式分解',
              '4-1 因式分解解一元二次方程式',
              '4-2 配方法解一元二次方程式',
              '4-3 應用問題',
              '5 統計資料處理',
            ],
          }],
        },
        {
          name: '作業',
          tracks: [{
            name: '習作',
            cells: [
              '3-1 乘法公式',
              '3-2 利用十字交乘法因式分解',
              '4-1 因式分解解一元二次方程式',
            ],
          }],
        },
        {
          name: '複習',
          tracks: [{
            name: '複習卷',
            cells: ['複習卷 1', '複習卷 2'],
          }],
        },
      ],
    },
  };

  function defaultAi() {
    return {
      providers: [{
        id: uid(), name: '本地 Ollama',
        base_url: 'http://localhost:11434/v1', api_key: null,
        api_keys: [], models: ['qwen3.5:0.8b', 'qwen3.5:2b', 'qwen3.5:4b', 'qwen3.5:9b'],
      }],
      task_config: {
        ocr_provider_id: null, ocr_model: null,
        grade_provider_id: null, grade_model: null,
      },
    };
  }

  let data;
  try { data = JSON.parse(localStorage.getItem(KEY_DATA)) || defaultData(); }
  catch { data = defaultData(); }
  let ai;
  try { ai = JSON.parse(localStorage.getItem(KEY_AI)) || defaultAi(); }
  catch { ai = defaultAi(); }

  const persistData = () => localStorage.setItem(KEY_DATA, JSON.stringify(data));
  const persistAi = () => localStorage.setItem(KEY_AI, JSON.stringify(ai));
  persistData(); persistAi();

  window.__V2_MOCK__ = {
    invoke(cmd, args = {}) {
      const respond = v => Promise.resolve(v);
      switch (cmd) {
        case 'get_data': return respond(data);
        case 'save_data': return respond(null);
        case 'get_ai_settings': return respond(ai);
        case 'save_ai_settings': ai = args.settings; persistAi(); return respond(null);

        case 'add_question': {
          const q = { ...args.q, id: uid(), created_at: now(), updated_at: now() };
          data.questions.push(q); persistData(); return respond(data);
        }
        case 'update_question': {
          const i = data.questions.findIndex(q => q.id === args.q.id);
          if (i >= 0) data.questions[i] = { ...data.questions[i], ...args.q, updated_at: now() };
          persistData(); return respond(data);
        }
        case 'delete_question': {
          data.questions = data.questions.filter(q => q.id !== args.id);
          persistData(); return respond(data);
        }
        case 'add_subject': {
          data.subjects.push({ id: uid(), name: args.name }); persistData(); return respond(data);
        }
        case 'update_subject': {
          const s = data.subjects.find(x => x.id === args.id);
          if (s) s.name = args.name;
          persistData(); return respond(data);
        }
        case 'delete_subject': {
          data.subjects = data.subjects.filter(s => s.id !== args.id);
          persistData(); return respond(data);
        }
        case 'add_error_cause': {
          data.error_causes.push({ id: uid(), name: args.name }); persistData(); return respond(data);
        }
        case 'add_tag': {
          data.tags.push({ id: uid(), name: args.name, parentId: args.parentId || null });
          persistData(); return respond(data);
        }

        case 'ocr_image':
          return respond({
            json: {
              prompt: '（AI OCR 假資料）请計算 3 + 5 × 2 = ？',
              options: ['11', '13', '16', 'None'],
              answer: 'B',
            },
            text: '',
          });
        case 'grade_answer':
          return respond({ json: { correct: true, reason: '（預覽模式：一律判定正確）' }, text: '' });

        case 'storage_info':
          return respond({
            data_path: '（瀏覽器預覽：localStorage）',
            backups_dir: '（瀏覽器預覽無備份）', backup_count: 0,
            questions: data.questions.length, drills: 0, diary: data.diary_entries.length,
            textbooks: 0, images_inline: 0, data_bytes: JSON.stringify(data).length,
            portable: false, env_override: false,
          });
        case 'pick_save_json': case 'pick_pdf':
          return respond(null);
        case 'pick_open_json':
          return respond('mock://content-pack');
        case 'read_text_file':
          if (args.path === 'mock://content-pack') {
            return respond(JSON.stringify(MOCK_PACK));
          }
          return Promise.reject(new Error('預覽模式沒有這個檔案'));
        case 'preview_import': case 'import_data': case 'export_data':
          return Promise.reject(new Error('瀏覽器預覽不支援匯出／匯入'));
        case 'list_ollama_models':
          return respond([]);
        default:
          return Promise.reject(new Error(`預覽模式沒有實作命令：${cmd}`));
      }
    },
  };
})();
