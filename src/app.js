// app.js — 前端主邏輯
// 用 Tauri 的 invoke 跟 Rust 後端溝通；所有資料操作用 invoke。
// 採非框架寫法：每個 view 一個渲染函式，資料變動後重新渲染。

const { invoke } = window.__TAURI__.core;
const { defaultBigExam, schoolYearStart, advanceGrade } = window.ExamDates;

// 全域狀態
const state = {
  data: null,
  aiSettings: null,
  view: 'today',
  diaryMode: 'calendar',
  diaryMonth: { year: new Date().getFullYear(), month: new Date().getMonth() },
  diarySelectedDate: null, // null = 預設今天
  editingQuestionId: null,
  pendingImages: [],   // 目前 modal 中尚未儲存的圖片（data URI）
  ocrBusy: false,
  questionSearch: '',
  reviewFilter: { subjectId: '', tagId: '', dueOnly: true, important: false, hardOnly: false },
  progressSync: true,   // 新增格子時，同步加到同科的其他進度條
};

// 動態：View Transitions 不支援時，改用卡片進場
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const supportsViewTransitions = typeof document.startViewTransition === 'function';
let suppressEntryMotion = false;
if (supportsViewTransitions) document.body.classList.add('vt');

function prefersReducedMotion() {
  return reducedMotionQuery.matches;
}

// 科目配色（依科目順序循環；只用在科目徽章與卡片左緣，不影響介面主色）
const SUBJECT_COLORS = [
  '#4f46e5', '#0f766e', '#b45309', '#be123c',
  '#0369a1', '#7e22ce', '#4d7c0f', '#a16207',
];

function subjectColor(subjectId) {
  if (!state.data) return SUBJECT_COLORS[0];
  const i = state.data.subjects.findIndex(s => s.id === subjectId);
  return SUBJECT_COLORS[(i < 0 ? 0 : i) % SUBJECT_COLORS.length];
}

// ============================================================
// 吉祥物「小習」與歡迎流程
// ============================================================

const GRADE_OPTIONS = ['國一', '國二', '國三', '高一', '高二', '高三'];
const GRADE_ORDER = ['國一', '國二', '國三', '高一', '高二', '高三'];
const nextExamDraft = { dates: [''] };
const onboarding = {
  step: 0,
  grade: null,
  examName: '',
  dates: [''],
  bigExamName: '',
  bigDates: [''],
};

/// 產生吉祥物 SVG。uid 用來避免同一頁多個 SVG 的 gradient id 衝突。
function mascotSvg(uid = 'm') {
  const body = `m-body-${uid}`;
  const cap = `m-cap-${uid}`;
  const glow = `m-glow-${uid}`;
  return `
<svg viewBox="0 0 220 220" class="mascot-svg" role="img" aria-label="小習">
  <defs>
    <linearGradient id="${body}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#818cf8"/>
      <stop offset="0.55" stop-color="#a78bfa"/>
      <stop offset="1" stop-color="#f472b6"/>
    </linearGradient>
    <linearGradient id="${cap}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#312e81"/>
      <stop offset="1" stop-color="#4c1d95"/>
    </linearGradient>
    <radialGradient id="${glow}" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#f0abfc" stop-opacity="0.5"/>
      <stop offset="1" stop-color="#f0abfc" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <ellipse cx="110" cy="202" rx="58" ry="9" fill="#312e81" opacity="0.12"/>
  <circle cx="110" cy="105" r="88" fill="url(#${glow})"/>
  <g class="mascot-float">
    <rect x="28" y="120" width="36" height="18" rx="9" fill="#a78bfa" transform="rotate(-18 46 129)"/>
    <rect x="156" y="120" width="36" height="18" rx="9" fill="#a78bfa" transform="rotate(18 174 129)"/>
    <path d="M110 42c40 0 68 28 68 66 0 42-30 66-68 66s-68-24-68-66c0-38 28-66 68-66z" fill="url(#${body})"/>
    <path d="M110 22l66 27-66 27-66-27 66-27z" fill="url(#${cap})"/>
    <rect x="86" y="58" width="48" height="15" rx="7.5" fill="#4c1d95"/>
    <path d="M172 49v30" stroke="#fbbf24" stroke-width="4" stroke-linecap="round"/>
    <circle cx="172" cy="82" r="6" fill="#fbbf24"/>
    <g class="mascot-eyes">
      <ellipse cx="86" cy="112" rx="15" ry="17" fill="#fff"/>
      <ellipse cx="134" cy="112" rx="15" ry="17" fill="#fff"/>
      <circle cx="89" cy="115" r="7" fill="#1e1b4b"/>
      <circle cx="137" cy="115" r="7" fill="#1e1b4b"/>
      <circle cx="92" cy="111" r="2.6" fill="#fff"/>
      <circle cx="140" cy="111" r="2.6" fill="#fff"/>
    </g>
    <ellipse cx="65" cy="133" rx="10" ry="6" fill="#fb7185" opacity="0.45"/>
    <ellipse cx="155" cy="133" rx="10" ry="6" fill="#fb7185" opacity="0.45"/>
    <path d="M100 139c6 8 14 8 20 0" stroke="#1e1b4b" stroke-width="4" stroke-linecap="round" fill="none"/>
    <g transform="translate(72 160)">
      <path d="M0 10c12-8 24-8 38 0v18c-14-8-26-8-38 0z" fill="#fff"/>
      <path d="M76 10c-12-8-24-8-38 0v18c14-8 26-8 38 0z" fill="#fff"/>
      <path d="M0 10c12-8 24-8 38 0v18c-14-8-26-8-38 0z" fill="#5eead4" opacity="0.4"/>
      <path d="M76 10c-12-8-24-8-38 0v18c14-8 26-8 38 0z" fill="#f0abfc" opacity="0.4"/>
      <path d="M38 10v18" stroke="#c7d2fe" stroke-width="2"/>
    </g>
    <path class="mascot-sparkle" d="M188 96l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#fde68a"/>
  </g>
</svg>`;
}

// ---------- 資料載入 ----------

async function loadAll() {
  try {
    state.data = await invoke('get_data');
  } catch (e) {
    console.error('載入資料失敗:', e);
    alert('載入資料失敗：' + e);
  }
  // 舊版把計畫寫在 plan_text；新版「計畫＝任務」，開檔時轉換一次
  if (state.data && migrateDiaryPlans()) await saveSilently();
  try {
    state.aiSettings = await invoke('get_ai_settings');
  } catch (e) {
    console.error('載入 AI 設定失敗:', e);
    state.aiSettings = { providers: [], task_config: {} };
  }
  await autoAdvanceGrade();
  renderCurrentView();
  maybeShowStartupOverlays();
}

// ---------- 導覽 ----------

document.querySelectorAll('.nav-item[data-view]').forEach(btn => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

function switchView(view) {
  if (state.view === view) {
    renderCurrentView();
    return;
  }
  if (state.view === 'diary') flushDiarySave();

  const apply = () => {
    state.view = view;
    document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
    document.querySelector(`.nav-item[data-view="${view}"]`)?.classList.add('active');
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById(`view-${view}`)?.classList.add('active');
    const main = document.querySelector('.main');
    if (main) main.scrollTop = 0;
    renderCurrentView();
  };

  // 有 View Transitions 就用它做頁面滑動；沒有就讓卡片自己進場
  if (supportsViewTransitions && !prefersReducedMotion()) {
    try {
      const transition = document.startViewTransition(() => {
        suppressEntryMotion = true;
        try {
          apply();
        } finally {
          suppressEntryMotion = false;
        }
      });
      transition.finished.finally(focusViewHeading);
      return;
    } catch (e) {
      suppressEntryMotion = false;
    }
  }

  apply();
  focusViewHeading();
}

function focusViewHeading() {
  const heading = document.querySelector('.view.active h1');
  if (!heading) return;
  heading.setAttribute('tabindex', '-1');
  heading.focus({ preventScroll: true });
}

function renderCurrentView() {
  switch (state.view) {
    case 'today': renderToday(); break;
    case 'questions': renderQuestions(); break;
    case 'review': renderReview(); break;
    case 'diary': renderDiary(); break;
    case 'progress': renderProgress(); break;
    case 'textbook': renderTextbook(); break;
    case 'settings': renderSettings(); break;
  }
  if (!suppressEntryMotion) {
    if (state.view === 'progress') animateBars(document.getElementById('progress-area'));
    if (state.view === 'review') animateBars(document.getElementById('review-area'));
    animateViewIn();
  }
}

/// 頁面進場：標題、卡片依序浮上來（只在切換頁面時，搜尋／勾選重繪不跑）
function animateViewIn() {
  if (suppressEntryMotion || prefersReducedMotion()) return;
  const root = document.querySelector('.view.active');
  if (!root) return;
  const targets = [...root.querySelectorAll('.view-header, .countdown-card, .card, .review-setup, .calendar-main, .filters')]
    .filter(el => !(el.classList.contains('filters') && el.closest('.review-setup')))
    .slice(0, 16);
  targets.forEach((el, i) => {
    el.animate(
      [
        { opacity: 0, transform: 'translateY(10px)' },
        { opacity: 1, transform: 'none' },
      ],
      {
        duration: 340,
        delay: Math.min(i, 8) * 32,
        easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        fill: 'backwards',
      }
    );
  });
}

/// 進度條從左邊長出來；只在進頁時跑，勾格子重繪不重播
function animateBars(container) {
  if (!container || prefersReducedMotion()) return;
  container.classList.add('bars-in');
  clearTimeout(container._barsTimer);
  container._barsTimer = setTimeout(() => container.classList.remove('bars-in'), 900);
}

/// 倒數與「今天到期」數字從 0 跳上去
function animateNumbers(root) {
  if (!root || suppressEntryMotion || prefersReducedMotion()) return;

  const run = (node, target) => {
    if (!Number.isFinite(target) || target <= 0) return;
    const start = performance.now();
    const duration = 700;
    const tick = (now) => {
      const p = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      node.nodeValue = String(Math.round(target * eased));
      if (p < 1) requestAnimationFrame(tick);
    };
    node.nodeValue = '0';
    requestAnimationFrame(tick);
  };

  root.querySelectorAll('.countdown-number').forEach(el => {
    const span = el.querySelector('span');
    const textNode = el.firstChild;
    if (!span || !textNode || textNode.nodeType !== 3) return;
    const target = parseInt(textNode.nodeValue, 10);
    if (Number.isFinite(target)) run(textNode, target);
  });

  root.querySelectorAll('.today-big').forEach(el => {
    const text = el.textContent.trim();
    if (!/^\d+$/.test(text)) return;
    const target = parseInt(text, 10);
    if (!Number.isFinite(target) || target <= 0) return;
    const textNode = el.firstChild;
    if (!textNode || textNode.nodeType !== 3) return;
    run(textNode, target);
  });
}

// ============================================================
// 今天（首頁總覽）
// ============================================================

const REVIEW_INTERVALS = [1, 3, 7, 14, 30, 60];

function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return localDateStr(d);
}

function isDueToday(q) {
  const today = localDateStr(new Date());
  return !q.next_review_at || q.next_review_at <= today;
}

function dueReviewQuestions() {
  return (state.data.questions || [])
    .filter(q => !q.retired && q.kind !== 'note' && isDueToday(q));
}

