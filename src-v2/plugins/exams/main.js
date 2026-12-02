// 考試插件：頂部倒數細條、首次引導、段考祝賀、自動升年級、個人資料設定。

const GRADE_OPTIONS = ['國一', '國二', '國三', '高一', '高二', '高三'];

const TODAY_ICON = '<svg class="nav-icon" viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/></svg>';

export const manifest = {
  id: 'exams',
  label: '考試',
  kind: 'code',
  version: '0.1.0',
  builtin: true,
  permissions: ['data:write', 'ui'],
};

const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const localDateStr = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const daysBetween = (a, b) =>
  Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);

const profile = core => core.state.data?.profile || {};

// ---------- 小習 ----------

function mascotSvg(uid = 'm') {
  const body = `b-${uid}`, cap = `c-${uid}`, glow = `g-${uid}`;
  return `
<svg viewBox="0 0 220 220" class="mascot-svg" role="img" aria-label="小習">
  <defs>
    <linearGradient id="${body}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#818cf8"/><stop offset="0.55" stop-color="#a78bfa"/>
      <stop offset="1" stop-color="#f472b6"/>
    </linearGradient>
    <linearGradient id="${cap}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#312e81"/><stop offset="1" stop-color="#4c1d95"/>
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
    <rect x="150" y="40" width="26" height="18" rx="4" fill="#fef3c7" transform="rotate(12 163 49)"/>
    <rect x="147" y="44" width="6" height="30" rx="3" fill="#b45309" transform="rotate(12 150 59)"/>
    <circle cx="86" cy="118" r="9" fill="#ffffff"/>
    <circle cx="134" cy="118" r="9" fill="#ffffff"/>
    <circle cx="88" cy="120" r="4.5" fill="#312e81" class="mascot-eyes"/>
    <circle cx="136" cy="120" r="4.5" fill="#312e81" class="mascot-eyes"/>
    <path d="M96 146q14 10 28 0" stroke="#312e81" stroke-width="5" fill="none" stroke-linecap="round"/>
    <circle cx="70" cy="140" r="7" fill="#f9a8d4" opacity="0.7"/>
    <circle cx="150" cy="140" r="7" fill="#f9a8d4" opacity="0.7"/>
  </g>
  <g class="mascot-sparkle">
    <path d="M186 70l5 12 12 5-12 5-5 12-5-12-12-5 12-5z" fill="#fde68a"/>
    <path d="M34 84l4 9 9 4-9 4-4 9-4-9-9-4 9-4z" fill="#a5f3fc"/>
  </g>
</svg>`;
}

// ---------- 倒數計算 ----------

function examInfo(name, dates) {
  const list = (dates || []).filter(Boolean).sort();
  const today = localDateStr();
  const info = { name, dates: list, status: 'unset', days: null, total: list.length, dayNo: 0 };
  if (!list.length) return info;
  if (today < list[0]) { info.status = 'upcoming'; info.days = daysBetween(today, list[0]); }
  else if (today > list[list.length - 1]) { info.status = 'past'; }
  else { info.status = 'ongoing'; info.dayNo = list.indexOf(today) + 1; }
  return info;
}

function resolveBig(p) {
  const customName = (p.big_exam_name || '').trim();
  const customDates = (p.big_exam_dates || []).filter(Boolean);
  if (customName || customDates.length) {
    const name = customName || '大型考試';
    return { name, dates: customDates.sort(), estimated: false,
      kind: name.includes('學測') ? '學測' : '會考' };
  }
  const auto = window.ExamDates?.defaultBigExam?.(p.grade);
  if (!auto) return null;
  return { name: auto.name, dates: auto.dates, estimated: true,
    kind: auto.name.includes('學測') ? '學測' : '會考' };
}

function compactText(info) {
  if (info.status === 'unset') return null;
  if (info.status === 'ongoing') return `${info.name} 考試中`;
  if (info.status === 'past') return `${info.name} 已結束`;
  return `${info.name} ${info.days} 天`;
}

// ---------- 頂部細條（只顯示倒數，點一下回今天） ----------