/// 正規化單元文字，讓「2-2 分式的加減」和「2-2分式的加減」能對上
function normalizeUnit(label) {
  return String(label || '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[（）()【】\[\]、,，.。:：]/g, '');
}

/// 比較「學校進度」和另一條進度條：
/// 先看單元文字能不能對上（逐格指名），對不上才退回數量差。
function trackLag(school, other) {
  const schoolCells = allCells(school);
  const otherCells = allCells(other);
  const schoolDone = schoolCells.filter(c => c.done);
  if (!schoolDone.length || !otherCells.length) return null;

  const otherByLabel = new Map();
  otherCells.forEach(c => otherByLabel.set(normalizeUnit(c.label), c));
  const matched = schoolDone.filter(c => otherByLabel.has(normalizeUnit(c.label)));

  // 至少一半的單元名稱對得上，才用逐格比對
  if (matched.length >= Math.max(1, Math.ceil(schoolDone.length / 2))) {
    const missing = matched
      .filter(c => !otherByLabel.get(normalizeUnit(c.label)).done)
      .map(c => c.label);
    if (!missing.length) return null;
    return { mode: 'label', missing };
  }

  const diff = schoolDone.length - otherCells.filter(c => c.done).length;
  if (diff <= 0) return null;
  return { mode: 'count', diff };
}

/// 只比「使用者有設定對應」的進度條
function laggingSubjects() {
  const out = [];
  (state.data.subjects || []).forEach(sub => {
    const block = ((state.data.progress_board || {}).subjects || [])
      .find(b => b.subject_id === sub.id);
    if (!block) return;
    (block.tracks || []).forEach(tr => {
      if (!tr.linked_track_id) return;
      const source = block.tracks.find(t => t.id === tr.linked_track_id);
      if (!source) return;
      const lag = trackLag(source, tr);
      if (!lag) return;
      out.push({ name: sub.name, target: tr.name, source: source.name, lag });
    });
  });
  return out;
}

function lagText(lag) {
  if (lag.mode === 'label') {
    return lag.missing.map(x => escapeHtml(x)).join('、');
  }
  return `落後 ${lag.diff} 格（以數量估算）`;
}

function renderToday() {
  if (!state.data) return;
  renderCountdownBanner();
  const area = document.getElementById('today-area');
  if (!area) return;

  const today = localDateStr(new Date());
  const dateEl = document.getElementById('today-date');
  if (dateEl) dateEl.textContent = `${today} ${weekdayLabel(today)}`;

  const due = dueReviewQuestions();
  const entry = (state.data.diary_entries || []).find(e => e.date === today);
  const tasks = (entry && entry.tasks) || [];
  const doneTasks = tasks.filter(t => t.done).length;
  const lagging = laggingSubjects();
  const totalQ = (state.data.questions || []).filter(q => q.kind !== 'note').length;

  area.innerHTML = `
    <div class="today-grid">
      <div class="card today-card">
        <div class="card-top"><h3>今天到期</h3></div>
        <div class="card-body">
          <p class="today-big">${due.length}</p>
          <p class="meta">題該複習${totalQ ? `（全部 ${totalQ} 題錯題）` : ''}</p>
          <div class="row-actions">
            <button class="btn primary" id="today-review" ${due.length ? '' : 'disabled'}>開始複習</button>
            <button class="btn" id="today-review-all" ${due.length ? '' : 'disabled'}>全部 ${due.length} 題</button>
          </div>
        </div>
      </div>

      <div class="card today-card">
        <div class="card-top"><h3>今天要讀的</h3></div>
        <div class="card-body">
          <p class="today-big">${doneTasks}/${tasks.length}</p>
          <p class="meta">任務完成</p>
          <div class="progress-track today-progress"><div class="progress-fill" style="width:${tasks.length ? Math.round((doneTasks / tasks.length) * 100) : 0}%"></div></div>
          <p class="hint">${tasks.length ? (doneTasks === tasks.length ? '今天的任務都完成了。' : `還有 ${tasks.length - doneTasks} 項`) : '今天還沒有任務，去行事曆加一項。'}</p>
          <div class="row-actions">
            <button class="btn" id="today-diary">去行事曆</button>
          </div>
        </div>
      </div>

      <div class="card today-card">
        <div class="card-top"><h3>快速</h3></div>
        <div class="card-body">
          <div class="row-actions">
            <button class="btn" id="today-add">＋ 新增記事</button>
            <button class="btn" id="today-questions">記事本</button>
          </div>
          <p class="hint">Ctrl+N 新增記事；Ctrl+V 貼圖也能直接開新記事。</p>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-top"><h3>進度落後</h3></div>
      <div class="card-body">
        ${lagging.length ? `
          ${lagging.map(l => `
            <div class="lag-row">
              <span class="badge subject">${escapeHtml(l.name)}</span>
              <div class="lag-detail">
                <p class="meta">${escapeHtml(l.target)}（對應 ${escapeHtml(l.source)}）：${lagText(l.lag)}</p>
              </div>
            </div>`).join('')}
          <p class="hint">只列出你有設定「對應」的進度條。單元名稱對得上就逐格指名，對不上則用數量估算。</p>
        ` : `
          <p class="hint">還沒有設定「對應」。到進度頁，把作業／複習進度用標頭上的「對應 →」選一條學校進度，這裡就會顯示落後。</p>
        `}
        <div class="row-actions"><button class="btn" id="today-progress">去進度頁設定</button></div>
      </div>
    </div>`;

  const go = (view) => switchView(view);
  document.getElementById('today-review').onclick = () => go('review');
  document.getElementById('today-review-all').onclick = () => {
    state.reviewFilter.dueOnly = true;
    switchView('review');
    startReview();
  };
  document.getElementById('today-diary').onclick = () => go('diary');
  document.getElementById('today-progress').onclick = () => go('progress');
  document.getElementById('today-questions').onclick = () => go('questions');
  document.getElementById('today-add').onclick = () => openQuestionModal(null);
  animateNumbers(area);
}

// ============================================================
// 記事本（錯題＋知識筆記）
// ============================================================

function renderQuestions() {
  if (!state.data) return;
  const list = document.getElementById('question-list');
  updateFilterOptions();

  const subjFilter = document.getElementById('filter-subject').value;
  const causeFilter = document.getElementById('filter-cause').value;
  const tagFilter = document.getElementById('filter-tag').value;
  const kindFilter = document.getElementById('filter-kind')?.value || '';
  const onlyImportant = document.getElementById('filter-important').checked;

  let qs = state.data.questions;
  if (kindFilter === 'note') qs = qs.filter(q => q.kind === 'note');
  else if (kindFilter === 'wrong') qs = qs.filter(q => q.kind !== 'note');
  if (subjFilter) qs = qs.filter(q => q.subject_id === subjFilter);
  if (causeFilter) qs = qs.filter(q => q.error_cause_ids.includes(causeFilter));
  if (tagFilter) qs = qs.filter(q => q.tag_ids.includes(tagFilter));
  if (onlyImportant) qs = qs.filter(q => q.important);

  const search = (state.questionSearch || '').trim();
  if (search) {
    qs = qs.filter(q => {
      const subjName = state.data.subjects.find(s => s.id === q.subject_id)?.name || '';
      const causeNames = q.error_cause_ids
        .map(id => state.data.error_causes.find(c => c.id === id)?.name || '').join(' ');
      const tagNames = q.tag_ids
        .map(id => state.data.tags.find(t => t.id === id)?.name || '').join(' ');
      const hay = [
        q.prompt, q.correct_answer, q.my_answer, q.exam_name,
        q.ocr_text || '', subjName, causeNames, tagNames,
      ].join('\n').toLowerCase();
      return hay.includes(search);
    });
  }

  if (qs.length === 0) {
    list.innerHTML = search
      ? `<p class="empty">找不到符合「${escapeHtml(state.questionSearch)}」的記事。</p>`
      : '<p class="empty">還沒有記事。點右上角「新增記事」開始記錄錯題或學到的新知識。</p>';
    return;
  }

  list.innerHTML = qs.map(q => {
    const isNote = q.kind === 'note';
    const subj = state.data.subjects.find(s => s.id === q.subject_id);
    const subjName = subj ? subj.name : '(未分類)';
    const color = subjectColor(q.subject_id);
    const causeNames = (q.error_cause_ids || [])
      .map(id => state.data.error_causes.find(c => c.id === id)?.name)
      .filter(Boolean);
    const tagNames = q.tag_ids
      .map(id => state.data.tags.find(t => t.id === id)?.name)
      .filter(Boolean);
    const qtypeLabel = q.qtype?.type === 'choice' ? '選擇題' : '填充題';
    return `
      <div class="card question-card" style="--card-accent:${color}" data-id="${q.id}">
        <div class="card-top">
          <span class="badge subject" style="background:${color}1f;color:${color}">${escapeHtml(subjName)}</span>
          ${isNote
            ? '<span class="badge note">知識筆記</span>'
            : `<span class="badge">${qtypeLabel}</span>`}
          ${q.exam_name ? `<span class="badge">${escapeHtml(q.exam_name)}</span>` : ''}
          ${q.important ? '<span class="badge important">★ 重要</span>' : ''}
          ${!isNote && q.retired ? '<span class="badge retired">已淡出</span>' : ''}
          <span class="card-actions">
            <button class="btn small" data-action="edit" data-id="${q.id}">編輯</button>
            <button class="btn small danger" data-action="delete" data-id="${q.id}">刪除</button>
          </span>
        </div>
        <div class="card-body">
          ${q.prompt ? `<p class="prompt">${escapeHtml(q.prompt)}</p>` : ''}
          ${q.images && q.images.length ? `<div class="thumbs">${q.images.map(img => `<img src="${escapeHtml(img)}" class="thumb">`).join('')}</div>` : ''}
          ${!isNote && q.qtype?.type === 'choice' && q.qtype.options
            ? (q.qtype.options.every(o => !String(o || '').trim())
              ? '<p class="meta">選項在圖片裡（A／B／C／D）</p>'
              : `<ul class="options">
              ${q.qtype.options.map((o, i) => `<li class="${i === q.qtype.answer_index ? 'correct' : ''}">${String.fromCharCode(65 + i)}. ${escapeHtml(o)}</li>`).join('')}
            </ul>`)
            : ''}
          ${isNote
            ? `<p class="meta">解釋：<b>${escapeHtml(q.correct_answer || '(未填)')}</b></p>
               ${q.my_answer ? `<p class="meta">例句：${escapeHtml(q.my_answer)}</p>` : ''}`
            : `<p class="meta">正確答案：<b>${escapeHtml(q.correct_answer || '(未填)')}</b>　我的答案：${escapeHtml(q.my_answer || '(未填)')}</p>`}
          ${(causeNames.length || tagNames.length) ? `<div class="chip-row">
            ${causeNames.map(n => `<span class="chip cause">${escapeHtml(n)}</span>`).join('')}
            ${tagNames.map(n => `<span class="chip tag">#${escapeHtml(n)}</span>`).join('')}
          </div>` : ''}
        </div>
      </div>`;
  }).join('');

  list.querySelectorAll('button[data-action]').forEach(btn => {
    const id = btn.dataset.id;
    if (btn.dataset.action === 'edit') btn.onclick = () => openQuestionModal(id);
    if (btn.dataset.action === 'delete') btn.onclick = () => deleteQuestion(id);
  });
}

function updateFilterOptions() {
  if (!state.data) return;
  const subjSel = document.getElementById('filter-subject');
  const causeSel = document.getElementById('filter-cause');
  const tagSel = document.getElementById('filter-tag');
  const subjVal = subjSel.value;
  const causeVal = causeSel.value;
  const tagVal = tagSel.value;
  subjSel.innerHTML = '<option value="">全部科目</option>' +
    state.data.subjects.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
  causeSel.innerHTML = '<option value="">全部錯因</option>' +
    state.data.error_causes.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  tagSel.innerHTML = '<option value="">全部標籤</option>' +
    state.data.tags.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');
  subjSel.value = subjVal;
  causeSel.value = causeVal;
  tagSel.value = tagVal;
}

document.getElementById('filter-subject').addEventListener('change', renderQuestions);
document.getElementById('filter-cause').addEventListener('change', renderQuestions);
document.getElementById('filter-tag').addEventListener('change', renderQuestions);
document.getElementById('filter-kind').addEventListener('change', renderQuestions);
document.getElementById('filter-important').addEventListener('change', renderQuestions);
document.getElementById('filter-search').addEventListener('input', (e) => {
  state.questionSearch = e.target.value.trim().toLowerCase();
  renderQuestions();
});
document.getElementById('btn-add-question').addEventListener('click', () => openQuestionModal(null));

// ---------- 新增／編輯錯題 modal ----------

function openQuestionModal(editId) {
  state.editingQuestionId = editId;
  state.pendingImages = [];
  const q = editId ? state.data.questions.find(x => x.id === editId) : null;
  const kind = q?.kind === 'note' ? 'note' : 'wrong';

  document.getElementById('q-exam-name').value = q?.exam_name || '';
  document.getElementById('q-exam-date').value = q?.exam_date || '';
  document.getElementById('q-prompt').value = q?.prompt || '';
  document.getElementById('q-my-answer').value = q?.my_answer || '';
  document.getElementById('q-correct').value = q?.correct_answer || '';
  document.getElementById('q-important').checked = !!q?.important;

  document.querySelector(`input[name="qkind"][value="${kind}"]`).checked = true;
  const isChoice = q ? q.qtype?.type === 'choice' : true;
  const imageOptions = isChoice
    && !!q
    && (q.qtype.options || []).length > 0
    && q.qtype.options.every(o => !String(o || '').trim());
  document.getElementById('q-image-options').checked = imageOptions;
  document.querySelector(`input[name="qtype"][value="${isChoice ? 'choice' : 'fill'}"]`).checked = true;
  applyQuestionKind(kind);

  if (q?.images) state.pendingImages = [...q.images];

  // 科目
  const subjSel = document.getElementById('q-subject');
  subjSel.innerHTML = state.data.subjects
    .map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
  if (q) subjSel.value = q.subject_id;

  // 選項
  const opts = q?.qtype?.type === 'choice' ? q.qtype.options : ['', '', '', ''];
  const ansIdx = q?.qtype?.type === 'choice' ? q.qtype.answer_index : 0;
  renderOptionRows(opts, ansIdx);
  toggleImageOptions(imageOptions);

  // 錯因 / 標籤
  renderCauseChecks(q?.error_cause_ids || []);
  renderTagChecks(q?.tag_ids || []);
  renderPendingImages();

  document.getElementById('ocr-status').textContent = '';
  showOverlay(document.getElementById('question-modal'));
}

function closeQuestionModal() {
  hideOverlay(document.getElementById('question-modal'));
  state.editingQuestionId = null;
  state.pendingImages = [];
}

document.getElementById('modal-close').onclick = closeQuestionModal;
document.getElementById('modal-cancel').onclick = closeQuestionModal;

document.querySelectorAll('input[name="qtype"]').forEach(r => {
  r.addEventListener('change', () => toggleQtypeArea(r.value === 'choice'));
});

document.getElementById('q-image-options').addEventListener('change', (e) => {
  toggleImageOptions(e.target.checked);
});

document.querySelectorAll('input[name="qkind"]').forEach(r => {
  r.addEventListener('change', () => {
    applyQuestionKind(document.querySelector('input[name="qkind"]:checked').value);
  });
});

/// 「選項在圖片裡」：只留 A／B／C／D 讓使用者選正確答案，不填選項文字
function toggleImageOptions(on) {
  const box = document.getElementById('q-options');
  if (on && box.querySelectorAll('.option-row').length < 4) {
    const checked = box.querySelector('input[name="correct-option"]:checked');
    const ans = checked ? parseInt(checked.value, 10) : 0;
    renderOptionRows(['', '', '', ''], ans);
  }
  box.querySelectorAll('.option-input').forEach(el => { el.hidden = on; });
  box.querySelectorAll('[data-remove-option]').forEach(el => { el.hidden = on; });
  const addBtn = document.getElementById('btn-add-option');
  if (addBtn) addBtn.hidden = on;
}

function toggleQtypeArea(isChoice) {
  document.getElementById('choice-area').hidden = !isChoice;
  document.getElementById('fill-area').hidden = isChoice;
}

/// 切換「錯題／知識筆記」時，調整欄位標籤與顯示
function applyQuestionKind(kind) {
  const isNote = kind === 'note';
  document.getElementById('modal-title').textContent =
    (state.editingQuestionId ? '編輯' : '新增') + (isNote ? '知識筆記' : '錯題');
  document.getElementById('exam-row').hidden = isNote;
  document.getElementById('qtype-group').hidden = isNote;
  document.getElementById('causes-group').hidden = isNote;
  document.getElementById('kind-hint').textContent = isNote
    ? '知識筆記：學到的新東西（成語、公式、觀念）'
    : '錯題：考試答錯、要重做的題目';

  document.getElementById('lbl-prompt').textContent = isNote ? '主題／內容' : '題目';
  document.getElementById('q-prompt').placeholder = isNote
    ? '例：罄竹難書（也可以貼照片後按「AI 辨識」）'
    : '貼上題目文字；也可以上傳圖片後按「AI 辨識」';

  document.getElementById('lbl-correct').textContent = isNote ? '解釋／意思' : '正確答案';
  document.getElementById('q-correct').placeholder = isNote
    ? '例：形容罪狀極多，難以寫完'
    : '例：3/4';

  document.getElementById('lbl-my-answer').textContent = isNote ? '例句／補充' : '我寫的答案';
  document.getElementById('q-my-answer').placeholder = isNote
    ? '例：他的惡行罄竹難書。'
    : '可留空';

  if (isNote) {
    // 知識筆記不需要題型：一律用單一答案欄（解釋）
    document.getElementById('choice-area').hidden = true;
    document.getElementById('fill-area').hidden = false;
  } else {
    const isChoice = document.querySelector('input[name="qtype"]:checked')?.value === 'choice';
    toggleQtypeArea(isChoice);
  }
}

function renderOptionRows(options, answerIndex) {
  const box = document.getElementById('q-options');
  box.innerHTML = options.map((o, i) => `
    <div class="option-row">
      <label class="radio-inline">
        <input type="radio" name="correct-option" value="${i}" ${i === answerIndex ? 'checked' : ''}>
        ${String.fromCharCode(65 + i)}
      </label>
      <input type="text" class="option-input" value="${escapeHtml(o)}" placeholder="選項內容">
      <button class="btn small danger" data-remove-option="${i}">刪除</button>
    </div>`).join('');
  box.querySelectorAll('[data-remove-option]').forEach(btn => {
    btn.onclick = () => {
      const rows = [...box.querySelectorAll('.option-row')];
      const idx = parseInt(btn.dataset.removeOption, 10);
      const values = rows.map(r => r.querySelector('.option-input').value);
      const checked = box.querySelector('input[name="correct-option"]:checked');
      const ans = checked ? parseInt(checked.value, 10) : 0;
      values.splice(idx, 1);
      let newAns = ans;
      if (idx === ans) newAns = 0;
      else if (idx < ans) newAns = ans - 1;
      renderOptionRows(values.length ? values : [''], newAns);
    };
  });
}

document.getElementById('btn-add-option').onclick = () => {
  const box = document.getElementById('q-options');
  const rows = [...box.querySelectorAll('.option-row')];
  const values = rows.map(r => r.querySelector('.option-input').value);
  const checked = box.querySelector('input[name="correct-option"]:checked');
  values.push('');
  renderOptionRows(values, checked ? parseInt(checked.value, 10) : 0);
};

function renderCauseChecks(selected) {
  const box = document.getElementById('q-causes');
  if (!state.data.error_causes.length) {
    box.innerHTML = '<span class="hint">尚無錯因，可點下方新增。</span>';
    return;
  }
  box.innerHTML = state.data.error_causes.map(c => `
    <label class="checkbox"><input type="checkbox" value="${c.id}" ${selected.includes(c.id) ? 'checked' : ''}> ${escapeHtml(c.name)}</label>`).join('');
}

function renderTagChecks(selected) {
  const box = document.getElementById('q-tags');
  if (!state.data.tags.length) {
    box.innerHTML = '<span class="hint">尚無標籤，可點下方新增。</span>';
    return;
  }
  box.innerHTML = state.data.tags.map(t => `
    <label class="checkbox"><input type="checkbox" value="${t.id}" ${selected.includes(t.id) ? 'checked' : ''}> ${escapeHtml(t.name)}</label>`).join('');
}

document.getElementById('btn-new-subject').onclick = async () => {
  const name = prompt('新科目名稱：');
  if (!name) return;
  state.data = await invoke('add_subject', { name });
  const sel = document.getElementById('q-subject');
  sel.innerHTML = state.data.subjects.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
  sel.value = state.data.subjects[state.data.subjects.length - 1].id;
};

document.getElementById('btn-new-cause').onclick = async () => {
  const name = prompt('新錯因名稱：');
  if (!name) return;
  const checked = [...document.querySelectorAll('#q-causes input:checked')].map(i => i.value);
  state.data = await invoke('add_error_cause', { name });
  const newId = state.data.error_causes[state.data.error_causes.length - 1].id;
  renderCauseChecks([...checked, newId]);
};

document.getElementById('btn-new-tag').onclick = async () => {
  const name = prompt('新標籤名稱：');
  if (!name) return;
  const checked = [...document.querySelectorAll('#q-tags input:checked')].map(i => i.value);
  state.data = await invoke('add_tag', { name, parentId: null });
  const newId = state.data.tags[state.data.tags.length - 1].id;
  renderTagChecks([...checked, newId]);
};

// ---------- 圖片與 OCR ----------

function renderPendingImages() {
  const box = document.getElementById('q-images');
  if (!state.pendingImages.length) {
    box.innerHTML = '<span class="hint">尚未加入圖片</span>';
    return;
  }
  box.innerHTML = state.pendingImages.map((img, i) => `
    <div class="thumb-wrap">
      <img src="${escapeHtml(img)}" class="thumb">
      <button class="thumb-remove" data-remove-image="${i}" title="移除">✕</button>
    </div>`).join('');
  box.querySelectorAll('[data-remove-image]').forEach(btn => {
    btn.onclick = () => {
      state.pendingImages.splice(parseInt(btn.dataset.removeImage, 10), 1);
      renderPendingImages();
    };
  });
}

// ---------- 看圖放大 ----------
function openImageViewer(src) {
  const viewer = document.getElementById('image-viewer');
  const img = document.getElementById('image-viewer-img');
  if (!viewer || !img) return;
  img.src = src;
  showOverlay(viewer);
}

function closeImageViewer() {
  const viewer = document.getElementById('image-viewer');
  hideOverlay(viewer);
}

// 任何縮圖（記事本卡片、重做測驗、新增視窗）點了就放大
document.addEventListener('click', (e) => {
  const img = e.target.closest('img.thumb');
  if (!img) return;
  e.preventDefault();
  openImageViewer(img.src);
});

document.getElementById('image-viewer').addEventListener('click', (e) => {
  if (e.target.id === 'image-viewer' || e.target.id === 'image-viewer-close') {
    closeImageViewer();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeImageViewer();
});

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// 貼上的截圖動輒數百 KB～數 MB，全部塞進 data.json 會讓檔案爆大、備份與搬遷變慢。
// 這裡縮到長邊 1600px 並轉 JPEG（題目文字仍清楚可 OCR）；本來就小的圖不動。
const IMAGE_MAX_EDGE = 1600;
const IMAGE_JPEG_QUALITY = 0.85;

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function prepareImage(file) {
  const raw = await readFileAsDataURL(file);
  try {
    const img = await loadImageElement(raw);
    const longest = Math.max(img.naturalWidth, img.naturalHeight);
    const scale = longest > IMAGE_MAX_EDGE ? IMAGE_MAX_EDGE / longest : 1;
    if (scale === 1 && raw.length < 400_000) return raw;
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    // JPEG 沒有透明，先鋪白底，免得截圖透明區變黑
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const out = canvas.toDataURL('image/jpeg', IMAGE_JPEG_QUALITY);
    return out.length < raw.length ? out : raw;
  } catch (e) {
    console.warn('圖片壓縮失敗，改用原檔:', e);
    return raw;
  }
}

document.getElementById('btn-pick-image').onclick = () => {
  document.getElementById('q-image-file').click();
};

document.getElementById('q-image-file').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    state.pendingImages.push(await prepareImage(f));
  }
  e.target.value = '';
  renderPendingImages();
});

// 貼上圖片：modal 開著就加進去；沒開就自動開一個新記事再貼
document.addEventListener('paste', async (e) => {
  const items = [...(e.clipboardData?.items || [])];
  const imageItems = items.filter(it => it.type.startsWith('image/'));
  if (!imageItems.length) return;
  if (document.getElementById('question-modal').hidden) openQuestionModal(null);
  e.preventDefault();
  for (const it of imageItems) {
    const file = it.getAsFile();
    if (file) state.pendingImages.push(await prepareImage(file));
  }
  renderPendingImages();
});

document.getElementById('btn-ocr').onclick = async () => {
  if (state.ocrBusy) return;
  if (!state.pendingImages.length) {
    alert('請先加入圖片');
    return;
  }
  const status = document.getElementById('ocr-status');
  state.ocrBusy = true;
  status.textContent = 'AI 辨識中…（本地模型可能需要一點時間）';
  try {
    let merged = { prompt: '', options: [], answer: '' };
    for (const img of state.pendingImages) {
      const res = await invoke('ocr_image', { settings: state.aiSettings, image: img });
      const j = res.json || {};
      if (j.prompt) merged.prompt += (merged.prompt ? '\n' : '') + j.prompt;
      if (Array.isArray(j.options) && j.options.length) merged.options = j.options;
      if (j.answer) merged.answer = j.answer;
    }
    if (merged.prompt) document.getElementById('q-prompt').value = merged.prompt;
    if (merged.options.length) {
      document.querySelector('input[name="qtype"][value="choice"]').checked = true;
      toggleQtypeArea(true);
      document.getElementById('q-image-options').checked = false;
      renderOptionRows(merged.options, findAnswerIndex(merged.options, merged.answer));
    } else if (state.pendingImages.length) {
      // OCR 抓不到選項文字（例如選項本身就是圖）→ 自動切「選項在圖片裡」
      document.querySelector('input[name="qtype"][value="choice"]').checked = true;
      toggleQtypeArea(true);
      document.getElementById('q-image-options').checked = true;
      const guess = merged.answer ? String(merged.answer).trim().toUpperCase().charCodeAt(0) - 65 : 0;
      renderOptionRows(['', '', '', ''], guess >= 0 && guess <= 3 ? guess : 0);
      toggleImageOptions(true);
    }
    if (merged.answer) {
      document.getElementById('q-correct').value = merged.answer;
    }
    status.textContent = merged.prompt || merged.answer
      ? '辨識完成，請檢查內容是否正確。'
      : 'AI 沒有辨識出可用文字，請手動輸入。';
  } catch (err) {
    status.textContent = '';
    alert('OCR 失敗：' + err + '\n請先到「設定」指派 OCR 任務的模型。');
  } finally {
    state.ocrBusy = false;
  }
};

// ---------- 儲存錯題 ----------

document.getElementById('modal-save').onclick = async () => {
  if (!state.data.subjects.length) {
    alert('請先新增一個科目');
    return;
  }
  const kind = document.querySelector('input[name="qkind"]:checked')?.value === 'note'
    ? 'note' : 'wrong';
  const isNote = kind === 'note';
  const promptText = document.getElementById('q-prompt').value.trim();
  if (!promptText) {
    alert(isNote ? '請填「主題／內容」' : '請填題目');
    return;
  }

  const isChoice = !isNote
    && document.querySelector('input[name="qtype"]:checked').value === 'choice';
  // 選項是圖片時，只記 A／B／C／D，不填選項文字
  const imageOptions = isChoice && document.getElementById('q-image-options').checked;
  const optionInputs = [...document.querySelectorAll('#q-options .option-input')];
  // 保留原始 index，過濾空白後重新對應正確答案的位置，避免 index 錯位
  const nonEmpty = optionInputs
    .map((el, i) => ({ text: el.value.trim(), originalIndex: i }))
    .filter(r => r.text);
  const options = nonEmpty.map(r => r.text);
  const checkedOpt = document.querySelector('input[name="correct-option"]:checked');
  const rawIndex = checkedOpt ? parseInt(checkedOpt.value, 10) : -1;
  const answerIndex = imageOptions
    ? rawIndex
    : (checkedOpt ? nonEmpty.findIndex(r => r.originalIndex === rawIndex) : -1);

  if (isChoice && !imageOptions && options.length < 2) {
    alert('選擇題至少要兩個選項');
    return;
  }
  if (isChoice && !imageOptions && (answerIndex < 0 || answerIndex >= options.length)) {
    alert('請選一個正確答案');
    return;
  }
  if (isChoice && imageOptions && (answerIndex < 0 || answerIndex > 3)) {
    alert('請選一個正確答案（A～D）');
    return;
  }

  const correct = isChoice
    ? (imageOptions ? String.fromCharCode(65 + answerIndex) : (options[answerIndex] || ''))
    : document.getElementById('q-correct').value.trim();

  const causeIds = isNote
    ? []
    : [...document.querySelectorAll('#q-causes input:checked')].map(i => i.value);
  const tagIds = [...document.querySelectorAll('#q-tags input:checked')].map(i => i.value);

  const q = {
    id: state.editingQuestionId || '',
    subject_id: document.getElementById('q-subject').value,
    kind,
    exam_name: isNote ? '' : document.getElementById('q-exam-name').value.trim(),
    exam_date: isNote ? null : (document.getElementById('q-exam-date').value || null),
    prompt: promptText,
    images: [...state.pendingImages],
    ocr_text: null,
    qtype: isChoice
      ? { type: 'choice', options: imageOptions ? ['', '', '', ''] : options, answer_index: answerIndex }
      : { type: 'fill_in' },
    correct_answer: correct,
    my_answer: document.getElementById('q-my-answer').value.trim(),
    error_cause_ids: causeIds,
    important: document.getElementById('q-important').checked,
    tag_ids: tagIds,
    wrong_count: state.editingQuestionId
      ? (state.data.questions.find(x => x.id === state.editingQuestionId)?.wrong_count ?? 0)
      : 0,
    correct_streak: state.editingQuestionId
      ? (state.data.questions.find(x => x.id === state.editingQuestionId)?.correct_streak ?? 0)
      : 0,
    retired: state.editingQuestionId
      ? (state.data.questions.find(x => x.id === state.editingQuestionId)?.retired ?? false)
      : false,
    created_at: '',
    updated_at: '',
  };

  try {
    if (state.editingQuestionId) {
      state.data = await invoke('update_question', { q });
    } else {
      state.data = await invoke('add_question', { q });
    }
    closeQuestionModal();
    renderQuestions();
  } catch (e) {
    alert('儲存失敗：' + e);
  }
};

async function deleteQuestion(id) {
  if (!confirm('確定刪除這筆記事？')) return;
  try {
    state.data = await invoke('delete_question', { id });
    renderQuestions();
  } catch (e) {
    alert('刪除失敗：' + e);
  }
}

// ============================================================
// 重做測驗
// ============================================================

let reviewSession = null;

function renderReview() {
  const area = document.getElementById('review-area');
  if (!reviewSession) {
    const f = state.reviewFilter;
    const subjects = state.data.subjects || [];
    const tags = state.data.tags || [];
    const pool = reviewPoolWith(f);
    area.innerHTML = `
      <div class="review-setup">
        <h2>開始一輪重做</h2>
        <div class="filters review-filters">
          <select id="rv-subject">
            <option value="">全部科目</option>
            ${subjects.map(x => `<option value="${x.id}" ${f.subjectId === x.id ? 'selected' : ''}>${escapeHtml(x.name)}</option>`).join('')}
          </select>
          <select id="rv-tag">
            <option value="">全部標籤</option>
            ${tags.map(x => `<option value="${x.id}" ${f.tagId === x.id ? 'selected' : ''}>${escapeHtml(x.name)}</option>`).join('')}
          </select>
          <label class="checkbox"><input type="checkbox" id="rv-due" ${f.dueOnly ? 'checked' : ''}> 只看今天到期</label>
          <label class="checkbox"><input type="checkbox" id="rv-important" ${f.important ? 'checked' : ''}> 只看重要</label>
          <label class="checkbox"><input type="checkbox" id="rv-hard" ${f.hardOnly ? 'checked' : ''}> 錯 2 次以上</label>
        </div>
        ${pool.length ? `
          <p>符合條件：<b>${pool.length}</b> 題</p>
          <div class="review-count">
            <label for="review-count">這次做幾題</label>
            <input type="number" id="review-count" min="1" max="${pool.length}" value="${Math.min(10, pool.length)}">
            <span class="hint">1～${pool.length} 題</span>
          </div>
          <p class="hint">答錯會留在池裡；連續答對 3 次後淡出。答對會把「下次複習日」往後推。</p>
          <div class="row-actions">
            <button class="btn primary" id="btn-start-review">開始重做</button>
            <button class="btn" id="btn-review-all">全部 ${pool.length} 題</button>
          </div>` : `
          <p class="hint">沒有符合條件的題目。試試取消「只看今天到期」或放寬其他篩選。</p>
          <div class="row-actions">
            <button class="btn" id="btn-review-ignore-due">不管到期日，做全部錯題</button>
          </div>`}
      </div>`;

    const bindFilter = (id, key, isCheck) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.onchange = () => {
        state.reviewFilter[key] = isCheck ? el.checked : el.value;
        renderReview();
      };
    };
    bindFilter('rv-subject', 'subjectId');
    bindFilter('rv-tag', 'tagId');
    bindFilter('rv-due', 'dueOnly', true);
    bindFilter('rv-important', 'important', true);
    bindFilter('rv-hard', 'hardOnly', true);

    const startBtn = document.getElementById('btn-start-review');
    if (startBtn) {
      const input = document.getElementById('review-count');
      const start = () => {
        const n = parseInt(input.value, 10);
        if (!n || n < 1) {
          alert('請輸入要做幾題');
          input.focus();
          return;
        }
        startReview(Math.min(n, pool.length));
      };
      startBtn.onclick = start;
      input.onkeydown = (e) => { if (e.key === 'Enter') start(); };
      document.getElementById('btn-review-all').onclick = () => startReview();
    } else {
      const anyBtn = document.getElementById('btn-review-ignore-due');
      if (anyBtn) {
        anyBtn.onclick = () => {
          state.reviewFilter.dueOnly = false;
          renderReview();
        };
      }
    }
    return;
  }
  renderReviewQuestion();
}

/// 依目前篩選條件組出複習池
function reviewPoolWith(f) {
  let qs = (state.data.questions || []).filter(q => !q.retired && q.kind !== 'note');
  if (f.dueOnly) qs = qs.filter(isDueToday);
  if (f.subjectId) qs = qs.filter(q => q.subject_id === f.subjectId);
  if (f.tagId) qs = qs.filter(q => (q.tag_ids || []).includes(f.tagId));
  if (f.important) qs = qs.filter(q => q.important);
  if (f.hardOnly) qs = qs.filter(q => (q.wrong_count || 0) >= 2);
  return qs;
}

function getReviewPool() {
  if (!state.data) return [];
  // 知識筆記不是題目，不進重做池；其餘照複習頁的篩選條件
  return reviewPoolWith(state.reviewFilter);
}

function startReview(limit) {
  let pool = shuffle([...getReviewPool()]);
  if (limit && pool.length > limit) pool = pool.slice(0, limit);
  if (pool.length === 0) {
    alert('複習池是空的。先在記事本新增錯題吧。');
    return;
  }
  reviewSession = { questions: pool, index: 0, results: [] };
  renderReviewQuestion();
}

function renderReviewQuestion() {
  const area = document.getElementById('review-area');
  const s = reviewSession;
  if (s.index >= s.questions.length) {
    renderReviewSummary();
    return;
  }
  const q = s.questions[s.index];
  const subj = state.data.subjects.find(x => x.id === q.subject_id);
  const isChoice = q.qtype?.type === 'choice';
  const color = subjectColor(q.subject_id);
  const pct = Math.round((s.results.length / s.questions.length) * 100);

  let body;
  if (isChoice) {
    body = `<div class="options-input">
      ${q.qtype.options.map((o, i) => `
        <label class="option-label">
          <input type="radio" name="answer" value="${i}"> ${String.fromCharCode(65 + i)}${String(o || '').trim() ? '. ' + escapeHtml(o) : ''}
        </label>`).join('')}
      </div>
      <button class="btn primary" id="btn-submit-answer">提交答案</button>`;
  } else {
    body = `<input type="text" id="answer-input" class="answer-input" placeholder="輸入答案…">
      <button class="btn primary" id="btn-submit-answer">提交答案</button>`;
  }

  area.innerHTML = `
    <div class="review-progress">第 ${s.index + 1} / ${s.questions.length} 題 · ${escapeHtml(subj?.name || '')}</div>
    <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
    <div class="card question-card" style="--card-accent:${color}">
      <div class="card-body">
        ${q.prompt ? `<p class="prompt">${escapeHtml(q.prompt)}</p>` : '<p class="hint">（這題只有圖片，請直接作答）</p>'}
        ${q.images && q.images.length ? `<div class="thumbs">${q.images.map(img => `<img src="${escapeHtml(img)}" class="thumb thumb-lg">`).join('')}</div>` : ''}
        ${body}
        <div id="answer-result" class="answer-result"></div>
      </div>
    </div>`;
  document.getElementById('btn-submit-answer').onclick = submitAnswer;
}

async function submitAnswer() {
  const s = reviewSession;
  const q = s.questions[s.index];
  const resultEl = document.getElementById('answer-result');

  let mine = '';
  if (q.qtype?.type === 'choice') {
    const checked = document.querySelector('input[name="answer"]:checked');
    if (!checked) { alert('請先選一個答案'); return; }
    const idx = parseInt(checked.value, 10);
    mine = (q.qtype.options[idx] || '').trim() || String.fromCharCode(65 + idx);
  } else {
    mine = document.getElementById('answer-input').value.trim();
    if (!mine) { alert('請輸入答案'); return; }
  }

  resultEl.textContent = '判定中…';
  resultEl.className = 'answer-result pending';

  let correct = false;
  let reason = '';
  let usedAi = false;

  try {
    const res = await invoke('grade_answer', {
      settings: state.aiSettings,
      question: q.prompt || '(圖片題)',
      correct: q.correct_answer,
      mine,
      images: q.images || [],
    });
    if (res.json && typeof res.json.correct === 'boolean') {
      correct = res.json.correct;
      reason = res.json.reason || '';
    } else {
      correct = /true/i.test(res.text) && !/false/i.test(res.text);
      reason = res.text.slice(0, 200);
    }
    usedAi = true;
  } catch (e) {
    // AI 未設定或呼叫失敗 → 用簡單比對，並明確標示
    const norm = t => String(t).replace(/\s+/g, '').toLowerCase();
    correct = norm(mine) === norm(q.correct_answer);
    reason = '（AI 未設定或呼叫失敗，使用簡單文字比對）' + String(e).slice(0, 120);
  }

  s.results.push({ questionId: q.id, correct });

  // 答完立刻更新進度條，不用等下一題
  const fill = document.querySelector('.progress-fill');
  if (fill) {
    fill.style.width = Math.round((s.results.length / s.questions.length) * 100) + '%';
  }

  resultEl.className = 'answer-result ' + (correct ? 'correct' : 'wrong');
  resultEl.innerHTML = `
    <div class="verdict">${correct ? '✅ 答對了！' : '❌ 答錯了'}</div>
    ${reason ? `<p>${escapeHtml(reason)}</p>` : ''}
    <p class="meta">正確答案：${escapeHtml(q.correct_answer)}${usedAi ? '' : '（未經 AI 判定）'}</p>
    <button class="btn primary" id="btn-next">下一題</button>`;
  document.getElementById('btn-next').onclick = () => { s.index++; renderReviewQuestion(); };

  await updateQuestionAfterReview(q, correct);
}

async function updateQuestionAfterReview(q, correct) {
  const STREAK_THRESHOLD = 3;
  q.wrong_count += correct ? 0 : 1;
  // 連續答對：答對 +1，答錯歸零
  q.correct_streak = correct ? q.correct_streak + 1 : 0;
  if (q.correct_streak >= STREAK_THRESHOLD) q.retired = true;

  // 間隔重複：答對把下次複習日往後推，答錯明天再來
  const today = localDateStr(new Date());
  q.last_reviewed_at = today;
  if (correct) {
    const idx = Math.min(Math.max(q.correct_streak - 1, 0), REVIEW_INTERVALS.length - 1);
    q.interval_days = REVIEW_INTERVALS[idx];
  } else {
    q.interval_days = 1;
  }
  q.next_review_at = addDays(today, q.interval_days);

  try {
    state.data = await invoke('update_question', { q });
  } catch (e) {
    console.error('更新錯題狀態失敗:', e);
  }
}

function renderReviewSummary() {
  const area = document.getElementById('review-area');
  const total = reviewSession.results.length;
  const correctCount = reviewSession.results.filter(r => r.correct).length;
  area.innerHTML = `
    <div class="review-summary">
      <h2>本輪完成！</h2>
      <p class="big">${correctCount} / ${total} 答對</p>
      <button class="btn primary" id="btn-again">再來一輪</button>
      <button class="btn" id="btn-back">回到記事本</button>
    </div>`;
  document.getElementById('btn-again').onclick = () => { reviewSession = null; renderReview(); };
  document.getElementById('btn-back').onclick = () => switchView('questions');
}

// ============================================================
// 行事曆／日記
// ============================================================

function renderDiary() {
  if (!state.data) return;
  const calEl = document.getElementById('diary-calendar');
  const listEl = document.getElementById('diary-list');
  const isCal = state.diaryMode === 'calendar';
  calEl.hidden = !isCal;
  listEl.hidden = isCal;

  document.getElementById('diary-mode-calendar').classList.toggle('active', isCal);
  document.getElementById('diary-mode-list').classList.toggle('active', !isCal);

  if (isCal) renderCalendar(calEl);
  else renderDiaryList(listEl);
}

function renderCalendar(container, animateMonth = false) {
  if (!state.data) return;
  const { year, month } = state.diaryMonth;
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayStr = localDateStr(new Date());
  const selected = state.diarySelectedDate || todayStr;

  let html = `
    <div class="calendar-head">
      <button class="btn small" id="cal-prev">‹ 上個月</button>
      <h2>${year} 年 ${month + 1} 月</h2>
      <button class="btn small" id="cal-next">下個月 ›</button>
    </div>
    <div class="calendar-grid">`;
  ['日', '一', '二', '三', '四', '五', '六'].forEach(d => html += `<div class="cal-header">${d}</div>`);
  for (let i = 0; i < firstDay; i++) html += '<div class="cal-cell empty"></div>';
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const entry = state.data.diary_entries.find(e => e.date === dateStr);
    const hasTask = entry && entry.tasks && entry.tasks.length > 0;
    const doneAll = hasTask && entry.tasks.every(t => t.done);
    const hasText = entry && (entry.plan_text || entry.actual_text);
    const dow = new Date(year, month, d).getDay();
    const weekend = (dow === 0 || dow === 6) ? 'weekend' : '';
    html += `<div class="cal-cell ${weekend} ${dateStr === todayStr ? 'today' : ''} ${dateStr === selected ? 'selected' : ''}" data-date="${dateStr}">
      <span class="cal-day">${d}</span>
      ${hasText ? '<span class="cal-dot text"></span>' : ''}
      ${hasTask ? `<span class="cal-dot ${doneAll ? 'done' : ''}"></span>` : ''}
    </div>`;
  }
  html += '</div>';
  // 月曆與日記卡片放同一個 grid：寬度夠寬時日記卡片會在月曆右邊，不夠寬就自動落到下方。
  container.innerHTML = `<div class="calendar-layout">
    <div class="calendar-main">${html}</div>
    <div id="diary-detail"></div>
  </div>`;

  document.getElementById('cal-prev').onclick = () => {
    state.diaryMonth.month--;
    if (state.diaryMonth.month < 0) { state.diaryMonth.month = 11; state.diaryMonth.year--; }
    renderCalendar(container, true);
  };
  document.getElementById('cal-next').onclick = () => {
    state.diaryMonth.month++;
    if (state.diaryMonth.month > 11) { state.diaryMonth.month = 0; state.diaryMonth.year++; }
    renderCalendar(container, true);
  };
  container.querySelectorAll('.cal-cell[data-date]').forEach(cell => {
    cell.onclick = () => showDiaryDetail(cell.dataset.date);
  });

  // 月份切換：整個月曆輕輕滑一下
  if (animateMonth && !prefersReducedMotion()) {
    const grid = container.querySelector('.calendar-grid');
    if (grid) {
      grid.animate(
        [
          { opacity: 0, transform: 'translateX(10px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
      );
    }
  }

  // 日記卡片一開始就存在：預設顯示今天（或使用者最後點的那一天）
  state.diarySelectedDate = selected;
  showDiaryDetail(selected);
}

function getOrCreateDiaryEntry(dateStr) {
  let entry = state.data.diary_entries.find(e => e.date === dateStr);
  if (!entry) {
    entry = { date: dateStr, plan_text: '', actual_text: '', tasks: [], updated_at: '' };
    state.data.diary_entries.push(entry);
  }
  return entry;
}

const WEEKDAY_LABELS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];

function weekdayLabel(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return WEEKDAY_LABELS[d.getDay()] || '';
}

function hhmm(date = new Date()) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

// 舊資料相容：「預計讀什麼」的內容轉成一條條任務（計畫＝任務），避免舊日記消失
function migrateDiaryPlans() {
  let changed = false;
  (state.data.diary_entries || []).forEach(e => {
    const plan = (e.plan_text || '').trim();
    if (!plan) return;
    e.tasks = e.tasks || [];
    const seen = new Set(e.tasks.map(t => (t.text || '').trim()));
    plan.split(/\r?\n|；|;/).map(s => s.trim()).filter(Boolean).forEach(line => {
      if (seen.has(line)) return;
      e.tasks.push({ id: uuid(), text: line, done: false });
      seen.add(line);
    });
    e.plan_text = '';
    changed = true;
  });
  return changed;
}