function mountTopbar(el, core) {
  const render = () => {
    const p = profile(core);
    const exam = examInfo(p.next_exam_name || '下一次段考', p.next_exam_dates);
    const big = resolveBig(p);
    const bigInfo = big ? examInfo(big.name, big.dates) : null;
    const parts = [];
    const examText = compactText(exam);
    if (examText) parts.push(esc(examText));
    const bigText = bigInfo ? compactText(bigInfo) : null;
    if (bigText) parts.push(esc(bigText) + (big?.estimated ? '（預估）' : ''));
    if (!parts.length) parts.push('設定年級與段考日期後，這裡會顯示倒數');

    el.innerHTML = `
      <button class="topbar-bar" data-today-bar>
        <span class="topbar-parts">${parts.join('<span class="topbar-dot">·</span>')}</span>
        <span class="topbar-caret">今天 ›</span>
      </button>`;
    el.querySelector('[data-today-bar]').onclick = () => core.switchView('today');
  };
  render();
  core.hooks.on('data.changed', render);
  core.hooks.on('profile.changed', render);
  core.hooks.on('ai.changed', render);
}

// ---------- 今天（首頁） ----------

const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'];

function formatDateRange(dates) {
  const list = (dates || []).filter(Boolean).sort();
  if (!list.length) return '';
  if (list.length === 1) return list[0];
  return `${list[0]} – ${list[list.length - 1]}`;
}

function countdownCardHtml(label, info, kind, estimated, action) {
  const name = esc(info.name || '');
  const dates = formatDateRange(info.dates) + (estimated && info.dates.length ? ' · 預估' : '');
  let main = '';
  if (info.status === 'unset') main = '<div class="countdown-unset">尚未設定</div>';
  else if (info.status === 'no-grade') main = '<div class="countdown-unset">選年級後顯示</div>';
  else if (info.status === 'past') main = '<div class="countdown-past">已結束</div>';
  else if (info.status === 'ongoing') {
    main = `<div class="countdown-ongoing">考試中<span>第 ${info.dayNo} / ${info.total} 天</span></div>`;
  } else {
    main = `<div class="countdown-number">${info.days}<span>天</span></div>`;
  }
  const needSetup = info.status === 'unset' || info.status === 'past' || info.status === 'no-grade';
  const setupLabel = info.status === 'no-grade'
    ? '設定年級'
    : action === 'next-exam' ? '設定下一次段考' : '設定日期';
  const actionAttr = action === 'next-exam' ? 'data-next-exam' : 'data-goto-settings';
  return `
    <div class="countdown-card ${kind}">
      <div class="countdown-label">${esc(label)}</div>
      <div class="countdown-name">${name || '（未命名）'}</div>
      ${main}
      <div class="countdown-dates">${esc(dates) || ' '}</div>
      ${needSetup ? `<button class="btn small" ${actionAttr}>${setupLabel}</button>` : ''}
    </div>`;
}

function mountToday(root, core) {
  const render = () => {
    const p = profile(core);
    const today = localDateStr();
    const dow = new Date(today + 'T00:00:00').getDay();
    const exam = examInfo(p.next_exam_name || '下一次段考', p.next_exam_dates);
    const bigResolved = resolveBig(p);
    const big = bigResolved
      ? examInfo(bigResolved.name, bigResolved.dates)
      : { name: '', dates: [], status: 'no-grade', days: null, total: 0 };
    const bigLabel = bigResolved
      ? (bigResolved.kind === '學測' ? '學測' : '會考')
      : '會考／學測';
    const bigEstimated = !!bigResolved?.estimated;

    const qs = (core.state.data.questions || []).filter(q => q.kind !== 'note' && !q.retired);
    const due = qs.filter(q => !q.next_review_at || q.next_review_at <= today);
    const entry = (core.state.data.diary_entries || []).find(e => e.date === today);
    const tasks = entry?.tasks || [];
    const done = tasks.filter(t => t.done).length;

    root.innerHTML = `
      <header class="view-header">
        <h1>今天</h1>
        <span class="hint">${today} 週${WEEKDAY_SHORT[dow]}</span>
      </header>
      <div class="countdown-banner">
        ${countdownCardHtml('下一次段考', exam, 'exam', false, 'next-exam')}
        ${countdownCardHtml(bigLabel, big, 'big', bigEstimated, 'settings')}
      </div>
      <div class="today-grid">
        <div class="card today-card">
          <div class="card-top"><h3>今天到期</h3></div>
          <div class="card-body">
            <p class="today-big">${due.length}</p>
            <p class="meta">題該複習${qs.length ? `（全部 ${qs.length} 題錯題）` : ''}</p>
            <div class="row-actions">
              <button class="btn primary" data-start-review ${due.length ? '' : 'disabled'}>開始複習</button>
            </div>
          </div>
        </div>
        <div class="card today-card">
          <div class="card-top"><h3>今天要讀的</h3></div>
          <div class="card-body">
            <p class="today-big">${done}/${tasks.length}</p>
            <p class="meta">任務完成</p>
            <div class="row-actions">
              <button class="btn" data-calendar>去行事曆</button>
            </div>
          </div>
        </div>
        <div class="card today-card">
          <div class="card-top"><h3>快速</h3></div>
          <div class="card-body">
            <div class="row-actions">
              <button class="btn" data-notebook>記事本</button>
              <button class="btn" data-progress>進度</button>
            </div>
            <p class="hint">登記錯題、勾進度，或到行事曆安排時間。</p>
          </div>
        </div>
      </div>`;

    root.querySelector('[data-start-review]').onclick = () => {
      if (!core.startMode('review')) core.ui.toast('複習插件沒有啟用');
    };
    root.querySelector('[data-calendar]').onclick = () => core.switchView('calendar');
    root.querySelector('[data-notebook]').onclick = () => core.switchView('notebook');
    root.querySelector('[data-progress]').onclick = () => core.switchView('progress');
    root.querySelectorAll('[data-goto-settings]').forEach(b => b.onclick = () => core.switchView('settings'));
    root.querySelectorAll('[data-next-exam]').forEach(b => b.onclick = () => showNextExamModal(core));
  };

  render();
  const offs = [
    core.hooks.on('data.changed', render),
    core.hooks.on('data.saved', render),
    core.hooks.on('profile.changed', render),
  ];
  return () => offs.forEach(off => off());
}

// ---------- 個人資料設定區塊 ----------

function dateRowsHtml(dates) {
  const list = (dates && dates.length) ? dates : [''];
  return list.map((d, i) => `
    <div class="date-row">
      <input type="date" value="${esc(d || '')}">
      ${list.length > 1 ? '<button class="btn danger" data-remove>刪除</button>' : ''}
    </div>`).join('');
}

function readDateRows(box) {
  return [...box.querySelectorAll('input[type="date"]')].map(i => i.value).filter(Boolean);
}

function mountProfileSection(el, core) {
  const p = profile(core);
  const ExamDates = window.ExamDates || {};
  let examDates = (p.next_exam_dates?.length) ? [...p.next_exam_dates] : [''];
  let bigDates = (p.big_exam_dates?.length) ? [...p.big_exam_dates] : [''];
  const autoBig = ExamDates.defaultBigExam?.(p.grade);

  el.innerHTML = `
    <div class="form-row">
      <label>年級</label>
      <select data-grade>
        <option value="">（未設定）</option>
        ${GRADE_OPTIONS.map(g => `<option value="${g}" ${p.grade === g ? 'selected' : ''}>${g}</option>`).join('')}
      </select>
    </div>
    <div class="form-row">
      <label>下一次段考名稱</label>
      <input type="text" data-exam-name value="${esc(p.next_exam_name || '')}" placeholder="例：八上第三次段考">
    </div>
    <div class="form-group">
      <label>段考日期（可多天）</label>
      <div data-exam-dates>${dateRowsHtml(examDates)}</div>
      <button class="btn small" data-add-exam-date>＋ 新增一天</button>
    </div>
    <div class="form-row">
      <label>大型考試名稱（會考／學測）</label>
      <input type="text" data-big-name value="${esc(p.big_exam_name || '')}"
             placeholder="${autoBig ? `留空使用預設：${autoBig.name}` : '例：會考、學測'}">
    </div>
    <div class="form-group">
      <label>大型考試日期（可多天）</label>
      <div data-big-dates>${dateRowsHtml(bigDates)}</div>
      <button class="btn small" data-add-big-date>＋ 新增一天</button>
      <p class="hint">${autoBig
        ? `留空則依年級使用預設：${esc(autoBig.name)}。實際日期以官方公告為準。`
        : '選年級後會自動帶入會考／學測預設日期。'}</p>
      <button class="btn small" data-fill-big>帶入預設日期</button>
    </div>
    <div class="row-actions">
      <button class="btn primary" data-save>儲存個人資料</button>
      <button class="btn" data-reonboard>重新顯示歡迎流程</button>
    </div>`;

  const examBox = el.querySelector('[data-exam-dates]');
  const bigBox = el.querySelector('[data-big-dates]');
  const rerenderExam = () => {
    examBox.innerHTML = dateRowsHtml(examDates);
    bindRemoval(examBox, examDates, rerenderExam);
  };
  const rerenderBig = () => {
    bigBox.innerHTML = dateRowsHtml(bigDates);
    bindRemoval(bigBox, bigDates, rerenderBig);
  };
  const bindRemoval = (box, arr, rerender) => {
    box.querySelectorAll('[data-remove]').forEach((btn, i) => {
      btn.onclick = () => {
        arr.splice(i, 1);
        rerender();
      };
    });
  };
  bindRemoval(examBox, examDates, rerenderExam);
  bindRemoval(bigBox, bigDates, rerenderBig);

  el.querySelector('[data-add-exam-date]').onclick = () => {
    examDates = readDateRows(examBox); examDates.push(''); rerenderExam();
  };
  el.querySelector('[data-add-big-date]').onclick = () => {
    bigDates = readDateRows(bigBox); bigDates.push(''); rerenderBig();
  };
  el.querySelector('[data-fill-big]').onclick = () => {
    const grade = el.querySelector('[data-grade]').value;
    const auto = ExamDates.defaultBigExam?.(grade);
    if (!auto) { core.ui.toast('請先選年級'); return; }
    el.querySelector('[data-big-name]').value = auto.name;
    bigDates = [...auto.dates];
    rerenderBig();
  };

  el.querySelector('[data-save]').onclick = async () => {
    const grade = el.querySelector('[data-grade]').value || null;
    await core.data.saveProfile({
      grade,
      grade_school_year: grade
        ? (grade !== p.grade ? ExamDates.schoolYearStart?.() || new Date().getFullYear() : (p.grade_school_year || ExamDates.schoolYearStart?.() || 0))
        : 0,
      next_exam_name: el.querySelector('[data-exam-name]').value.trim(),
      next_exam_dates: readDateRows(examBox),
      big_exam_name: el.querySelector('[data-big-name]').value.trim(),
      big_exam_dates: readDateRows(bigBox),
      onboarding_completed: true,
    });
    core.ui.toast('已儲存個人資料');
  };

  el.querySelector('[data-reonboard]').onclick = async () => {
    await core.data.saveProfile({ onboarding_completed: false });
    showOnboarding(core);
  };
}