// ---------- 日記自動儲存 ----------
let diarySaveTimer = null;
let diaryPendingDate = null;

function setDiarySaveStatus(text) {
  const el = document.getElementById('diary-save-status');
  if (el) el.textContent = text;
}

function scheduleDiarySave(dateStr) {
  diaryPendingDate = dateStr;
  setDiarySaveStatus('儲存中…');
  clearTimeout(diarySaveTimer);
  diarySaveTimer = setTimeout(() => {
    diarySaveTimer = null;
    saveDiaryNow(dateStr);
  }, 600);
}

async function saveDiaryNow(dateStr) {
  if (!state.data) return;
  if (diaryPendingDate === dateStr) diaryPendingDate = null;
  // 只更新「目前顯示那一天」的狀態文字，避免切換日期後舊存檔回報蓋掉新卡片
  const setStatus = (t) => {
    if (state.diarySelectedDate === dateStr) setDiarySaveStatus(t);
  };
  const entry = state.data.diary_entries.find(e => e.date === dateStr);
  if (!entry) { setStatus(''); return; }

  const empty = !(entry.plan_text || '').trim()
    && !(entry.actual_text || '').trim()
    && !(entry.tasks || []).length;
  if (empty) {
    state.data.diary_entries = state.data.diary_entries.filter(e => e.date !== dateStr);
  } else {
    entry.updated_at = new Date().toISOString();
  }

  try {
    // 注意：save_data 成功時回傳 null，不可覆蓋 state.data
    await invoke('save_data', { data: state.data });
    setStatus(empty ? '' : `已自動儲存 · ${hhmm()}`);
    refreshCalendarDot(dateStr);
  } catch (e) {
    setStatus('儲存失敗：' + e);
  }
}

// 切換日期／離開前，把還在 debounce 的內容立刻送出
function flushDiarySave() {
  if (!diarySaveTimer) return;
  clearTimeout(diarySaveTimer);
  diarySaveTimer = null;
  const pending = diaryPendingDate;
  diaryPendingDate = null;
  if (pending) saveDiaryNow(pending);
}

// 只更新某一天的圓點，不重繪整個月曆（避免打字到一半被打斷）
function refreshCalendarDot(dateStr) {
  const cell = document.querySelector(`.cal-cell[data-date="${dateStr}"]`);
  if (!cell) return;
  const entry = state.data.diary_entries.find(e => e.date === dateStr);
  const tasks = entry?.tasks || [];
  const hasTask = tasks.length > 0;
  const doneAll = hasTask && tasks.every(t => t.done);
  const hasText = entry && (entry.plan_text || entry.actual_text);
  cell.querySelectorAll('.cal-dot').forEach(d => d.remove());
  if (hasText) cell.insertAdjacentHTML('beforeend', '<span class="cal-dot text"></span>');
  if (hasTask) cell.insertAdjacentHTML('beforeend', `<span class="cal-dot ${doneAll ? 'done' : ''}"></span>`);
}

function updateDiaryProgress(dateStr) {
  const top = document.querySelector('#diary-detail .card-top');
  if (!top) return;
  const tasks = state.data.diary_entries.find(e => e.date === dateStr)?.tasks || [];
  const done = tasks.filter(t => t.done).length;
  let pill = top.querySelector('.progress-pill');
  if (!tasks.length) { pill?.remove(); return; }
  if (!pill) {
    pill = document.createElement('span');
    top.appendChild(pill);
  }
  pill.className = 'progress-pill' + (done === tasks.length ? ' done' : '');
  pill.textContent = `${done}/${tasks.length}`;
}

function showDiaryDetail(dateStr) {
  const detail = document.getElementById('diary-detail');
  if (!detail) return;
  if (diaryPendingDate && diaryPendingDate !== dateStr) flushDiarySave();

  const prevDate = state.diarySelectedDate;
  state.diarySelectedDate = dateStr;
  // 單純「看」不建立資料；等使用者真的編輯才寫入 entry
  const entry = state.data.diary_entries.find(e => e.date === dateStr)
    || { date: dateStr, plan_text: '', actual_text: '', tasks: [], updated_at: '' };
  const tasks = entry.tasks || [];
  const doneCount = tasks.filter(t => t.done).length;

  detail.innerHTML = `
    <div class="card diary-editor">
      <div class="card-top">
        <h3>${dateStr} <span class="dow">${weekdayLabel(dateStr)}</span></h3>
        ${tasks.length ? `<span class="progress-pill ${doneCount === tasks.length ? 'done' : ''}">${doneCount}/${tasks.length}</span>` : ''}
      </div>
      <div class="card-body">
        <div class="section-label">今天要讀的</div>
        <div class="task-list">
          ${tasks.map(t => `
            <div class="task-row ${t.done ? 'is-done' : ''}">
              <label class="checkbox"><input type="checkbox" data-task-id="${t.id}" ${t.done ? 'checked' : ''}><span>${escapeHtml(t.text)}</span></label>
              <button class="task-del" data-remove-task="${t.id}" title="刪除">✕</button>
            </div>`).join('') || '<p class="hint">還沒有任務，在下面打一項就好。</p>'}
        </div>
        <input id="diary-task-input" class="task-input" type="text" placeholder="＋ 新增任務，按 Enter">
        <div class="diary-divider"></div>
        <div class="section-label">筆記（實際讀了什麼）</div>
        <textarea id="diary-actual" placeholder="今天讀到哪裡、哪裡卡住、明天要補什麼…">${escapeHtml(entry.actual_text || '')}</textarea>
        <div class="save-status" id="diary-save-status">${entry.updated_at ? `已儲存 · ${hhmm(new Date(entry.updated_at))}` : ''}</div>
      </div>
    </div>`;

  // 換日期時卡片滑入；同一天勾任務造成的重繪不重播
  if (prevDate && prevDate !== dateStr && !prefersReducedMotion()) {
    const card = detail.querySelector('.diary-editor');
    if (card) {
      card.animate(
        [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
      );
    }
  }

  // 讓外層 grid 知道右欄有內容，寬度夠時才把卡片排到月曆右邊
  const layout = detail.closest('.calendar-layout');
  if (layout) layout.classList.add('has-detail');
  // 標出目前選取的那一天
  document.querySelectorAll('.cal-cell[data-date]').forEach(cell => {
    cell.classList.toggle('selected', cell.dataset.date === dateStr);
  });

  const rerender = () => showDiaryDetail(dateStr);

  detail.querySelectorAll('[data-task-id]').forEach(cb => {
    cb.onchange = () => {
      const task = (getOrCreateDiaryEntry(dateStr).tasks || [])
        .find(t => t.id === cb.dataset.taskId);
      if (!task) return;
      task.done = cb.checked;
      cb.closest('.task-row')?.classList.toggle('is-done', task.done);
      updateDiaryProgress(dateStr);
      scheduleDiarySave(dateStr);
    };
  });

  detail.querySelectorAll('[data-remove-task]').forEach(btn => {
    btn.onclick = () => {
      const target = getOrCreateDiaryEntry(dateStr);
      target.tasks = (target.tasks || []).filter(t => t.id !== btn.dataset.removeTask);
      scheduleDiarySave(dateStr);
      rerender();
    };
  });

  const input = document.getElementById('diary-task-input');
  input.onkeydown = (ev) => {
    if (ev.key !== 'Enter') return;
    const text = input.value.trim();
    if (!text) return;
    const target = getOrCreateDiaryEntry(dateStr);
    target.tasks = target.tasks || [];
    target.tasks.push({ id: uuid(), text, done: false });
    scheduleDiarySave(dateStr);
    rerender();
    document.getElementById('diary-task-input')?.focus();
  };

  const ta = document.getElementById('diary-actual');
  ta.oninput = () => {
    getOrCreateDiaryEntry(dateStr).actual_text = ta.value;
    scheduleDiarySave(dateStr);
  };
}

function renderDiaryList(container) {
  const entries = [...state.data.diary_entries]
    .filter(e => e.plan_text || e.actual_text || (e.tasks && e.tasks.length))
    .sort((a, b) => b.date.localeCompare(a.date));
  if (!entries.length) {
    container.innerHTML = '<p class="empty">還沒有任何日記。</p>';
    return;
  }
  container.innerHTML = entries.map(e => {
    const tasks = e.tasks || [];
    const done = tasks.filter(t => t.done).length;
    return `
    <div class="card diary-card">
      <div class="card-top">
        <h3>${escapeHtml(e.date)} <span class="dow">${weekdayLabel(e.date)}</span></h3>
        ${tasks.length ? `<span class="progress-pill ${done === tasks.length ? 'done' : ''}">${done}/${tasks.length}</span>` : ''}
      </div>
      <div class="card-body">
        ${e.plan_text ? `<p class="meta">計畫：${escapeHtml(e.plan_text)}</p>` : ''}
        ${tasks.length ? `<ul class="diary-tasks">${tasks.map(t => `<li class="${t.done ? 'done' : ''}">${t.done ? '☑' : '☐'} ${escapeHtml(t.text)}</li>`).join('')}</ul>` : ''}
        ${e.actual_text ? `<p class="meta">實際：${escapeHtml(e.actual_text)}</p>` : ''}
      </div>
    </div>`;
  }).join('');
}

document.getElementById('diary-mode-calendar').onclick = () => { state.diaryMode = 'calendar'; renderDiary(); };
document.getElementById('diary-mode-list').onclick = () => { state.diaryMode = 'list'; renderDiary(); };

// ============================================================
// 進度看板（每科多條進度條；格子自己填、點一下勾）
// ============================================================

const DEFAULT_TRACK_NAMES = ['學校進度', '作業進度', '複習進度'];

function progressBoard() {
  if (!state.data.progress_board) {
    state.data.progress_board = { subjects: [] };
  }
  const board = state.data.progress_board;
  if (!board.subjects) board.subjects = [];
  return board;
}

/// 每個科目至少要有一組進度條（第一次進來預設三條）
function ensureProgressBlocks() {
  const board = progressBoard();
  let changed = false;
  (state.data.subjects || []).forEach(sub => {
    let block = board.subjects.find(b => b.subject_id === sub.id);
    if (!block) {
      block = {
        subject_id: sub.id,
        tracks: DEFAULT_TRACK_NAMES.map(name => ({
          id: uuid(), name, folder: '', cells: [], children: [], linked_track_id: '',
        })),
        folders: [],
      };
      board.subjects.push(block);
      changed = true;
    }
    if (!Array.isArray(block.folders)) {
      block.folders = [];
      changed = true;
    }
    // 舊資料：進度條上記了資料夾名，但清單裡沒有 → 補進去
    (block.tracks || []).forEach(t => {
      const f = (t.folder || '').trim();
      if (f && !block.folders.includes(f)) {
        block.folders.push(f);
        changed = true;
      }
    });
  });
  return changed;
}

function findBlock(subjectId) {
  return progressBoard().subjects.find(b => b.subject_id === subjectId) || null;
}

/// 找進度條（含子進度），回傳 { track, siblings }；siblings 用來刪除／同步
function findTrackPath(subjectId, trackId) {
  const block = findBlock(subjectId);
  if (!block) return null;
  const walk = (list) => {
    for (const t of list) {
      if (t.id === trackId) return { track: t, siblings: list };
      if (t.children && t.children.length) {
        const found = walk(t.children);
        if (found) return found;
      }
    }
    return null;
  };
  return walk(block.tracks || []);
}

function findTrack(subjectId, trackId) {
  const path = findTrackPath(subjectId, trackId);
  return path ? path.track : null;
}

/// 一條進度條（含所有子進度）的格子
function allCells(tr) {
  let out = [...(tr.cells || [])];
  (tr.children || []).forEach(child => { out = out.concat(allCells(child)); });
  return out;
}

let progressSaveTimer = null;
let popCellId = '';
function saveProgressSoon() {
  clearTimeout(progressSaveTimer);
  progressSaveTimer = setTimeout(() => saveSilently(), 400);
}

function progressCellsHtml(subjectId, trackId, cells) {
  return `
    ${(cells || []).map(c => `
      <button class="pgcell ${c.done ? 'done' : ''}" data-cell="${c.id}"
              data-subject="${subjectId}" data-track="${trackId}"
              title="${c.done && c.done_at ? '勾選於 ' + escapeHtml(String(c.done_at).slice(0, 10)) : '點一下勾選'}">
        <span class="pg-label">${c.done ? '✓ ' : ''}${escapeHtml(c.label)}</span>
        <span class="pg-x" data-del-cell="${c.id}" data-subject="${subjectId}" data-track="${trackId}">✕</span>
      </button>`).join('')}
    <input class="pgcell-input" data-new-cell="${trackId}" data-subject="${subjectId}"
           placeholder="＋ 新增格子（可貼多行）">`;
}

/// 子進度：一行（名稱＋進度條＋0/x），點開才看到格子
function progressSubHtml(subjectId, tr) {
  const cells = tr.cells || [];
  const total = cells.length;
  const done = cells.filter(c => c.done).length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return `
    <details class="pg-sub">
      <summary>
        <button class="pg-sub-name" data-rename-track="${tr.id}" data-subject="${subjectId}"
                title="點一下改名">${escapeHtml(tr.name)}</button>
        <div class="pg-bar"><div style="width:${pct}%"></div></div>
        <span class="pg-count">${done}/${total}</span>
        <button class="task-del" data-del-track="${tr.id}" data-subject="${subjectId}"
                title="刪除這條子進度">✕</button>
      </summary>
      <div class="pg-cells">${progressCellsHtml(subjectId, tr.id, cells)}</div>
    </details>`;
}

/// 「對應」下拉：讓使用者自己指定這條進度要跟哪一條比（只給科目最上層、非學校進度用）
/// 學校進度不比較，但保留同寬的空位，讓每一條的進度條右緣對齊。
function linkSelectHtml(subjectId, tr) {
  const block = findBlock(subjectId);
  if (!block) return '';
  const isTop = (block.tracks || []).some(t => t.id === tr.id);
  if (!isTop) return '';
  const others = (block.tracks || []).filter(t => t.id !== tr.id);
  if (!others.length) return '';
  if (/學校/.test(tr.name)) return '<span class="pg-link pg-link-empty" title="其他進度可以對應到這條">基準</span>';
  return `
    <span class="pg-link">
      對應
      <select data-link-track="${tr.id}" data-subject="${subjectId}"
              title="選一條進度來比對（首頁會顯示落後）">
        <option value="">（不比較）</option>
        ${others.map(o => `<option value="${o.id}" ${tr.linked_track_id === o.id ? 'selected' : ''}>${escapeHtml(o.folder ? o.folder + '｜' + o.name : o.name)}</option>`).join('')}
      </select>
    </span>`;
}

function progressTrackHtml(subjectId, tr) {
  const hasChildren = (tr.children || []).length > 0;
  const cells = allCells(tr);
  const total = cells.length;
  const done = cells.filter(c => c.done).length;
  const pct = total ? Math.round((done / total) * 100) : 0;

  const head = `
      <div class="pg-head">
        <button class="pg-name" data-rename-track="${tr.id}" data-subject="${subjectId}"
                title="點一下改名">${escapeHtml(tr.name)}</button>
        <div class="pg-bar"><div style="width:${pct}%"></div></div>
        <span class="pg-count">${done}/${total}</span>
      </div>
      <div class="pg-tools">
        ${linkSelectHtml(subjectId, tr)}
        <span class="pg-tools-spacer"></span>
        <button class="btn small" data-add-sub="${tr.id}" data-subject="${subjectId}"
                title="在這條進度底下再加一條小進度">＋ 子進度</button>
        <button class="task-del" data-del-track="${tr.id}" data-subject="${subjectId}"
                title="刪除這條進度條">✕</button>
      </div>`;

  if (hasChildren) {
    return `
      <div class="pg-track pg-section" data-track-id="${tr.id}" data-subject="${subjectId}">
        ${head}
        <div class="pg-sub-box">
          ${tr.children.map(child => progressSubHtml(subjectId, child)).join('')}
        </div>
        ${(tr.cells || []).length
          ? `<div class="pg-cells">${progressCellsHtml(subjectId, tr.id, tr.cells)}</div>`
          : ''}
      </div>`;
  }

  return `
    <div class="pg-track" data-track-id="${tr.id}" data-subject="${subjectId}">
      ${head}
      <div class="pg-cells">${progressCellsHtml(subjectId, tr.id, tr.cells || [])}</div>
    </div>`;
}

function renderProgress() {
  if (!state.data) return;
  const area = document.getElementById('progress-area');
  if (!area) return;
  if (ensureProgressBlocks()) saveSilently();

  const subjects = state.data.subjects || [];
  if (!subjects.length) {
    area.innerHTML = '<p class="empty">還沒有科目。先到設定頁新增，或到記事本建立。</p>';
    return;
  }

  area.innerHTML = `
    <div class="card">
      <div class="card-body">
        <label class="checkbox">
          <input type="checkbox" id="progress-sync" ${state.progressSync ? 'checked' : ''}>
          新增格子時，同步加到同一科目的其他進度條（學校教到哪，作業／複習就一起排進來）
        </label>
        <p class="hint">拖曳進度條的標題列就能搬進資料夾；拖回最上面的未分組區＝移出資料夾。要比較落後，請在作業／複習進度用「對應 →」自己選一條學校進度，沒設定就不比較。</p>
      </div>
    </div>
  ` + '<div class="progress-grid">' + subjects.map(sub => {
    const block = findBlock(sub.id);
    const color = subjectColor(sub.id);
    const tracks = (block && block.tracks) || [];

    // 依資料夾分組（未分組的平鋪在最上面）
    const groups = new Map();
    tracks.forEach(tr => {
      const key = (tr.folder || '').trim();
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(tr);
    });
    const ungrouped = groups.get('') || [];
    // 資料夾清單＝使用者建立的 + 進度條上實際用到的（避免舊資料漏掉）
    const folderNames = [...new Set([
      ...((block && block.folders) || []),
      ...[...groups.keys()].filter(Boolean),
    ])];

    const folderHtml = folderNames.map(name => {
      const items = groups.get(name) || [];
      return `
      <details class="pg-folder" open data-folder="${escapeHtml(name)}" data-subject="${sub.id}">
        <summary>
          <span class="pg-folder-name">${escapeHtml(name)}</span>
          <span class="hint">${items.length} 條</span>
          <span class="pg-folder-actions">
            <button class="btn small" data-add-track-in-folder="${escapeHtml(name)}" data-subject="${sub.id}">＋ 進度條</button>
            <button class="btn small" data-rename-folder="${escapeHtml(name)}" data-subject="${sub.id}">改名</button>
            <button class="task-del" data-del-folder="${escapeHtml(name)}" data-subject="${sub.id}" title="刪除資料夾">✕</button>
          </span>
        </summary>
        <div class="pg-folder-body">
          ${items.map(tr => progressTrackHtml(sub.id, tr)).join('')
            || '<p class="hint">這個資料夾還是空的，可以按「＋ 進度條」放東西進來。</p>'}
        </div>
      </details>`;
    }).join('');

    return `
      <div class="card pg-card" style="--card-accent:${color}">
        <div class="card-top">
          <h3><span class="badge subject" style="background:${color}1f;color:${color}">${escapeHtml(sub.name)}</span></h3>
          <span class="card-actions">
            <button class="btn small" data-add-folder="${sub.id}">＋ 新增資料夾</button>
            <button class="btn small" data-add-track="${sub.id}">＋ 新增進度條</button>
          </span>
        </div>
        <div class="card-body">
          <div class="pg-ungrouped" data-folder="" data-subject="${sub.id}">
            ${ungrouped.map(tr => progressTrackHtml(sub.id, tr)).join('')}
            ${(!ungrouped.length && folderNames.length) ? '<p class="hint">把進度條拖到這裡，就會移出資料夾（未分組）。</p>' : ''}
          </div>
          ${folderHtml}
          ${(tracks.length || folderNames.length) ? '' : '<p class="hint">還沒有進度條。可以先建立資料夾，或直接新增一條。</p>'}
        </div>
      </div>`;
  }).join('') + '</div>' + questionStatsHtml();
  const syncBox = document.getElementById('progress-sync');
  if (syncBox) {
    syncBox.onchange = () => { state.progressSync = syncBox.checked; };
  }
  bindProgress(area);
  bindProgressDrag(area);

  if (popCellId) {
    const just = area.querySelector(`[data-cell="${popCellId}"]`);
    if (just) {
      just.classList.add('just-checked');
      setTimeout(() => just.classList.remove('just-checked'), 400);
    }
    popCellId = '';
  }
}

/// 錯題分佈（依科目、錯因）與最常錯的題目
function questionStatsHtml() {
  const qs = (state.data.questions || []).filter(q => q.kind !== 'note');
  if (!qs.length) return '';
  const bySubject = {};
  qs.forEach(q => { bySubject[q.subject_id] = (bySubject[q.subject_id] || 0) + 1; });
  const byCause = {};
  qs.forEach(q => (q.error_cause_ids || []).forEach(id => {
    byCause[id] = (byCause[id] || 0) + 1;
  }));
  const maxS = Math.max(1, ...Object.values(bySubject));
  const maxC = Math.max(1, ...Object.values(byCause));

  const rows = (obj, nameOf, max) => Object.entries(obj)
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => `
      <div class="stat-row">
        <span class="stat-label">${escapeHtml(nameOf(id))}</span>
        <div class="stat-bar"><div style="width:${Math.round((n / max) * 100)}%"></div></div>
        <span class="stat-count">${n}</span>
      </div>`).join('');

  const subjectRows = rows(bySubject, id =>
    (state.data.subjects.find(x => x.id === id) || {}).name || '(未分類)', maxS);
  const causeRows = rows(byCause, id =>
    (state.data.error_causes.find(x => x.id === id) || {}).name || '(未分類)', maxC);

  const hardest = [...qs]
    .filter(q => (q.wrong_count || 0) > 0)
    .sort((a, b) => b.wrong_count - a.wrong_count)
    .slice(0, 5)
    .map(q => `<li>${escapeHtml(String(q.prompt || '(圖片題)').slice(0, 40))}
      <span class="badge warn">錯 ${q.wrong_count} 次</span></li>`)
    .join('');

  return `
    <div class="card">
      <div class="card-top"><h3>錯題分佈</h3></div>
      <div class="card-body">
        <div class="stat-grid">
          <div>
            <div class="section-label">依科目</div>
            ${subjectRows || '<p class="hint">還沒有錯題。</p>'}
          </div>
          <div>
            <div class="section-label">依錯因</div>
            ${causeRows || '<p class="hint">還沒有標記錯因。</p>'}
          </div>
        </div>
        ${hardest ? `<div class="section-label" style="margin-top:14px">最常錯的題目</div>
          <ul class="hardest-list">${hardest}</ul>` : ''}
      </div>
    </div>`;
}