// ---------- 引導 / 祝賀 / 升年級 ----------

function showOnboarding(core) {
  const st = { step: 0, grade: profile(core).grade || null,
    examName: profile(core).next_exam_name || '',
    dates: profile(core).next_exam_dates?.length ? [...profile(core).next_exam_dates] : [''],
    bigName: profile(core).big_exam_name || '',
    bigDates: profile(core).big_exam_dates?.length ? [...profile(core).big_exam_dates] : [''] };

  const el = document.createElement('div');
  const m = core.ui.modal(el, { persistent: true, small: true });
  const ExamDates = window.ExamDates || {};

  const render = () => {
    el.className = 'onboarding-card' + (st.step === 2 ? ' compact' : '');
    el.innerHTML = `
      <button class="onboarding-close" data-later title="稍後再說">✕</button>
      <div class="onboarding-mascot">${mascotSvg('onboard')}</div>
      <div class="onboarding-steps">${[0, 1, 2].map(i =>
        `<span class="onboarding-dot ${i === st.step ? 'active' : ''}"></span>`).join('')}</div>
      <div data-content></div>`;

    el.querySelector('[data-later]').onclick = async () => {
      await core.data.saveProfile({ onboarding_completed: true });
      m.close();
    };

    const content = el.querySelector('[data-content]');
    if (st.step === 0) {
      content.innerHTML = `
        <h2 class="onboarding-title">嗨！我是 <span class="accent">小習</span></h2>
        <p class="onboarding-text">我是你的 AI 學習助理。<br>幫你整理錯題、對答案、記錄進度與時間。</p>
        <div class="onboarding-actions"><button class="btn primary" data-next>下一步</button></div>`;
      content.querySelector('[data-next]').onclick = () => { st.step = 1; render(); };
    } else if (st.step === 1) {
      content.innerHTML = `
        <h2 class="onboarding-title">你現在幾年級？</h2>
        <p class="onboarding-text">之後會自動算會考／學測倒數。不選也可以。</p>
        <div class="grade-grid">
          ${GRADE_OPTIONS.map(g => `<button class="grade-btn ${st.grade === g ? 'selected' : ''}" data-grade="${g}">${g}</button>`).join('')}
        </div>
        <div class="onboarding-actions">
          <button class="btn primary" data-next>下一步</button>
          <button class="link-btn" data-skip>跳過</button>
        </div>`;
      content.querySelectorAll('[data-grade]').forEach(b => b.onclick = () => { st.grade = b.dataset.grade; render(); });
      content.querySelector('[data-next]').onclick = () => { st.step = 2; render(); };
      content.querySelector('[data-skip]').onclick = () => { st.grade = null; st.step = 2; render(); };
    } else {
      const auto = ExamDates.defaultBigExam?.(st.grade);
      content.innerHTML = `
        <h2 class="onboarding-title">下一次段考與大型考試</h2>
        <p class="onboarding-text">都可以跳過或之後在設定改。</p>
        <div class="form-group"><label>段考名稱（可留空）</label>
          <input type="text" data-exam-name value="${esc(st.examName)}" placeholder="例：八上第三次段考"></div>
        <div class="form-group"><label>段考日期</label>
          <div data-exam-dates>${dateRowsHtml(st.dates)}</div>
          <button class="btn small" data-add-date>＋ 新增一天</button></div>
        <div class="form-group"><label>大型考試名稱（可留空）</label>
          <input type="text" data-big-name value="${esc(st.bigName)}"
                 placeholder="${auto ? `留空使用預設：${auto.name}` : ''}"></div>
        <div class="form-group"><label>大型考試日期</label>
          <div data-big-dates>${dateRowsHtml(st.bigDates)}</div>
          <button class="btn small" data-add-big>＋ 新增一天</button></div>
        <div class="onboarding-actions">
          <button class="btn primary" data-finish>完成</button>
          <button class="link-btn" data-skip>全部跳過</button>
        </div>`;

      const examBox = content.querySelector('[data-exam-dates]');
      const bigBox = content.querySelector('[data-big-dates]');
      content.querySelector('[data-add-date]').onclick = () => {
        st.examName = content.querySelector('[data-exam-name]').value;
        st.bigName = content.querySelector('[data-big-name]').value;
        st.dates = [...examBox.querySelectorAll('input')].map(i => i.value).filter(Boolean);
        st.dates.push(''); render();
      };
      content.querySelector('[data-add-big]').onclick = () => {
        st.examName = content.querySelector('[data-exam-name]').value;
        st.bigName = content.querySelector('[data-big-name]').value;
        st.bigDates = [...bigBox.querySelectorAll('input')].map(i => i.value).filter(Boolean);
        st.bigDates.push(''); render();
      };
      content.querySelector('[data-finish]').onclick = async () => {
        st.examName = content.querySelector('[data-exam-name]').value.trim();
        st.bigName = content.querySelector('[data-big-name]').value.trim();
        st.dates = [...examBox.querySelectorAll('input')].map(i => i.value).filter(Boolean);
        st.bigDates = [...bigBox.querySelectorAll('input')].map(i => i.value).filter(Boolean);
        await finish(core, st, ExamDates);
        m.close();
      };
      content.querySelector('[data-skip]').onclick = async () => {
        await finish(core, { grade: null, examName: '', dates: [], bigName: '', bigDates: [] }, ExamDates);
        m.close();
      };
    }
  };
  render();
}