/// 把一段文字拆成多個格子（換行、逗號、頓號、分號都算分隔）
function addProgressCells(inp, raw) {
  const text = String(raw || '').trim();
  if (!text) return;
  const tr = findTrack(inp.dataset.subject, inp.dataset.newCell);
  if (!tr) return;
  const labels = text.split(/[\n,，、;；]+/).map(t => t.trim()).filter(Boolean);
  if (!labels.length) return;
  labels.forEach(label => {
    tr.cells.push({ id: uuid(), label, done: false, done_at: '' });
  });

  // 同步到同科的其他進度條（不重複加同名格子）
  if (state.progressSync) {
    const path = findTrackPath(inp.dataset.subject, tr.id);
    const block = findBlock(inp.dataset.subject);
    // 只同步「科目最上層」的進度條（學校／作業／複習）；
    // 子進度（習作、講義…）各自獨立，不互相同步。
    if (path && block && path.siblings === block.tracks) {
      path.siblings
        .filter(t => t.id !== tr.id && (t.folder || '') === (tr.folder || ''))
        .forEach(other => {
        const existing = new Set(other.cells.map(c => normalizeUnit(c.label)));
        labels.forEach(label => {
          if (existing.has(normalizeUnit(label))) return;
          other.cells.push({ id: uuid(), label, done: false, done_at: '' });
          existing.add(normalizeUnit(label));
        });
      });
    }
  }
  saveProgressSoon();
  const trackId = inp.dataset.newCell;
  renderProgress();
  const again = document.querySelector(`[data-new-cell="${trackId}"]`);
  if (again) again.focus();
}

/// 拖曳搬移：把進度條拖到資料夾上就搬進去，拖到未分組區就搬出來
function bindProgressDrag(area) {
  const drag = { trackId: '', subjectId: '' };

  area.querySelectorAll('.pg-track[data-track-id]').forEach(el => {
    const head = el.querySelector('.pg-head');
    if (!head) return;
    head.draggable = true;
    head.addEventListener('dragstart', (e) => {
      const block = findBlock(el.dataset.subject);
      const path = findTrackPath(el.dataset.subject, el.dataset.trackId);
      // 只有科目最上層的進度條可以搬（子進度跟著母進度走）
      if (!block || !path || path.siblings !== block.tracks) {
        e.preventDefault();
        return;
      }
      drag.trackId = el.dataset.trackId;
      drag.subjectId = el.dataset.subject;
      e.dataTransfer.setData('text/plain', el.dataset.trackId);
      e.dataTransfer.effectAllowed = 'move';
      el.classList.add('dragging');
    });
    head.addEventListener('dragend', () => {
      el.classList.remove('dragging');
      area.querySelectorAll('.drop-target').forEach(x => x.classList.remove('drop-target'));
      drag.trackId = '';
    });
  });

  const zones = [
    ...area.querySelectorAll('.pg-folder[data-folder]'),
    ...area.querySelectorAll('.pg-ungrouped'),
  ];
  zones.forEach(zone => {
    zone.addEventListener('dragover', (e) => {
      if (!drag.trackId || zone.dataset.subject !== drag.subjectId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      zone.classList.add('drop-target');
    });
    zone.addEventListener('dragleave', (e) => {
      if (e.relatedTarget && zone.contains(e.relatedTarget)) return;
      zone.classList.remove('drop-target');
    });
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('drop-target');
      const trackId = drag.trackId || e.dataTransfer.getData('text/plain');
      if (!trackId) return;
      if (zone.dataset.subject !== drag.subjectId) {
        alert('只能搬到同一個科目的資料夾');
        return;
      }
      const path = findTrackPath(zone.dataset.subject, trackId);
      if (!path) return;
      const folder = zone.dataset.folder || '';
      if ((path.track.folder || '') === folder) return;
      path.track.folder = folder;
      drag.trackId = '';
      saveProgressSoon();
      renderProgress();
    });
  });
}

function bindProgress(area) {
  // 勾／取消勾（點格子本體）
  area.querySelectorAll('.pgcell').forEach(btn => {
    btn.onclick = (ev) => {
      if (ev.target.closest('[data-del-cell]')) return;
      const tr = findTrack(btn.dataset.subject, btn.dataset.track);
      if (!tr) return;
      const cell = tr.cells.find(c => c.id === btn.dataset.cell);
      if (!cell) return;
      cell.done = !cell.done;
      cell.done_at = cell.done ? new Date().toISOString() : '';
      popCellId = cell.id;
      saveProgressSoon();
      renderProgress();
    };
  });

  // 刪除格子（格子右上角的小 ✕）
  area.querySelectorAll('[data-del-cell]').forEach(x => {
    x.onclick = (ev) => {
      ev.stopPropagation();
      const tr = findTrack(x.dataset.subject, x.dataset.track);
      if (!tr) return;
      if (!confirm('刪除這個格子？')) return;
      tr.cells = tr.cells.filter(c => c.id !== x.dataset.delCell);
      saveProgressSoon();
      renderProgress();
    };
  });

  // 新增格子：Enter 加入；貼上多行（或逗號、頓號分隔）會一次拆成多格
  area.querySelectorAll('[data-new-cell]').forEach(inp => {
    inp.onkeydown = (ev) => {
      if (ev.key !== 'Enter') return;
      addProgressCells(inp, inp.value);
    };
    inp.onpaste = (ev) => {
      const text = ev.clipboardData ? ev.clipboardData.getData('text') : '';
      if (!/[\n,，、;；]/.test(text)) return; // 單筆就照一般貼上
      ev.preventDefault();
      addProgressCells(inp, text);
    };
  });

  // 進度條改名
  area.querySelectorAll('[data-rename-track]').forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const tr = findTrack(btn.dataset.subject, btn.dataset.renameTrack);
      if (!tr) return;
      const name = prompt('進度條名稱：', tr.name);
      if (name === null) return;
      const trimmed = name.trim();
      if (!trimmed) return;
      tr.name = trimmed;
      saveProgressSoon();
      renderProgress();
    };
  });

  // 刪除整條進度條
  area.querySelectorAll('[data-del-track]').forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const path = findTrackPath(btn.dataset.subject, btn.dataset.delTrack);
      if (!path) return;
      const tr = path.track;
      const n = allCells(tr).length;
      const extra = (tr.children || []).length ? `與 ${tr.children.length} 條子進度` : '';
      if (!confirm(`刪除「${tr.name}」${extra}、共 ${n} 個格子？`)) return;
      const idx = path.siblings.findIndex(t => t.id === tr.id);
      if (idx >= 0) path.siblings.splice(idx, 1);
      saveProgressSoon();
      renderProgress();
    };
  });

  // 「對應」下拉：設定要比對的進度條
  area.querySelectorAll('[data-link-track]').forEach(sel => {
    sel.onchange = () => {
      const tr = findTrack(sel.dataset.subject, sel.dataset.linkTrack);
      if (!tr) return;
      tr.linked_track_id = sel.value;
      saveProgressSoon();
      renderProgress();
    };
  });

  // 新增資料夾（可以空著，像檔案總管）
  area.querySelectorAll('[data-add-folder]').forEach(btn => {
    btn.onclick = () => {
      const block = findBlock(btn.dataset.addFolder);
      if (!block) return;
      const name = prompt('資料夾名稱（例：第一冊、作業、複習）');
      if (name === null || !name.trim()) return;
      const trimmed = name.trim();
      block.folders = block.folders || [];
      if (!block.folders.includes(trimmed)) block.folders.push(trimmed);
      saveProgressSoon();
      renderProgress();
    };
  });

  // 直接在資料夾裡新增進度條
  area.querySelectorAll('[data-add-track-in-folder]').forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const block = findBlock(btn.dataset.subject);
      if (!block) return;
      const name = prompt('進度條名稱（例：學校進度）');
      if (name === null || !name.trim()) return;
      block.tracks.push({
        id: uuid(), name: name.trim(), folder: btn.dataset.addTrackInFolder,
        cells: [], children: [], linked_track_id: '',
      });
      saveProgressSoon();
      renderProgress();
    };
  });

  // 資料夾改名
  area.querySelectorAll('[data-rename-folder]').forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const block = findBlock(btn.dataset.subject);
      if (!block) return;
      const oldName = btn.dataset.renameFolder;
      const name = prompt('資料夾新名稱：', oldName);
      if (name === null || !name.trim()) return;
      const newName = name.trim();
      if (newName === oldName) return;
      block.folders = (block.folders || []).map(f => (f === oldName ? newName : f));
      const walk = (list) => (list || []).forEach(t => {
        if ((t.folder || '') === oldName) t.folder = newName;
        walk(t.children);
      });
      walk(block.tracks);
      saveProgressSoon();
      renderProgress();
    };
  });

  // 刪除資料夾（連同裡面的進度條）
  area.querySelectorAll('[data-del-folder]').forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const block = findBlock(btn.dataset.subject);
      if (!block) return;
      const name = btn.dataset.delFolder;
      const inside = (block.tracks || []).filter(t => (t.folder || '') === name);
      const cells = inside.reduce((n, t) => n + allCells(t).length, 0);
      const msg = inside.length
        ? `刪除資料夾「${name}」與裡面的 ${inside.length} 條進度條（共 ${cells} 個格子）？`
        : `刪除空資料夾「${name}」？`;
      if (!confirm(msg)) return;
      block.tracks = (block.tracks || []).filter(t => (t.folder || '') !== name);
      block.folders = (block.folders || []).filter(f => f !== name);
      saveProgressSoon();
      renderProgress();
    };
  });

  // 新增子進度
  area.querySelectorAll('[data-add-sub]').forEach(btn => {
    btn.onclick = (ev) => {
      ev.stopPropagation();
      const path = findTrackPath(btn.dataset.subject, btn.dataset.addSub);
      if (!path) return;
      const name = prompt('子進度名稱（例：習作、講義、課本習題）');
      if (name === null || !name.trim()) return;
      path.track.children = path.track.children || [];
      path.track.children.push({
        id: uuid(), name: name.trim(), folder: path.track.folder || '', cells: [], children: [],
      });
      saveProgressSoon();
      renderProgress();
    };
  });

  // 新增進度條
  area.querySelectorAll('[data-add-track]').forEach(btn => {
    btn.onclick = () => {
      const block = findBlock(btn.dataset.addTrack);
      if (!block) return;
      const name = prompt('新進度條名稱（例：訂正進度）');
      if (name === null || !name.trim()) return;
      const existing = [...new Set(block.tracks.map(t => t.folder).filter(Boolean))];
      const folder = prompt(
        `放在哪個資料夾？（留空＝未分組${existing.length ? '；現有：' + existing.join('、') : ''}）`,
        ''
      );
      if (folder === null) return;
      block.tracks.push({ id: uuid(), name: name.trim(), folder: folder.trim(), cells: [] });
      saveProgressSoon();
      renderProgress();
    };
  });

}

// ============================================================
// 課本弱點分析
// ============================================================

function renderTextbook() {
  if (!state.data) return;
  const area = document.getElementById('textbook-area');
  // 課本弱點目前暫時從選單隱藏（程式與資料保留）；沒有容器就直接跳過。
  if (!area) return;
  const subjects = state.data.subjects || [];
  const textbooks = state.data.textbooks || [];
  const reports = state.data.weakness_reports || [];
  const drills = state.data.drills || [];

  // 弱點分析用哪個模型，決定預設閱讀方式（Gemini 可以直接吃整本 PDF）
  const weaknessProvider = (state.aiSettings?.providers || []).find(
    p => p.id === state.aiSettings?.task_config?.weakness_provider_id
  );
  const defaultMode = /generativelanguage\.googleapis\.com/.test(weaknessProvider?.base_url || '')
    ? 'pdf'
    : 'pages';

  area.innerHTML = `
    <div class="card">
      <div class="card-top">
        <h3>課本</h3>
        <button class="btn small primary" id="btn-import-textbook">＋ 匯入 PDF</button>
      </div>
      <div class="card-body">
        ${textbooks.length ? textbooks.map(t => {
          const subj = subjects.find(s => s.id === t.subject_id);
          const hasText = (t.pages || []).some(p => (p.text || '').trim().length > 20);
          return `
            <div class="provider-row">
              <div>
                <b>${escapeHtml(t.title)}</b>
                <div class="meta">${escapeHtml(subj?.name || '(未分類)')} · ${t.page_count} 頁</div>
              </div>
              ${t.pdf_file
                ? '<span class="badge">頁面影像可用</span>'
                : '<span class="badge retired">只有原始路徑</span>'}
              ${hasText ? '' : '<span class="badge">無文字層</span>'}
              <button class="btn small danger" data-delete-textbook="${t.id}">刪除</button>
            </div>`;
        }).join('') : '<p class="hint">還沒有匯入課本。按右上角「匯入 PDF」。</p>'}
      </div>
    </div>

    <div class="card">
      <div class="card-top"><h3>弱點分析</h3></div>
      <div class="card-body">
        ${textbooks.length && subjects.length ? `
          <div class="form-row">
            <label>課本</label>
            <select id="analysis-textbook">
              ${textbooks.map(t => `<option value="${t.id}">${escapeHtml(t.title)}（${t.page_count} 頁）</option>`).join('')}
            </select>
            <label>頁數</label>
            <input type="number" id="analysis-from" value="1" min="1" class="num-input">
            <span>～</span>
            <input type="number" id="analysis-to" value="${textbooks[0]?.page_count || 1}" min="1" class="num-input">
          </div>
          <div class="form-row">
            <label>閱讀方式</label>
            <select id="analysis-mode">
              <option value="pdf" ${defaultMode === 'pdf' ? 'selected' : ''}>直接送整本 PDF（Gemini，最快）</option>
              <option value="pages" ${defaultMode === 'pages' ? 'selected' : ''}>頁面影像（指定頁，任何視覺模型）</option>
              <option value="text">純文字（最快，只讀文字層）</option>
            </select>
            <button class="btn primary" id="btn-analyze">分析弱點</button>
          </div>
          <p class="hint">
            「直接送 PDF」把整本檔案交給模型（Gemini 這類支援文件的模型；上限 18 MB，用文字指定只看哪幾頁）；
            「頁面影像」把指定頁轉成圖片，任何視覺模型都能用，一次最多 12 頁（掃描檔請用這個）；
            「純文字」最省 token 但看不到圖表。
          </p>
          <p class="hint" id="analyze-status"></p>
        ` : '<p class="hint">先建立科目並匯入課本。</p>'}
      </div>
    </div>

    <div class="card">
      <div class="card-top"><h3>弱點報告</h3></div>
      <div class="card-body">
        ${reports.length ? [...reports].reverse().map(r => `
          <div class="weakness-item">
            <div class="card-top">
              <b>${escapeHtml(r.weakness)}</b>
              <span class="badge">嚴重度 ${Math.round((r.severity || 0) * 100)}%</span>
              <span class="card-actions">
                <button class="btn small primary" data-drill-report="${r.id}">出題</button>
                <button class="btn small danger" data-delete-report="${r.id}">刪除</button>
              </span>
            </div>
            <div class="severity"><div style="width:${Math.round((r.severity || 0) * 100)}%"></div></div>
            <p class="meta">${escapeHtml(r.explanation || '')}</p>
          </div>`).join('') : '<p class="hint">還沒有弱點分析。</p>'}
      </div>
    </div>

    <div class="card">
      <div class="card-top"><h3>弱點練習</h3></div>
      <div class="card-body">
        ${drills.length ? drills.map(d => drillCardHtml(d)).join('') : '<p class="hint">還沒有練習題。先分析弱點，再按「出題」。</p>'}
      </div>
    </div>`;

  document.getElementById('btn-import-textbook').onclick = importTextbook;
  area.querySelectorAll('[data-delete-textbook]').forEach(btn => {
    btn.onclick = async () => {
      if (!confirm('刪除這本課本？')) return;
      state.data = await invoke('delete_textbook', { id: btn.dataset.deleteTextbook });
      renderTextbook();
    };
  });

  const analyzeBtn = document.getElementById('btn-analyze');
  if (analyzeBtn) analyzeBtn.onclick = analyzeWeakness;

  area.querySelectorAll('[data-drill-report]').forEach(btn => {
    btn.onclick = () => generateDrills(btn.dataset.drillReport);
  });
  area.querySelectorAll('[data-delete-report]').forEach(btn => {
    btn.onclick = async () => {
      if (!confirm('刪除這份弱點報告？')) return;
      state.data = await invoke('delete_weakness_report', { id: btn.dataset.deleteReport });
      renderTextbook();
    };
  });
  area.querySelectorAll('[data-submit-drill]').forEach(btn => {
    btn.onclick = () => submitDrill(btn.dataset.submitDrill);
  });
  area.querySelectorAll('[data-delete-drill]').forEach(btn => {
    btn.onclick = async () => {
      if (!confirm('刪除這道練習題？')) return;
      state.data = await invoke('delete_drill', { id: btn.dataset.deleteDrill });
      renderTextbook();
    };
  });
}