async function finish(core, st, ExamDates) {
  await core.data.saveProfile({
    grade: st.grade || null,
    grade_school_year: st.grade ? (ExamDates.schoolYearStart?.() || new Date().getFullYear()) : 0,
    next_exam_name: st.examName || '',
    next_exam_dates: (st.dates || []).filter(Boolean),
    big_exam_name: st.bigName || '',
    big_exam_dates: (st.bigDates || []).filter(Boolean),
    onboarding_completed: true,
  });
}

function maybeCongrats(core) {
  const p = profile(core);
  if (!p.onboarding_completed) return false;
  const dates = (p.next_exam_dates || []).filter(Boolean).sort();
  if (!dates.length) return false;
  const today = localDateStr();
  const last = dates[dates.length - 1];
  if (today <= last) return false;
  const diff = daysBetween(last, today);
  if (diff > 30) return false;
  const key = dates.join(',');
  if (p.exam_congrats_shown_for === key) return false;

  showCongrats(core, p, key);
  return true;
}

function showCongrats(core, p, key) {
  const ExamDates = window.ExamDates || {};
  const el = document.createElement('div');
  el.innerHTML = `
    <button class="onboarding-close" data-later title="稍後再說">✕</button>
    <div class="congrats-emoji">🎉</div>
    <div class="onboarding-mascot">${mascotSvg('congrats')}</div>
    <h2 class="onboarding-title">段考結束了！</h2>
    <p class="onboarding-text">辛苦了！${esc(p.next_exam_name || '這次段考')}結束了。先好好休息，再來安排下一次段考吧。</p>
    <div class="onboarding-actions">
      <button class="btn primary" data-next>下一步：設定下一次段考</button>
      <button class="link-btn" data-later2>稍後再說</button>
    </div>`;
  const m = core.ui.modal(el, { small: true });
  const mark = () => core.data.saveProfile({ exam_congrats_shown_for: key });
  const closeAnd = fn => async () => { await mark(); m.close(); fn?.(); };
  el.querySelector('[data-later]').onclick = closeAnd();
  el.querySelector('[data-later2]').onclick = closeAnd();
  el.querySelector('[data-next]').onclick = async () => {
    await mark(); m.close();
    showNextExamModal(core);
  };
}