function drillCardHtml(d) {
  const isChoice = d.qtype?.type === 'choice';
  return `
    <div class="drill-item" data-drill-card="${d.id}">
      <div class="meta">弱點：${escapeHtml(d.weakness || '')}${d.correct_streak > 0 ? ` · 連續答對 ${d.correct_streak}` : ''}</div>
      <p class="prompt">${escapeHtml(d.prompt || '')}</p>
      ${isChoice
        ? `<div class="options-input">
            ${d.qtype.options.map((o, i) => `
              <label class="option-label">
                <input type="radio" name="drill-${d.id}" value="${i}">
                ${String.fromCharCode(65 + i)}. ${escapeHtml(o)}
              </label>`).join('')}
          </div>`
        : `<input type="text" class="answer-input" data-drill-input="${d.id}" placeholder="輸入答案…">`}
      <div class="row-actions">
        <button class="btn small primary" data-submit-drill="${d.id}">提交</button>
        <button class="btn small danger" data-delete-drill="${d.id}">刪除</button>
      </div>
      <div class="answer-result" data-drill-result="${d.id}"></div>
      ${d.explanation ? `<details><summary>詳解</summary><p class="meta">${escapeHtml(d.explanation)}</p></details>` : ''}
    </div>`;
}

async function importTextbook() {
  let path;
  try {
    path = await invoke('pick_pdf');
  } catch (e) {
    alert('開啟檔案選擇器失敗：' + e);
    return;
  }
  if (!path) return;

  // 選科目（沒有就建立）
  if (!state.data.subjects.length) {
    const name = prompt('還沒有科目。請輸入一個科目名稱（例：數學）：');
    if (!name) return;
    state.data = await invoke('add_subject', { name });
  }
  let subjectId;
  if (state.data.subjects.length === 1) {
    subjectId = state.data.subjects[0].id;
  } else {
    const names = state.data.subjects.map((s, i) => `${i + 1}. ${s.name}`).join('\n');
    const idx = prompt(`這是哪個科目的課本？\n${names}\n輸入編號：`);
    const i = parseInt(idx, 10) - 1;
    if (!(i >= 0 && i < state.data.subjects.length)) return;
    subjectId = state.data.subjects[i].id;
  }

  const defaultTitle = String(path).split('/').pop().replace(/\.pdf$/i, '');
  const title = prompt('課本名稱：', defaultTitle) || defaultTitle;

  const status = document.getElementById('analyze-status');
  if (status) status.textContent = '正在抽取 PDF 文字…';
  try {
    state.data = await invoke('import_textbook', { path, subjectId, title });
    renderTextbook();
    const tb = state.data.textbooks[state.data.textbooks.length - 1];
    const chars = (tb?.pages || []).reduce((n, p) => n + (p.text || '').length, 0);
    alert(chars < 50
      ? `匯入完成（${tb.page_count} 頁）。\n這份 PDF 沒有文字層，分析時會用「頁面影像」把頁面直接給模型看。`
      : `匯入完成（${tb.page_count} 頁，文字層約 ${chars} 字）。`);
  } catch (e) {
    alert('匯入失敗：' + e);
  }
}

async function analyzeWeakness() {
  const textbookId = document.getElementById('analysis-textbook').value;
  const from = parseInt(document.getElementById('analysis-from').value, 10) || 1;
  const to = parseInt(document.getElementById('analysis-to').value, 10) || from;
  const mode = document.getElementById('analysis-mode')?.value || 'pages';
  const status = document.getElementById('analyze-status');
  if (!textbookId) return;
  status.textContent = mode === 'pdf'
    ? '正在把整本 PDF 送給 AI…（大檔需要一點時間，請不要關閉視窗）'
    : mode === 'pages'
      ? '正在把頁面轉成圖片並送給 AI…（頁數多時需要幾分鐘，請不要關閉視窗）'
      : 'AI 分析中…（可能需要幾分鐘，請不要關閉視窗）';
  try {
    state.data = await invoke('analyze_weakness', {
      settings: state.aiSettings,
      subjectId: state.data.textbooks.find(t => t.id === textbookId)?.subject_id,
      textbookId,
      pageFrom: from,
      pageTo: to,
      mode,
    });
    renderTextbook();
    alert('弱點分析完成');
  } catch (e) {
    status.textContent = '';
    alert('分析失敗：' + e);
  }
}

async function generateDrills(reportId) {
  const countStr = prompt('要出幾題？（1～20，預設 5）', '5');
  if (countStr === null) return;
  const count = parseInt(countStr, 10) || 5;
  try {
    state.data = await invoke('generate_drills', {
      settings: state.aiSettings,
      weaknessReportId: reportId,
      count,
    });
    renderTextbook();
    alert('出題完成');
  } catch (e) {
    alert('出題失敗：' + e);
  }
}

async function submitDrill(drillId) {
  const d = state.data.drills.find(x => x.id === drillId);
  if (!d) return;
  const resultEl = document.querySelector(`[data-drill-result="${drillId}"]`);

  let mine = '';
  if (d.qtype?.type === 'choice') {
    const checked = document.querySelector(`input[name="drill-${drillId}"]:checked`);
    if (!checked) { alert('請先選一個答案'); return; }
    mine = d.qtype.options[parseInt(checked.value, 10)];
  } else {
    mine = document.querySelector(`[data-drill-input="${drillId}"]`).value.trim();
    if (!mine) { alert('請輸入答案'); return; }
  }

  resultEl.className = 'answer-result pending';
  resultEl.textContent = '判定中…';

  let correct = false;
  let reason = '';
  try {
    const res = await invoke('grade_answer', {
      settings: state.aiSettings,
      question: d.prompt,
      correct: d.correct_answer,
      mine,
    });
    if (res.json && typeof res.json.correct === 'boolean') {
      correct = res.json.correct;
      reason = res.json.reason || '';
    } else {
      correct = /true/i.test(res.text) && !/false/i.test(res.text);
    }
  } catch (e) {
    const norm = t => String(t).replace(/\s+/g, '').toLowerCase();
    correct = norm(mine) === norm(d.correct_answer);
    reason = '（AI 未設定或呼叫失敗，使用簡單文字比對）';
  }

  d.wrong_count += correct ? 0 : 1;
  d.correct_streak = correct ? d.correct_streak + 1 : 0;
  try {
    state.data = await invoke('update_drill', { d });
  } catch (e) { /* 忽略 */ }

  resultEl.className = 'answer-result ' + (correct ? 'correct' : 'wrong');
  resultEl.innerHTML = `
    <div class="verdict">${correct ? '✅ 答對了！' : '❌ 答錯了'}</div>
    ${reason ? `<p>${escapeHtml(reason)}</p>` : ''}
    <p class="meta">正確答案：${escapeHtml(d.correct_answer)}</p>`;
}

// ============================================================
// 小習：歡迎流程 / 問候 / 個人資料
// ============================================================

async function saveSilently() {
  try {
    await invoke('save_data', { data: state.data });
  } catch (e) {
    console.warn('儲存失敗:', e);
  }
}

const overlayCloseTimers = new WeakMap();

/// 顯示 modal／引導／看圖：清掉上一次的關閉計時
function showOverlay(el) {
  if (!el) return;
  const timer = overlayCloseTimers.get(el);
  if (timer) {
    clearTimeout(timer);
    overlayCloseTimers.delete(el);
  }
  el.classList.remove('closing');
  el.hidden = false;
}

/// 關閉時先播退場，再 hidden（減少動態時直接關）
function hideOverlay(el, after) {
  if (!el) { after?.(); return; }
  if (el.hidden) { after?.(); return; }
  if (prefersReducedMotion()) {
    el.hidden = true;
    el.classList.remove('closing');
    after?.();
    return;
  }
  const prev = overlayCloseTimers.get(el);
  if (prev) clearTimeout(prev);
  el.classList.add('closing');
  const timer = setTimeout(() => {
    el.hidden = true;
    el.classList.remove('closing');
    overlayCloseTimers.delete(el);
    after?.();
  }, 180);
  overlayCloseTimers.set(el, timer);
}

let toastTimer = null;
function showToast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  showOverlay(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => hideOverlay(el), 4000);
}

/// 依學年度自動升年級；第一次沒有記錄時只記錄，不跳級。
async function autoAdvanceGrade() {
  const p = state.data?.profile;
  if (!p || !p.grade) return;
  const currentSY = schoolYearStart();
  const storedSY = p.grade_school_year || 0;
  if (!storedSY) {
    p.grade_school_year = currentSY;
    await saveSilently();
    return;
  }
  if (currentSY <= storedSY) return;

  const result = advanceGrade(p.grade, storedSY, currentSY);
  const oldGrade = p.grade;
  p.grade = result.grade;
  p.grade_school_year = currentSY;
  if (result.kindChanged) {
    // 國中↔高中：原本自訂的會考／學測日期已不適用，改用新的預設
    p.big_exam_name = '';
    p.big_exam_dates = [];
  }
  await saveSilently();
  if (p.grade !== oldGrade) {
    showToast(`新學年開始，已自動升為${p.grade}`);
  }
}

function maybeShowStartupOverlays() {
  if (!state.data) return;
  const p = state.data.profile || {};
  if (!p.onboarding_completed) {
    openOnboarding();
    return;
  }
  maybeShowExamCongrats();
}

function examCongratsKey(p) {
  const dates = (p?.next_exam_dates || []).filter(Boolean).sort();
  return dates.join(',');
}

function maybeShowExamCongrats() {
  const p = state.data?.profile;
  if (!p || !p.onboarding_completed) return false;
  const dates = (p.next_exam_dates || []).filter(Boolean).sort();
  if (!dates.length) return false;

  const today = localDateStr(new Date());
  const last = dates[dates.length - 1];
  if (today <= last) return false; // 還沒考完

  const diff = Math.round(
    (new Date(today + 'T00:00:00') - new Date(last + 'T00:00:00')) / 86400000
  );
  if (diff > 30) return false; // 考完超過 30 天就不再跳祝賀

  const key = examCongratsKey(p);
  if (!key || p.exam_congrats_shown_for === key) return false;
  showExamCongrats(p, key);
  return true;
}

function showExamCongrats(p, key) {
  const overlay = document.getElementById('exam-congrats');
  const mascot = document.getElementById('congrats-mascot');
  if (!overlay || !mascot) return;

  mascot.innerHTML = mascotSvg('congrats');
  const name = p.next_exam_name || '這次段考';
  const dates = formatDateRange((p.next_exam_dates || []).filter(Boolean).sort());
  const text = document.getElementById('congrats-text');
  text.innerHTML = `辛苦了！<b>${escapeHtml(name)}</b>${dates ? `（${escapeHtml(dates)}）` : ''}結束了。<br>先好好休息，再來安排下一次段考吧。`;

  const markShown = async () => {
    p.exam_congrats_shown_for = key;
    await saveSilently();
  };

  document.getElementById('congrats-next').onclick = async () => {
    await markShown();
    hideOverlay(overlay, () => openNextExamModal());
  };
  document.getElementById('congrats-later').onclick = async () => {
    await markShown();
    hideOverlay(overlay);
    renderDiary();
  };
  document.getElementById('congrats-close').onclick = async () => {
    await markShown();
    hideOverlay(overlay);
    renderDiary();
  };

  showOverlay(overlay);
}

function renderNextExamDates() {
  const box = document.getElementById('next-exam-dates');
  if (!box) return;
  box.innerHTML = examDateRowsHtml(nextExamDraft.dates, 'next-exam-date');
  bindDateRows('next-exam-dates', 'next-exam-date', nextExamDraft.dates, renderNextExamDates);
}

function openNextExamModal() {
  nextExamDraft.dates = [''];
  const name = document.getElementById('next-exam-name');
  if (name) name.value = '';
  const modal = document.getElementById('next-exam-modal');
  if (!modal) return;
  showOverlay(modal);
  renderNextExamDates();
}

async function saveNextExam() {
  readDateRows('next-exam-date', nextExamDraft.dates);
  const name = document.getElementById('next-exam-name').value.trim();
  const dates = nextExamDraft.dates.map(d => d.trim()).filter(Boolean);
  if (!dates.length) {
    alert('請至少填一個日期');
    return;
  }
  const today = localDateStr(new Date());
  if (!dates.some(d => d >= today)) {
    if (!confirm('這些日期都已過去，仍要儲存嗎？')) return;
  }
  const p = state.data.profile;
  const oldKey = examCongratsKey(p);
  p.next_exam_name = name;
  p.next_exam_dates = dates.sort();
  if (oldKey && !p.exam_congrats_shown_for) {
    p.exam_congrats_shown_for = oldKey;
  }
  try {
    await invoke('save_data', { data: state.data });
    hideOverlay(document.getElementById('next-exam-modal'));
    renderDiary();
    showToast('已設定下一次段考');
  } catch (e) {
    alert('儲存失敗：' + e);
  }
}

function openOnboarding() {
  const p = state.data?.profile || {};
  onboarding.step = 0;
  onboarding.grade = p.grade || null;
  onboarding.examName = p.next_exam_name || '';
  onboarding.dates = (p.next_exam_dates && p.next_exam_dates.length)
    ? [...p.next_exam_dates]
    : [''];
  onboarding.bigExamName = p.big_exam_name || '';
  onboarding.bigDates = (p.big_exam_dates && p.big_exam_dates.length)
    ? [...p.big_exam_dates]
    : [''];
  const overlay = document.getElementById('onboarding');
  showOverlay(overlay);
  renderOnboarding();
}

function renderOnboarding() {
  const mascot = document.getElementById('onboarding-mascot');
  const steps = document.getElementById('onboarding-steps');
  const content = document.getElementById('onboarding-content');
  if (!mascot || !steps || !content) return;

  const card = document.querySelector('.onboarding-card');
  if (card) card.classList.toggle('compact', onboarding.step === 2);

  mascot.innerHTML = mascotSvg('onboard');
  steps.innerHTML = [0, 1, 2]
    .map(i => `<span class="onboarding-dot ${i === onboarding.step ? 'active' : ''}"></span>`)
    .join('');

  if (onboarding.step === 0) {
    content.innerHTML = `
      <h2 class="onboarding-title">嗨！我是 <span class="accent">小習</span></h2>
      <p class="onboarding-text">
        我是你的 AI 學習助理。<br>
        我可以幫你整理錯題、用 AI 對答案、分析課本弱點，<br>
        還會陪你安排複習、記錄每天讀了什麼。
      </p>
      <div class="onboarding-actions">
        <button class="btn primary" id="ob-next">下一步</button>
      </div>`;
    document.getElementById('ob-next').onclick = () => {
      onboarding.step = 1;
      renderOnboarding();
    };
    return;
  }

  if (onboarding.step === 1) {
    content.innerHTML = `
      <h2 class="onboarding-title">你現在幾年級？</h2>
      <p class="onboarding-text">這個資訊可以幫我之後調整內容難度。不選也可以。</p>
      <div class="grade-grid">
        ${GRADE_OPTIONS.map(g => `
          <button class="grade-btn ${onboarding.grade === g ? 'selected' : ''}" data-grade="${g}">${g}</button>`).join('')}
      </div>
      <div class="onboarding-actions">
        <button class="btn primary" id="ob-next">下一步</button>
        <button class="link-btn" id="ob-skip">跳過</button>
      </div>`;
    content.querySelectorAll('[data-grade]').forEach(btn => {
      btn.onclick = () => {
        onboarding.grade = btn.dataset.grade;
        renderOnboarding();
      };
    });
    document.getElementById('ob-next').onclick = () => {
      onboarding.step = 2;
      renderOnboarding();
    };
    document.getElementById('ob-skip').onclick = () => {
      onboarding.grade = null;
      onboarding.step = 2;
      renderOnboarding();
    };
    return;
  }

  // step 2：段考與大型考試（都可多天）
  const autoBig = defaultBigExam(onboarding.grade);
  content.innerHTML = `
    <h2 class="onboarding-title">下一次段考與大型考試</h2>
    <p class="onboarding-text">段考與會考／學測都可以設定多天，也可以全部跳過。</p>

    <div class="form-group" style="text-align:left">
      <label>段考名稱（可留空）</label>
      <input type="text" id="ob-exam-name" value="${escapeHtml(onboarding.examName)}" placeholder="例：八上第三次段考">
    </div>
    <div class="form-group" style="text-align:left">
      <label>段考日期</label>
      <div id="ob-dates">${examDateRowsHtml(onboarding.dates, 'ob-date')}</div>
      <button class="btn small" id="ob-add-date">＋ 新增一天</button>
    </div>

    <div class="form-group" style="text-align:left">
      <label>大型考試名稱（會考／學測，可留空）</label>
      <input type="text" id="ob-big-exam-name" value="${escapeHtml(onboarding.bigExamName)}" placeholder="${autoBig ? `留空使用預設：${autoBig.name}` : '例：會考、學測'}">
    </div>
    <div class="form-group" style="text-align:left">
      <label>大型考試日期</label>
      <div id="ob-big-dates">${examDateRowsHtml(onboarding.bigDates, 'ob-big-date')}</div>
      <button class="btn small" id="ob-add-big-date">＋ 新增一天</button>
    </div>

    <p class="hint" style="text-align:left">
      ${autoBig
        ? `依你的年級，預設為 ${autoBig.name}（${formatDateRange(autoBig.dates)}）。留空則使用此預設；實際日期以官方公告為準。`
        : '選年級後會自動帶入會考／學測預設日期。'}
    </p>

    <div class="onboarding-actions">
      <button class="btn primary" id="ob-finish">完成</button>
      <button class="link-btn" id="ob-skip">跳過</button>
    </div>`;

  document.getElementById('ob-exam-name').oninput = (e) => {
    onboarding.examName = e.target.value;
  };
  document.getElementById('ob-big-exam-name').oninput = (e) => {
    onboarding.bigExamName = e.target.value;
  };
  bindDateRows('ob-dates', 'ob-date', onboarding.dates, () => renderOnboarding());
  bindDateRows('ob-big-dates', 'ob-big-date', onboarding.bigDates, () => renderOnboarding());
  document.getElementById('ob-add-date').onclick = () => {
    readDateRows('ob-date', onboarding.dates);
    onboarding.dates.push('');
    renderOnboarding();
  };
  document.getElementById('ob-add-big-date').onclick = () => {
    readDateRows('ob-big-date', onboarding.bigDates);
    onboarding.bigDates.push('');
    renderOnboarding();
  };
  document.getElementById('ob-finish').onclick = () => {
    readDateRows('ob-date', onboarding.dates);
    readDateRows('ob-big-date', onboarding.bigDates);
    finishOnboarding({
      grade: onboarding.grade,
      next_exam_name: onboarding.examName.trim(),
      next_exam_dates: onboarding.dates.map(d => d.trim()).filter(Boolean),
      big_exam_name: onboarding.bigExamName.trim(),
      big_exam_dates: onboarding.bigDates.map(d => d.trim()).filter(Boolean),
    });
  };
  document.getElementById('ob-skip').onclick = () => {
    finishOnboarding({
      grade: onboarding.grade,
      next_exam_name: '',
      next_exam_dates: [],
      big_exam_name: '',
      big_exam_dates: [],
    });
  };
}

function examDateRowsHtml(dates, cls) {
  const list = (dates && dates.length) ? dates : [''];
  return list.map((d, i) => `
    <div class="date-row">
      <input type="date" class="${cls}" value="${escapeHtml(d || '')}">
      ${list.length > 1 ? `<button class="btn danger" data-remove-date="${i}">刪除</button>` : ''}
    </div>`).join('');
}

function readDateRows(cls, target) {
  const inputs = [...document.querySelectorAll(`.${cls}`)];
  target.length = 0;
  inputs.forEach(i => target.push(i.value));
}

function bindDateRows(containerId, cls, dates, rerender) {
  const box = document.getElementById(containerId);
  if (!box) return;
  box.querySelectorAll('[data-remove-date]').forEach(btn => {
    btn.onclick = () => {
      readDateRows(cls, dates);
      const i = parseInt(btn.dataset.removeDate, 10);
      dates.splice(i, 1);
      if (!dates.length) dates.push('');
      rerender();
    };
  });
}

async function finishOnboarding(profile) {
  const prev = state.data.profile || {};
  state.data.profile = {
    ...prev,
    grade: profile.grade || null,
    grade_school_year: profile.grade ? schoolYearStart() : 0,
    next_exam_name: profile.next_exam_name || '',
    next_exam_dates: profile.next_exam_dates || [],
    big_exam_name: profile.big_exam_name || '',
    big_exam_dates: profile.big_exam_dates || [],
    exam_congrats_shown_for: prev.exam_congrats_shown_for || '',
    onboarding_completed: true,
  };
  try {
    // save_data 成功時回傳 null，不可覆蓋 state.data
    await invoke('save_data', { data: state.data });
  } catch (e) {
    alert('儲存個人資料失敗：' + e);
  }
  hideOverlay(document.getElementById('onboarding'));
  renderCurrentView();
}

function resolveBigExam(profile) {
  const auto = defaultBigExam(profile.grade);
  const name = (profile.big_exam_name || '').trim();
  const dates = (profile.big_exam_dates || []).filter(Boolean);
  if (!name && !dates.length) return auto;
  return {
    kind: auto?.kind || 'big',
    label: auto?.label || '會考／學測',
    name: name || auto?.name || '會考／學測',
    dates: dates.length ? dates : (auto?.dates || []),
    custom: true,
  };
}