function showNextExamModal(core) {
  const el = document.createElement('div');
  let dates = [''];
  el.innerHTML = `
    <div class="modal-header"><h2>下一次段考</h2></div>
    <div class="modal-body">
      <p class="hint">設定下一次段考的日期，頂部倒數就會更新。</p>
      <div class="form-row"><label>段考名稱</label>
        <input type="text" data-name placeholder="例：八上第三次段考"></div>
      <div class="form-group"><label>段考日期（可多天）</label>
        <div data-dates>${dateRowsHtml(dates)}</div>
        <button class="btn small" data-add>＋ 新增一天</button></div>
    </div>
    <div class="modal-footer">
      <button class="btn" data-cancel>稍後再說</button>
      <button class="btn primary" data-save>儲存</button>
    </div>`;
  const m = core.ui.modal(el, { small: true });
  const box = el.querySelector('[data-dates]');
  const rerender = () => {
    box.innerHTML = dateRowsHtml(dates);
    box.querySelectorAll('[data-remove]').forEach((btn, i) => {
      btn.onclick = () => { dates = readDateRows(box); dates.splice(i, 1); rerender(); };
    });
  };
  rerender();
  el.querySelector('[data-add]').onclick = () => { dates = readDateRows(box); dates.push(''); rerender(); };
  el.querySelector('[data-cancel]').onclick = () => m.close();
  el.querySelector('[data-save]').onclick = async () => {
    const name = el.querySelector('[data-name]').value.trim();
    const ds = readDateRows(box);
    if (!ds.length) { core.ui.toast('請至少填一個日期'); return; }
    await core.data.saveProfile({ next_exam_name: name, next_exam_dates: ds });
    m.close();
    core.ui.toast('已設定下一次段考');
  };
}

async function autoAdvance(core) {
  const p = profile(core);
  const ExamDates = window.ExamDates || {};
  if (!p || !p.grade) return;
  const sy = ExamDates.schoolYearStart?.() || new Date().getFullYear();
  const stored = p.grade_school_year || 0;
  if (!stored) { await core.data.saveProfile({ grade_school_year: sy }); return; }
  if (sy <= stored) return;
  const result = ExamDates.advanceGrade?.(p.grade, stored, sy);
  if (!result) return;
  const old = p.grade;
  const patch = { grade: result.grade, grade_school_year: sy };
  if (result.kindChanged) { patch.big_exam_name = ''; patch.big_exam_dates = []; }
  await core.data.saveProfile(patch);
  if (p.grade !== old) core.ui.toast(`新學年開始，已自動升為${p.grade}`);
}

// ---------- 啟用 ----------

export function activate(core) {
  let todayCleanup = null;
  core.registerNav({ id: 'today', label: '今天', icon: TODAY_ICON, view: 'today', order: 0 });
  core.registerView('today', {
    mount: (root) => { todayCleanup = mountToday(root, core); },
    unmount: () => { todayCleanup?.(); todayCleanup = null; },
  });
  core.registerSlot('topbar', { mount: el => mountTopbar(el, core) });
  core.registerSettingsSection({
    id: 'profile', title: '個人資料', order: 20,
    mount: (el) => mountProfileSection(el, core),
  });
  core.hooks.on('app.ready', async () => {
    await autoAdvance(core);
    if (maybeCongrats(core)) return;
    if (!profile(core).onboarding_completed) showOnboarding(core);
  });
}