function examInfo(name, dates) {
  const today = localDateStr(new Date());
  const list = (dates || []).filter(Boolean).sort();
  const info = {
    name: name || '',
    dates: list,
    status: 'unset',
    days: null,
    dayNo: 0,
    total: list.length,
  };
  if (!list.length) return info;

  const first = list[0];
  const last = list[list.length - 1];
  if (today > last) {
    info.status = 'past';
    return info;
  }
  if (today >= first && today <= last) {
    info.status = 'ongoing';
    info.dayNo = list.filter(d => d <= today).length;
    return info;
  }
  const target = list.find(d => d > today) || first;
  info.status = 'upcoming';
  info.target = target;
  info.days = Math.round(
    (new Date(target + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000
  );
  return info;
}

function formatDateRange(dates) {
  if (!dates || !dates.length) return '';
  const nowY = new Date().getFullYear();
  const fmt = (d) => {
    const [y, m, day] = d.split('-');
    return Number(y) === nowY
      ? `${Number(m)}/${Number(day)}`
      : `${y}/${Number(m)}/${Number(day)}`;
  };
  if (dates.length === 1) return fmt(dates[0]);
  return `${fmt(dates[0])} – ${fmt(dates[dates.length - 1])}`;
}

function countdownText(info) {
  if (info.status === 'unset') return '尚未設定日期。';
  if (info.status === 'no-grade') return '選年級後自動顯示會考／學測。';
  if (info.status === 'past') return '日期已過，記得到設定更新。';
  if (info.status === 'ongoing') {
    return `考試中：第 ${info.dayNo} 天 / 共 ${info.total} 天。`;
  }
  return `還有 ${info.days} 天。`;
}

function profileCountdownText() {
  const p = state.data?.profile || {};
  return countdownText(examInfo(p.next_exam_name || '下一次段考', p.next_exam_dates || []));
}

function profileBigCountdownText() {
  const p = state.data?.profile || {};
  const resolved = resolveBigExam(p);
  if (!resolved) return '選年級後自動顯示會考／學測。';
  const suffix = resolved.custom ? '' : '（依年級預估，實際以官方公告為準）';
  return countdownText(examInfo(resolved.name, resolved.dates)) + suffix;
}

function renderCountdownBanner() {
  const el = document.getElementById('countdown-banner');
  if (!el || !state.data) return;
  const p = state.data.profile || {};
  const exam = examInfo(p.next_exam_name || '下一次段考', p.next_exam_dates || []);
  const bigResolved = resolveBigExam(p);
  const big = bigResolved
    ? examInfo(bigResolved.name, bigResolved.dates)
    : { name: '', dates: [], status: 'no-grade', days: null, total: 0 };
  const bigLabel = bigResolved?.label || '會考／學測';
  const bigEstimated = !!bigResolved && !bigResolved.custom;
  el.innerHTML = `
    <div class="countdown-banner">
      ${countdownCardHtml('下一次段考', exam, 'exam', false, 'next-exam')}
      ${countdownCardHtml(bigLabel, big, 'big', bigEstimated, 'settings')}
    </div>`;
  el.querySelectorAll('[data-goto-settings]').forEach(btn => {
    btn.onclick = () => switchView('settings');
  });
  el.querySelectorAll('[data-next-exam]').forEach(btn => {
    btn.onclick = () => openNextExamModal();
  });
  animateNumbers(el);
}

function countdownCardHtml(label, info, kind, estimated = false, action = 'settings') {
  const name = escapeHtml(info.name || '');
  const dates = formatDateRange(info.dates) + (estimated && info.dates.length ? ' · 預估' : '');
  let main = '';
  if (info.status === 'unset') {
    main = '<div class="countdown-unset">尚未設定</div>';
  } else if (info.status === 'no-grade') {
    main = '<div class="countdown-unset">選年級後顯示</div>';
  } else if (info.status === 'past') {
    main = '<div class="countdown-past">已結束</div>';
  } else if (info.status === 'ongoing') {
    main = `<div class="countdown-ongoing">考試中<span>第 ${info.dayNo} / ${info.total} 天</span></div>`;
  } else {
    main = `<div class="countdown-number">${info.days}<span>天</span></div>`;
  }
  const needSetup = info.status === 'unset' || info.status === 'past' || info.status === 'no-grade';
  const isNextExam = action === 'next-exam';
  const setupLabel = info.status === 'no-grade'
    ? '設定年級'
    : (isNextExam ? '設定下一次段考' : '設定日期');
  const actionAttr = isNextExam ? 'data-next-exam="1"' : 'data-goto-settings="1"';
  return `
    <div class="countdown-card ${kind}">
      <div class="countdown-label">${label}</div>
      <div class="countdown-name">${name || '（未命名）'}</div>
      ${main}
      <div class="countdown-dates">${dates || ' '}</div>
      ${needSetup ? `<button class="btn small" ${actionAttr}>${setupLabel}</button>` : ''}
    </div>`;
}

// ============================================================
// AI 設定
// ============================================================

const AI_TASKS = [
  { label: '圖片 OCR', pid: 'ocr_provider_id', model: 'ocr_model' },
  { label: '答案比對', pid: 'grade_provider_id', model: 'grade_model' },
  // 課本弱點暫時隱藏：設定與資料都保留，只是不在介面顯示（恢復時把 hidden 拿掉）
  { label: '弱點分析', pid: 'weakness_provider_id', model: 'weakness_model', hidden: true },
  { label: '出題', pid: 'generate_provider_id', model: 'generate_model', hidden: true },
];

// 常見五科：一鍵補齊用（不寫死資料，只是方便按鈕）
const COMMON_SUBJECTS = ['國文', '英文', '數學', '自然', '社會'];

async function submitNewSubject() {
  const input = document.getElementById('new-subject-name');
  const name = input?.value.trim();
  if (!name) {
    input?.focus();
    return;
  }
  try {
    state.data = await invoke('add_subject', { name });
    renderSettings();
  } catch (e) {
    alert('新增失敗：' + e);
  }
}

/// 把還沒有的常用科目補上；onDone 可指定重繪哪一頁
async function addCommonSubjects(onDone) {
  const have = new Set((state.data.subjects || []).map(s => s.name));
  const missing = COMMON_SUBJECTS.filter(n => !have.has(n));
  if (!missing.length) {
    alert('國英數自社都已經有了。');
    return;
  }
  try {
    for (const name of missing) {
      state.data = await invoke('add_subject', { name });
    }
    if (typeof onDone === 'function') onDone();
    else renderSettings();
    alert('已加入：' + missing.join('、'));
  } catch (e) {
    alert('加入失敗：' + e);
  }
}

async function renameSubject(id) {
  const sub = (state.data.subjects || []).find(s => s.id === id);
  if (!sub) return;
  const name = prompt('新的科目名稱：', sub.name);
  if (name === null) return;
  try {
    state.data = await invoke('update_subject', { id, name: name.trim() });
    renderSettings();
  } catch (e) {
    alert('改名失敗：' + e);
  }
}

async function deleteSubject(id) {
  const sub = (state.data.subjects || []).find(s => s.id === id);
  if (!sub) return;
  if (!confirm(`刪除科目「${sub.name}」？`)) return;
  try {
    state.data = await invoke('delete_subject', { id });
    renderSettings();
  } catch (e) {
    alert('無法刪除：' + e);
  }
}

function renderSettings() {
  const area = document.getElementById('settings-area');
  const s = state.aiSettings || { providers: [], task_config: {} };
  const providers = s.providers || [];
  const profile = state.data?.profile || {};
  const subjects = state.data?.subjects || [];
  const questionCount = {};
  (state.data?.questions || []).forEach(q => {
    questionCount[q.subject_id] = (questionCount[q.subject_id] || 0) + 1;
  });
  const logCount = {};
  (state.data?.class_logs || []).forEach(l => {
    logCount[l.subject_id] = (logCount[l.subject_id] || 0) + 1;
  });
  const autoBig = defaultBigExam(profile.grade);
  let profileDates = (profile.next_exam_dates && profile.next_exam_dates.length)
    ? [...profile.next_exam_dates]
    : [''];
  let profileBigDates = (profile.big_exam_dates && profile.big_exam_dates.length)
    ? [...profile.big_exam_dates]
    : [''];

  area.innerHTML = `
    <div class="settings-grid">
    <div class="card">
      <div class="card-top"><h3>個人資料</h3></div>
      <div class="card-body">
        <div class="form-row">
          <label>年級</label>
          <select id="profile-grade">
            <option value="">（未設定）</option>
            ${GRADE_OPTIONS.map(g => `<option value="${g}" ${profile.grade === g ? 'selected' : ''}>${g}</option>`).join('')}
          </select>
        </div>
        <div class="form-row">
          <label>下一次段考名稱</label>
          <input type="text" id="profile-exam-name" value="${escapeHtml(profile.next_exam_name || '')}" placeholder="例：八上第三次段考">
        </div>
        <div class="form-group">
          <label>段考日期（可多天）</label>
          <div id="profile-exam-dates">${examDateRowsHtml(profileDates, 'profile-date')}</div>
          <button class="btn small" id="btn-add-profile-date">＋ 新增一天</button>
          <p class="hint" id="profile-exam-countdown">${escapeHtml(profileCountdownText())}</p>
        </div>

        <div class="form-row">
          <label>大型考試名稱（會考／學測）</label>
          <input type="text" id="profile-big-exam-name" value="${escapeHtml(profile.big_exam_name || '')}" placeholder="${autoBig ? `留空使用預設：${autoBig.name}` : '例：會考、學測'}">
        </div>
        <div class="form-group">
          <label>大型考試日期（可多天）</label>
          <div id="profile-big-dates">${examDateRowsHtml(profileBigDates, 'profile-big-date')}</div>
          <button class="btn small" id="btn-add-profile-big-date">＋ 新增一天</button>
          <p class="hint" id="profile-big-countdown">${escapeHtml(profileBigCountdownText())}</p>
          <p class="hint">
            ${autoBig
              ? `留空則依年級使用預設：${autoBig.name}（${formatDateRange(autoBig.dates)}）。實際日期以官方公告為準。`
              : '選年級後會自動帶入會考／學測預設日期。'}
          </p>
          <button class="btn small" id="btn-fill-big-default">帶入預設日期</button>
        </div>
        <div class="row-actions">
          <button class="btn primary" id="btn-save-profile">儲存個人資料</button>
          <button class="btn" id="btn-reonboard">重新顯示歡迎流程</button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-top"><h3>科目</h3></div>
      <div class="card-body">
        ${subjects.length ? subjects.map(sub => {
          const color = subjectColor(sub.id);
          const qn = questionCount[sub.id] || 0;
          const ln = logCount[sub.id] || 0;
          return `
          <div class="subject-row" style="--card-accent:${color}">
            <span class="badge subject" style="background:${color}1f;color:${color}">${escapeHtml(sub.name)}</span>
            <span class="meta">記事 ${qn} · 上課 ${ln}</span>
            <span class="row-actions">
              <button class="btn small" data-rename-subject="${sub.id}">改名</button>
              <button class="btn small danger" data-del-subject="${sub.id}">刪除</button>
            </span>
          </div>`;
        }).join('') : '<p class="hint">還沒有科目。用下面新增，或按「一鍵加入國英數自社」。</p>'}
        <div class="row-actions">
          <input type="text" id="new-subject-name" placeholder="新科目名稱（例：英文）">
          <button class="btn primary" id="btn-add-subject">新增科目</button>
          <button class="btn small" id="btn-add-common-subjects">一鍵加入國英數自社</button>
        </div>
        <p class="hint">科目是錯題、上課紀錄、課本共用的分類；還有資料的科目不能刪除。</p>
      </div>
    </div>

    <div class="card">
      <div class="card-top">
        <h3>供應商</h3>
        <span class="card-actions">
          <button class="btn small" id="btn-quick-ollama">一鍵設定本地 Ollama</button>
          <button class="btn small" id="btn-gemini-preset">Gemini 免費預設</button>
          <button class="btn small" id="btn-nvidia-preset">NVIDIA NIM 預設</button>
          <button class="btn small" id="btn-add-provider">＋ 新增供應商</button>
        </span>
      </div>
      <div class="card-body">
        ${providers.map((p, i) => {
          const keyCount = (p.api_keys || []).filter(k => k && k.trim()).length || (p.api_key ? 1 : 0);
          const isOllama = /11434|ollama/i.test(p.base_url + ' ' + p.name);
          return `
          <div class="provider-row">
            <div>
              <b>${escapeHtml(p.name)}</b>
              ${keyCount ? `<span class="chip key">${keyCount} 把 Key</span>` : ''}
              <div class="meta">${escapeHtml(p.base_url)}</div>
              <div class="meta">模型：${escapeHtml((p.models || []).join(', ') || '(未設定)')}</div>
            </div>
            <div class="row-actions">
              ${isOllama ? `<button class="btn small" data-detect-models="${i}">偵測模型</button>` : ''}
              <button class="btn small danger" data-remove-provider="${i}">刪除</button>
            </div>
          </div>`;
        }).join('') || '<p class="hint">還沒有設定任何供應商。可點「一鍵設定本地 Ollama」。</p>'}
      </div>
    </div>

    <div class="card">
      <div class="card-top"><h3>任務指派</h3></div>
      <div class="card-body">
        <p class="hint">每個 AI 任務可以指定不同的供應商與模型。</p>
        ${AI_TASKS.map((t, i) => {
          if (t.hidden) return '';
          const pid = s.task_config?.[t.pid] || '';
          const model = s.task_config?.[t.model] || '';
          const prov = providers.find(p => p.id === pid);
          return `
            <div class="task-assign">
              <label>${t.label}</label>
              <select data-task-provider="${i}">
                <option value="">（未設定）</option>
                ${providers.map(p => `<option value="${p.id}" ${p.id === pid ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
              </select>
              <select data-task-model="${i}">
                <option value="">（選擇模型）</option>
                ${(prov?.models || []).map(m => `<option value="${escapeHtml(m)}" ${m === model ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('')}
              </select>
            </div>`;
        }).join('')}
        <div class="row-actions">
          <button class="btn primary" id="btn-save-ai">儲存 AI 設定</button>
          <span id="ai-save-status" class="hint"></span>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-top">
        <h3>資料位置與搬遷</h3>
        <button class="btn small" id="btn-refresh-storage">重新整理</button>
      </div>
      <div class="card-body" id="storage-info">
        <p class="hint">載入中…</p>
      </div>
    </div>
    </div>`;

  renderStorageInfo();
  document.getElementById('btn-refresh-storage').onclick = () => renderStorageInfo();

  document.getElementById('btn-quick-ollama').onclick = () => quickSetupOllama();
  document.getElementById('btn-nvidia-preset').onclick = addNvidiaPreset;
  document.getElementById('btn-gemini-preset').onclick = addGeminiPreset;
  document.getElementById('btn-add-provider').onclick = addProviderDialog;

  // 科目管理
  document.getElementById('btn-add-subject').onclick = submitNewSubject;
  document.getElementById('btn-add-common-subjects').onclick = addCommonSubjects;
  document.getElementById('new-subject-name').onkeydown = (e) => {
    if (e.key === 'Enter') submitNewSubject();
  };
  area.querySelectorAll('[data-rename-subject]').forEach(btn => {
    btn.onclick = () => renameSubject(btn.dataset.renameSubject);
  });
  area.querySelectorAll('[data-del-subject]').forEach(btn => {
    btn.onclick = () => deleteSubject(btn.dataset.delSubject);
  });

  // 個人資料
  const rerenderProfileDates = () => {
    const box = document.getElementById('profile-exam-dates');
    if (!box) return;
    box.innerHTML = examDateRowsHtml(profileDates, 'profile-date');
    bindDateRows('profile-exam-dates', 'profile-date', profileDates, rerenderProfileDates);
  };
  const rerenderProfileBigDates = () => {
    const box = document.getElementById('profile-big-dates');
    if (!box) return;
    box.innerHTML = examDateRowsHtml(profileBigDates, 'profile-big-date');
    bindDateRows('profile-big-dates', 'profile-big-date', profileBigDates, rerenderProfileBigDates);
  };
  rerenderProfileDates();
  rerenderProfileBigDates();

  document.getElementById('btn-add-profile-date').onclick = () => {
    readDateRows('profile-date', profileDates);
    profileDates.push('');
    rerenderProfileDates();
  };

  document.getElementById('btn-add-profile-big-date').onclick = () => {
    readDateRows('profile-big-date', profileBigDates);
    profileBigDates.push('');
    rerenderProfileBigDates();
  };

  document.getElementById('btn-fill-big-default').onclick = () => {
    const auto = defaultBigExam(document.getElementById('profile-grade').value);
    if (!auto) {
      alert('請先選年級');
      return;
    }
    document.getElementById('profile-big-exam-name').value = auto.name;
    profileBigDates = [...auto.dates];
    rerenderProfileBigDates();
  };

  document.getElementById('btn-save-profile').onclick = async () => {
    readDateRows('profile-date', profileDates);
    readDateRows('profile-big-date', profileBigDates);
    const grade = document.getElementById('profile-grade').value || null;
    const name = document.getElementById('profile-exam-name').value.trim();
    const dates = profileDates.map(d => d.trim()).filter(Boolean);
    const bigName = document.getElementById('profile-big-exam-name').value.trim();
    const bigDates = profileBigDates.map(d => d.trim()).filter(Boolean);
    const prev = state.data.profile || {};
    const gradeChanged = grade !== (prev.grade || null);
    state.data.profile = {
      ...prev,
      grade,
      grade_school_year: grade
        ? (gradeChanged ? schoolYearStart() : (prev.grade_school_year || schoolYearStart()))
        : 0,
      next_exam_name: name,
      next_exam_dates: dates,
      big_exam_name: bigName,
      big_exam_dates: bigDates,
      onboarding_completed: true,
    };
    try {
      // save_data 成功時回傳 null，不可覆蓋 state.data
      await invoke('save_data', { data: state.data });
      alert('已儲存個人資料');
      renderSettings();
    } catch (e) {
      alert('儲存失敗：' + e);
    }
  };

  document.getElementById('btn-reonboard').onclick = async () => {
    state.data.profile = {
      ...(state.data.profile || {}),
      onboarding_completed: false,
    };
    try {
      await invoke('save_data', { data: state.data });
    } catch (e) { /* 忽略 */ }
    openOnboarding();
  };

  area.querySelectorAll('[data-detect-models]').forEach(btn => {
    btn.onclick = async () => {
      const i = parseInt(btn.dataset.detectModels, 10);
      const p = state.aiSettings.providers[i];
      const old = btn.textContent;
      btn.disabled = true;
      btn.textContent = '偵測中…';
      try {
        const models = await invoke('list_ollama_models', { baseUrl: p.base_url });
        p.models = models;
        await invoke('save_ai_settings', { settings: state.aiSettings });
        renderSettings();
      } catch (e) {
        alert('偵測失敗：' + e);
        btn.disabled = false;
        btn.textContent = old;
      }
    };
  });

  area.querySelectorAll('[data-remove-provider]').forEach(btn => {
    btn.onclick = () => removeProvider(parseInt(btn.dataset.removeProvider, 10));
  });

  area.querySelectorAll('[data-task-provider]').forEach(sel => {
    sel.onchange = () => {
      const i = parseInt(sel.dataset.taskProvider, 10);
      const t = AI_TASKS[i];
      const prov = providers.find(p => p.id === sel.value);
      s.task_config = s.task_config || {};
      s.task_config[t.pid] = sel.value || null;
      s.task_config[t.model] = prov?.models?.[0] || null;
      renderSettings();
    };
  });
  area.querySelectorAll('[data-task-model]').forEach(sel => {
    sel.onchange = () => {
      const i = parseInt(sel.dataset.taskModel, 10);
      const t = AI_TASKS[i];
      s.task_config = s.task_config || {};
      s.task_config[t.model] = sel.value || null;
    };
  });

  document.getElementById('btn-save-ai').onclick = async () => {
    const status = document.getElementById('ai-save-status');
    try {
      await invoke('save_ai_settings', { settings: state.aiSettings });
      status.textContent = '已儲存';
      setTimeout(() => { status.textContent = ''; }, 2000);
    } catch (e) {
      status.textContent = '儲存失敗：' + e;
    }
  };
}

async function quickSetupOllama() {
  if ((state.aiSettings.providers || []).length &&
      !confirm('這會覆蓋目前的供應商與任務指派設定，確定？')) return;

  // 自動偵測 Ollama 上實際安裝的模型；失敗才用預設清單
  let models = ['qwen3.5:0.8b', 'qwen3.5:2b', 'qwen3.5:4b', 'qwen3.5:9b'];
  try {
    models = await invoke('list_ollama_models', { baseUrl: 'http://localhost:11434/v1' });
  } catch (e) {
    console.warn('偵測 Ollama 模型失敗，使用預設清單:', e);
  }
  const id = uuid();
  const defaultModel = models.includes('qwen3.5:9b') ? 'qwen3.5:9b' : (models[0] || 'qwen3.5:9b');
  state.aiSettings.providers = [{
    id,
    name: '本地 Ollama',
    base_url: 'http://localhost:11434/v1',
    api_key: null,
    api_keys: [],
    models,
  }];
  state.aiSettings.task_config = {
    ocr_provider_id: id, ocr_model: defaultModel,
    grade_provider_id: id, grade_model: defaultModel,
    weakness_provider_id: id, weakness_model: defaultModel,
    generate_provider_id: id, generate_model: defaultModel,
  };
  try {
    await invoke('save_ai_settings', { settings: state.aiSettings });
    renderSettings();
  } catch (e) {
    alert('儲存失敗：' + e);
  }
}

function addProviderDialog() {
  const name = prompt('供應商名稱（例：OpenAI）：');
  if (!name) return;
  const baseUrl = prompt('Base URL（例：https://api.openai.com/v1）：');
  if (!baseUrl) return;
  const keysRaw = prompt('API keys（多把用逗號或換行分隔；本地可留空）：') || '';
  const apiKeys = keysRaw.split(/[,\n]/).map(s => s.trim()).filter(Boolean);
  const models = (prompt('模型清單，用「,」分隔（例：gpt-4o-mini）：') || '')
    .split(',').map(s => s.trim()).filter(Boolean);
  state.aiSettings.providers.push({
    id: uuid(), name, base_url: baseUrl.trim(), api_key: null, api_keys: apiKeys, models,
  });
  // 立即存檔，避免使用者沒按「儲存 AI 設定」就離開而遺失
  invoke('save_ai_settings', { settings: state.aiSettings })
    .then(renderSettings)
    .catch(e => alert('儲存失敗：' + e));
}

/// NVIDIA NIM 的 GLM 5.3 Flash 預設（OpenAI-compatible）。
// Gemini 的 OpenAI 相容端點（同一個 base_url 就能沿用現有的 chat/completions 呼叫）
const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
// 免費額度（Google AI Studio 顯示）：3.5-flash-lite 15 RPM／250K TPM／500 RPD，
// 3.8-flash 5 RPM／250K TPM／20 RPD，gemma-4 系列 30 RPM 但只有 16K TPM。
const GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.1-flash-lite',
  'gemma-4-31b-it',
];

async function addGeminiPreset() {
  const keysRaw = prompt(
    'Google Gemini API keys（多把用逗號分隔，可留空之後再補）：'
  );
  if (keysRaw === null) return;
  const keys = keysRaw.split(/[,\n]/).map(s => s.trim()).filter(Boolean);

  let p = state.aiSettings.providers.find(x =>
    /generativelanguage\.googleapis\.com/.test(x.base_url)
  );
  if (!p) {
    p = {
      id: uuid(),
      name: 'Google Gemini（免費額度）',
      base_url: GEMINI_BASE_URL,
      api_key: null,
      api_keys: [],
      models: [...GEMINI_MODELS],
    };
    state.aiSettings.providers.push(p);
  }
  if (keys.length) p.api_keys = keys;
  p.models = [...GEMINI_MODELS];

  // 依免費額度分配：量大的任務用 lite（500 次/天），弱點分析用較聰明的 3.8-flash（20 次/天）
  const tc = state.aiSettings.task_config || {};
  tc.ocr_provider_id = p.id; tc.ocr_model = 'gemini-3.5-flash-lite';
  tc.grade_provider_id = p.id; tc.grade_model = 'gemini-3.5-flash-lite';
  tc.weakness_provider_id = p.id; tc.weakness_model = 'gemini-3.8-flash';
  tc.generate_provider_id = p.id; tc.generate_model = 'gemini-3.5-flash-lite';
  state.aiSettings.task_config = tc;

  try {
    await invoke('save_ai_settings', { settings: state.aiSettings });
    renderSettings();
    alert(
      '已設定 Google Gemini\n\n' +
      'OCR／答案比對 → gemini-3.5-flash-lite（約 500 次/天）\n\n' +
      '（課本弱點目前暫時隱藏，相關設定已一併存好，恢復後會直接生效。）'
    );
  } catch (e) {
    alert('儲存失敗：' + e);
  }
}

async function addNvidiaPreset() {
  const keysRaw = prompt('NVIDIA NIM API keys（多把用逗號分隔）：');
  if (keysRaw === null) return;
  const keys = keysRaw.split(/[,\n]/).map(s => s.trim()).filter(Boolean);
  const MODEL = 'z-ai/glm-5.3-flash';
  let p = state.aiSettings.providers.find(x => /integrate\.api\.nvidia\.com/.test(x.base_url));
  if (!p) {
    p = {
      id: uuid(),
      name: 'NVIDIA NIM — GLM 5.3 Flash',
      base_url: 'https://integrate.api.nvidia.com/v1',
      api_key: null,
      api_keys: [],
      models: [MODEL],
    };
    state.aiSettings.providers.push(p);
  }
  if (keys.length) p.api_keys = keys;
  p.models = [MODEL];
  try {
    await invoke('save_ai_settings', { settings: state.aiSettings });
    renderSettings();
  } catch (e) {
    alert('儲存失敗：' + e);
  }
}

async function removeProvider(i) {
  if (!confirm('刪除此供應商？')) return;
  const removed = state.aiSettings.providers.splice(i, 1)[0];
  const tc = state.aiSettings.task_config || {};
  for (const t of AI_TASKS) {
    if (tc[t.pid] === removed.id) { tc[t.pid] = null; tc[t.model] = null; }
  }
  try {
    await invoke('save_ai_settings', { settings: state.aiSettings });
  } catch (e) { /* 忽略 */ }
  renderSettings();
}

// ============================================================
// 匯出／匯入
// ============================================================

function formatBytes(n) {
  if (!n) return '0 KB';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

async function renderStorageInfo() {
  const box = document.getElementById('storage-info');
  if (!box) return;
  let info;
  try {
    info = await invoke('storage_info');
  } catch (e) {
    box.innerHTML = `<p class="hint">讀取資料位置失敗：${escapeHtml(e)}</p>`;
    return;
  }
  box.innerHTML = `
    <p class="hint">資料檔：<code>${escapeHtml(info.data_path)}</code></p>
    <p class="hint">自動備份：<code>${escapeHtml(info.backups_dir)}</code>（目前 ${info.backup_count} 份，最多保留 10 份）</p>
    <p class="meta">
      錯題 ${info.questions} 題 · 弱點練習 ${info.drills} 題 · 日記 ${info.diary} 筆 ·
      課本 ${info.textbooks} 本 · 內嵌圖片 ${info.images_inline} 張 · 資料檔 ${formatBytes(info.data_bytes)}
    </p>
    ${info.portable ? '<p class="meta">📦 可攜模式：資料存在程式旁邊，整個資料夾複製到別的電腦就能帶走。</p>' : ''}
    ${info.env_override ? '<p class="meta">📦 資料位置由環境變數 <code>LEARNINGSYSTEM_HOME</code> 指定。</p>' : ''}
    <p class="hint">
      換電腦：左側「匯出備份」會產出一個 JSON（含錯題、日記、課本與 AI 供應商設定，但不含 API Key），
      到新電腦安裝後用「匯入還原」即可。想做可攜版，就在程式執行檔旁放一個 <code>portable.txt</code>，
      資料就會存在旁邊的 <code>data/</code>。
    </p>`;
}

document.getElementById('btn-export').onclick = async () => {
  let path;
  try {
    path = await invoke('pick_save_json');
  } catch (e) {
    alert('開啟儲存對話框失敗：' + e);
    return;
  }
  if (!path) return;
  try {
    await invoke('export_data', { path });
    alert(`已匯出到：${path}\n\n內容包含錯題、日記、課本與 AI 供應商設定（不含 API Key）。`);
  } catch (e) { alert('匯出失敗：' + e); }
};

document.getElementById('btn-import').onclick = async () => {
  let path;
  try {
    path = await invoke('pick_open_json');
  } catch (e) {
    alert('開啟檔案對話框失敗：' + e);
    return;
  }
  if (!path) return;

  // 先讀摘要，讓使用者看清楚要覆蓋什麼再決定
  let pv;
  try {
    pv = await invoke('preview_import', { path });
  } catch (e) {
    alert('這個檔案不能匯入：' + e);
    return;
  }

  const lines = [];
  lines.push(pv.kind === 'backup'
    ? `備份檔格式：v${pv.format}（程式 ${pv.app_version || '未知'}）`
    : '舊版備份檔（只有資料）');
  if (pv.exported_at) lines.push(`匯出時間：${pv.exported_at}`);
  if (pv.source_os) lines.push(`來源裝置：${pv.source_os}${pv.source_host ? ' · ' + pv.source_host : ''}`);
  lines.push('');
  lines.push(`錯題 ${pv.questions} 題 · 弱點練習 ${pv.drills} 題 · 日記 ${pv.diary} 筆 · 課本 ${pv.textbooks} 本`);
  lines.push(`科目 ${pv.subjects} 個 · 標籤 ${pv.tags} 個${pv.grade ? ' · 年級 ' + pv.grade : ''}`);
  lines.push(pv.has_ai_settings
    ? `AI 供應商 ${pv.ai_providers} 個（不含 API Key，匯入後請自行補上）`
    : '不含 AI 設定');
  if (pv.warnings.length) {
    lines.push('');
    pv.warnings.forEach(w => lines.push('⚠ ' + w));
  }
  lines.push('');
  lines.push('匯入會覆蓋目前的資料，覆蓋前會自動備份到 backups/。要繼續嗎？');

  if (!confirm(lines.join('\n'))) return;

  try {
    const sum = await invoke('import_data', { path });
    await loadAll();
    if (state.view === 'settings') renderSettings();
    alert(`匯入完成：錯題 ${sum.questions} 題、練習 ${sum.drills} 題、日記 ${sum.diary} 筆。\n舊資料備份在：${sum.backup_path}`);
  } catch (e) { alert('匯入失敗：' + e); }
};

// ============================================================
// 鍵盤快捷鍵
// ============================================================

// 重做測驗：1–4 選答案、Enter 送出／下一題、N 下一題
document.addEventListener('keydown', (e) => {
  if (state.view !== 'review' || !reviewSession) return;
  const t = e.target;
  const inField = !!(t && t.matches && t.matches('input:not(#answer-input), textarea, select'));
  if (inField) return;
  const s = reviewSession;
  const q = s.questions[s.index];
  if (!q) return;
  const answered = s.results.length > s.index;

  if (/^[1-4]$/.test(e.key)) {
    const radio = document.querySelector(`input[name="answer"][value="${parseInt(e.key, 10) - 1}"]`);
    if (radio) {
      radio.checked = true;
      e.preventDefault();
    }
    return;
  }
  if (e.key === 'Enter') {
    if (answered) {
      s.index++;
      renderReviewQuestion();
    } else if (!document.querySelector('#answer-result')?.textContent) {
      submitAnswer();
    }
    e.preventDefault();
    return;
  }
  if ((e.key === 'n' || e.key === 'N') && answered) {
    s.index++;
    renderReviewQuestion();
    e.preventDefault();
  }
});

// Ctrl+N：任何頁面都能新增記事
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || (e.key !== 'n' && e.key !== 'N')) return;
  const modal = document.getElementById('question-modal');
  if (!modal || !modal.hidden) return;
  e.preventDefault();
  openQuestionModal(null);
});

// ============================================================
// 工具
// ============================================================

function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function uuid() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

/// 從 AI 回傳的答案文字找出對應的選項 index。
/// 支援：「B」、「B. 選項文字」、完整選項文字、部分包含。
function findAnswerIndex(options, answer) {
  const a = String(answer || '').trim();
  if (!a) return 0;

  const exact = options.findIndex(o => String(o).trim() === a);
  if (exact >= 0) return exact;

  const letter = a.match(/^([A-Za-z])(?:[\.、,，:：)）]|\s|$)/);
  if (letter) {
    const idx = letter[1].toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) return idx;
  }

  const loose = options.findIndex(o => {
    const t = String(o).trim();
    return t && (a.includes(t) || t.includes(a));
  });
  return loose >= 0 ? loose : 0;
}

function localDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------- 啟動 ----------
window.addEventListener('DOMContentLoaded', () => {
  const later = document.getElementById('onboarding-later');
  if (later) {
    later.onclick = () => {
      hideOverlay(document.getElementById('onboarding'));
    };
  }

  const addNextDate = document.getElementById('next-exam-add-date');
  if (addNextDate) {
    addNextDate.onclick = () => {
      readDateRows('next-exam-date', nextExamDraft.dates);
      nextExamDraft.dates.push('');
      renderNextExamDates();
    };
  }
  const nextSave = document.getElementById('next-exam-save');
  if (nextSave) nextSave.onclick = saveNextExam;
  const nextLater = document.getElementById('next-exam-later');
  if (nextLater) {
    nextLater.onclick = async () => {
      const key = examCongratsKey(state.data?.profile);
      if (key) state.data.profile.exam_congrats_shown_for = key;
      await saveSilently();
      hideOverlay(document.getElementById('next-exam-modal'));
      renderDiary();
    };
  }
  const nextClose = document.getElementById('next-exam-close');
  if (nextClose) {
    nextClose.onclick = () => {
      hideOverlay(document.getElementById('next-exam-modal'));
    };
  }

  loadAll();
});