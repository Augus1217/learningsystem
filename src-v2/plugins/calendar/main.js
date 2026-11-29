// 行事曆插件：月曆、每日任務、時間軸、筆記。
// 時間軸用「時段＋空白」呈現，讓沒利用到的時間看得見。

export const manifest = {
  id: 'calendar',
  label: '行事曆',
  kind: 'code',
  version: '0.1.0',
  builtin: true,
  permissions: ['data:write', 'ui'],
};

const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const uuid = () => (crypto.randomUUID && crypto.randomUUID()) ||
  'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);

const ICON = '<svg class="nav-icon" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const localDateStr = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const toMin = t => {
  const [h, m] = String(t || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
const fmtDur = m => m >= 60
  ? `${Math.floor(m / 60)}h${m % 60 ? `${m % 60}m` : ''}`
  : `${m}m`;
const hhmm = (d = new Date()) =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

let root = null, coreRef = null;
let month = { year: new Date().getFullYear(), month: new Date().getMonth() };
let selectedDate = null;
let saveTimer = null;
let pendingDate = null;

export function activate(core) {
  core.registerNav({ id: 'calendar', label: '行事曆', icon: ICON, view: 'calendar', order: 30 });
  core.registerView('calendar', {
    mount: (el) => { root = el; coreRef = core; mountView(); },
    unmount: () => { flushSave(); root = null; coreRef = null; },
  });
}

// ---------- 資料 ----------

function entries() {
  const d = coreRef.state.data;
  if (!Array.isArray(d.diary_entries)) d.diary_entries = [];
  return d.diary_entries;
}

function entryFor(date) {
  return entries().find(e => e.date === date) || null;
}

function emptyEntry(date) {
  return { date, plan_text: '', actual_text: '', tasks: [], time_blocks: [], updated_at: '' };
}

function getOrCreate(date) {
  let e = entryFor(date);
  if (!e) {
    e = emptyEntry(date);
    entries().push(e);
  }
  if (!Array.isArray(e.tasks)) e.tasks = [];
  if (!Array.isArray(e.time_blocks)) e.time_blocks = [];
  return e;
}

function saveSoon(date) {
  pendingDate = date;
  setStatus('儲存中…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveNow(date), 500);
}

async function saveNow(date) {
  clearTimeout(saveTimer);
  saveTimer = null;
  pendingDate = null;
  const e = entryFor(date);
  if (e) {
    const empty = !(e.actual_text || '').trim()
      && !(e.plan_text || '').trim()
      && !(e.tasks || []).length
      && !(e.time_blocks || []).length;
    if (empty) {
      coreRef.state.data.diary_entries = entries().filter(x => x.date !== date);
    } else {
      e.updated_at = new Date().toISOString();
    }
  }
  try {
    await coreRef.data.saveAll();
    setStatus(`已儲存 · ${hhmm()}`);
    refreshDot(date);
  } catch (err) {
    setStatus('儲存失敗：' + err);
  }
}

function flushSave() {
  if (saveTimer && pendingDate) {
    const d = pendingDate;
    clearTimeout(saveTimer);
    saveTimer = null;
    saveNow(d);
  }
}

function setStatus(text) {
  const el = root?.querySelector('#day-save-status');
  if (el) el.textContent = text;
}

// ---------- 畫面 ----------

function mountView() {
  if (!root) return;
  const stored = coreRef.storage('calendar').get('selected', '');
  selectedDate = stored || localDateStr();
  const [y, m] = selectedDate.split('-').map(Number);
  if (y && m) month = { year: y, month: m - 1 };
  renderAll();
}

function renderAll() {
  if (!root) return;
  root.innerHTML = `
    <header class="view-header"><h1>行事曆</h1></header>
    <div id="diary-calendar">
      <div class="calendar-layout has-detail">
        <div class="calendar-main">${calendarHtml()}</div>
        <div id="day-detail"></div>
      </div>
    </div>`;
  bindCalendar();
  renderDay(selectedDate);
}

function calendarHtml() {
  const { year, month: m } = month;
  const firstDay = new Date(year, m, 1).getDay();
  const days = new Date(year, m + 1, 0).getDate();
  const today = localDateStr();

  let cells = '';
  for (let i = 0; i < firstDay; i++) cells += '<div class="cal-cell empty"></div>';
  for (let d = 1; d <= days; d++) {
    const date = `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dow = new Date(year, m, d).getDay();
    const e = entryFor(date);
    cells += `
      <div class="cal-cell ${dow === 0 || dow === 6 ? 'weekend' : ''} ${date === today ? 'today' : ''} ${date === selectedDate ? 'selected' : ''}"
           data-date="${date}">
        <span class="cal-day">${d}</span>
        ${dotsHtml(e)}
      </div>`;
  }

  return `
    <div class="calendar-head">
      <div class="row-actions" style="margin:0">
        <button class="btn small" data-prev>‹ 上個月</button>
        <button class="btn small" data-today>今天</button>
      </div>
      <h2>${year} 年 ${m + 1} 月</h2>
      <button class="btn small" data-next>下個月 ›</button>
    </div>
    <div class="calendar-grid">
      ${WEEKDAYS.map((w, i) => `<div class="cal-header" style="${i === 0 ? 'color:var(--danger)' : i === 6 ? 'color:var(--brand)' : ''}">${w}</div>`).join('')}
      ${cells}
    </div>`;
}

function dotsHtml(e) {
  if (!e) return '';
  const dots = [];
  if ((e.tasks || []).length) {
    const doneAll = e.tasks.every(t => t.done);
    dots.push(`<span class="cal-dot ${doneAll ? 'done' : ''}"></span>`);
  }
  if ((e.actual_text || '').trim() || (e.plan_text || '').trim()) dots.push('<span class="cal-dot text"></span>');
  if ((e.time_blocks || []).length) dots.push('<span class="cal-dot time"></span>');
  return dots.length ? `<span class="cal-dots">${dots.join('')}</span>` : '';
}

function bindCalendar() {
  const cal = root.querySelector('.calendar-main');
  cal.querySelector('[data-prev]').onclick = () => {
    flushSave();
    month.month--;
    if (month.month < 0) { month.month = 11; month.year--; }
    renderAll();
  };
  cal.querySelector('[data-next]').onclick = () => {
    flushSave();
    month.month++;
    if (month.month > 11) { month.month = 0; month.year++; }
    renderAll();
  };
  cal.querySelector('[data-today]').onclick = () => {
    flushSave();
    const t = localDateStr();
    selectedDate = t;
    coreRef.storage('calendar').set('selected', t);
    const [y, m] = t.split('-').map(Number);
    month = { year: y, month: m - 1 };
    renderAll();
  };
  cal.querySelectorAll('.cal-cell[data-date]').forEach(cell => {
    cell.onclick = () => {
      flushSave();
      selectedDate = cell.dataset.date;
      coreRef.storage('calendar').set('selected', selectedDate);
      renderAll();
    };
  });
}

// ---------- 當天卡片 ----------

function renderDay(date) {
  const box = root.querySelector('#day-detail');
  if (!box) return;
  const e = entryFor(date) || emptyEntry(date);
  const tasks = e.tasks || [];
  const done = tasks.filter(t => t.done).length;
  const blocks = [...(e.time_blocks || [])].sort((a, b) => toMin(a.start) - toMin(b.start));
  const totalMin = blocks.reduce((n, b) => n + Math.max(0, toMin(b.end) - toMin(b.start)), 0);
  const dow = new Date(date + 'T00:00:00').getDay();

  box.innerHTML = `
    <div class="card diary-editor">
      <div class="card-top">
        <h3>${esc(date)} <span class="dow">週${WEEKDAYS[dow]}</span></h3>
        ${tasks.length ? `<span class="progress-pill ${done === tasks.length ? 'done' : ''}" data-pill>${done}/${tasks.length}</span>` : ''}
      </div>
      <div class="card-body">
        <div class="section-label">任務</div>
        <div class="task-list">
          ${tasks.map(t => `
            <div class="task-row ${t.done ? 'is-done' : ''}" data-task="${esc(t.id)}">
              <label class="checkbox"><input type="checkbox" data-check ${t.done ? 'checked' : ''}><span>${esc(t.text)}</span></label>
              <button class="task-del" data-del-task="${esc(t.id)}" title="刪除">✕</button>
            </div>`).join('') || '<p class="hint">還沒有任務，在下面打一項就好。</p>'}
        </div>
        <input id="task-input" class="task-input" type="text" placeholder="＋ 新增任務，按 Enter">

        <div class="diary-divider"></div>
        <div class="section-label">時間軸</div>
        ${timelineHtml(blocks)}
        ${totalMin ? `<p class="day-total">今天記錄 ${fmtDur(totalMin)}${subjectTotalsHtml(blocks)}</p>` : ''}
        <div class="tl-add">
          <div class="tl-add-row">
            <input type="time" data-start value="19:00">
            <span class="tl-dash">–</span>
            <input type="time" data-end value="20:00">
          </div>
          <input type="text" data-block-text placeholder="做了什麼（例：數學 3-2）">
          <select data-block-link>${linkOptionsHtml()}</select>
          <button class="btn small" data-add-block>＋ 加入時段</button>
        </div>

        <div class="diary-divider"></div>
        <div class="section-label">筆記（實際讀了什麼）</div>
        <textarea id="day-note" placeholder="今天讀到哪裡、哪裡卡住、明天要補什麼…">${esc(e.actual_text || '')}</textarea>
        <div class="save-status" id="day-save-status">${e.updated_at ? `已儲存 · ${hhmm(new Date(e.updated_at))}` : ''}</div>
      </div>
    </div>`;

  bindDay(date);
}

function timelineHtml(blocks) {
  if (!blocks.length) {
    return '<p class="hint">還沒有時段。加一個，看看今天時間去哪了。</p>';
  }
  let cursor = null;
  const rows = [];
  for (const b of blocks) {
    const s = toMin(b.start), e = toMin(b.end);
    if (cursor !== null && s - cursor >= 15) {
      rows.push(`<div class="tl-gap">空白 ${fmtDur(s - cursor)}</div>`);
    }
    const subj = b.subject_id
      ? (coreRef.state.data.subjects || []).find(x => x.id === b.subject_id)
      : null;
    rows.push(`
      <div class="tl-row">
        <span class="tl-time">${esc(b.start)}–${esc(b.end)}</span>
        <div class="tl-body">
          <span class="tl-text">${subj ? `<span class="tl-subject">${esc(subj.name)}</span>` : ''}${esc(b.text || '(未填)')}</span>
          <span class="tl-meta">${fmtDur(Math.max(0, e - s))}</span>
        </div>
        <button class="task-del" data-del-block="${esc(b.id)}" title="刪除">✕</button>
      </div>`);
    cursor = Math.max(cursor ?? 0, e);
  }
  return `<div class="timeline">${rows.join('')}</div>`;
}

function subjectTotalsHtml(blocks) {
  const by = new Map();
  for (const b of blocks) {
    if (!b.subject_id) continue;
    const mins = Math.max(0, toMin(b.end) - toMin(b.start));
    by.set(b.subject_id, (by.get(b.subject_id) || 0) + mins);
  }
  if (!by.size) return '';
  const parts = [...by.entries()].map(([id, mins]) => {
    const s = (coreRef.state.data.subjects || []).find(x => x.id === id);
    return `${esc(s?.name || '?')} ${fmtDur(mins)}`;
  });
  return ` · ${parts.join(' · ')}`;
}

function linkOptionsHtml() {
  const board = coreRef.state.data.progress_board?.subjects || [];
  const subjects = coreRef.state.data.subjects || [];
  const groups = [];
  for (const block of board) {
    const subj = subjects.find(s => s.id === block.subject_id);
    if (!subj) continue;
    const opts = [];
    const walk = (tracks) => {
      for (const t of tracks) {
        for (const c of (t.cells || [])) {
          opts.push(`<option value="${esc(`${subj.id}|${t.id}|${c.id}`)}">${esc(`${t.folder ? t.folder + ' › ' : ''}${t.name} › ${c.label}`)}</option>`);
        }
        if (t.children?.length) walk(t.children);
      }
    };
    walk(block.tracks || []);
    if (opts.length) groups.push(`<optgroup label="${esc(subj.name)}">${opts.join('')}</optgroup>`);
  }
  return `<option value="">不連結進度</option>${groups.join('')}`;
}

function bindDay(date) {
  const box = root.querySelector('#day-detail');

  // 任務勾選
  box.querySelectorAll('[data-task]').forEach(row => {
    const taskId = row.dataset.task;
    const cb = row.querySelector('[data-check]');
    cb.onchange = () => {
      const e = getOrCreate(date);
      const t = e.tasks.find(x => x.id === taskId);
      if (!t) return;
      t.done = cb.checked;
      row.classList.toggle('is-done', t.done);
      updatePill(date);
      saveSoon(date);
    };
    row.querySelector('[data-del-task]').onclick = () => {
      const e = getOrCreate(date);
      e.tasks = e.tasks.filter(x => x.id !== taskId);
      saveSoon(date);
      renderAll();
    };
  });

  const input = box.querySelector('#task-input');
  input.onkeydown = ev => {
    if (ev.key !== 'Enter') return;
    const text = input.value.trim();
    if (!text) return;
    getOrCreate(date).tasks.push({ id: uuid(), text, done: false });
    saveSoon(date);
    renderAll();
    root.querySelector('#task-input')?.focus();
  };

  // 時間軸刪除
  box.querySelectorAll('[data-del-block]').forEach(btn => btn.onclick = async () => {
    const e = getOrCreate(date);
    e.time_blocks = (e.time_blocks || []).filter(b => b.id !== btn.dataset.delBlock);
    await saveNow(date);
    renderAll();
  });

  // 加入時段
  box.querySelector('[data-add-block]').onclick = async () => {
    const start = box.querySelector('[data-start]').value;
    const end = box.querySelector('[data-end]').value;
    const textEl = box.querySelector('[data-block-text]');
    const linkEl = box.querySelector('[data-block-link]');
    let text = textEl.value.trim();
    if (!start || !end) { coreRef.ui.toast('請填開始與結束時間'); return; }
    if (toMin(end) <= toMin(start)) { coreRef.ui.toast('結束時間要晚於開始'); return; }

    let subjectId = '', trackId = '', cellId = '';
    if (linkEl.value) {
      const [sid, tid, cid] = linkEl.value.split('|');
      subjectId = sid; trackId = tid; cellId = cid;
      if (!text) {
        const block = (coreRef.state.data.progress_board?.subjects || []).find(b => b.subject_id === sid);
        const find = (arr) => {
          for (const t of arr || []) {
            const c = (t.cells || []).find(x => x.id === cid);
            if (c) return c;
            const r = find(t.children);
            if (r) return r;
          }
          return null;
        };
        text = find(block?.tracks)?.label || '';
      }
    }
    if (!text) { coreRef.ui.toast('請填「做了什麼」或連結一個進度格子'); return; }

    getOrCreate(date).time_blocks.push({
      id: uuid(), start, end, text,
      subject_id: subjectId, track_id: trackId, cell_id: cellId,
    });
    await saveNow(date);
    renderAll();
  };

  // 筆記
  const note = box.querySelector('#day-note');
  note.oninput = () => {
    getOrCreate(date).actual_text = note.value;
    saveSoon(date);
  };
}

function updatePill(date) {
  const top = root.querySelector('#day-detail .card-top');
  if (!top) return;
  const tasks = entryFor(date)?.tasks || [];
  const done = tasks.filter(t => t.done).length;
  let pill = top.querySelector('[data-pill]');
  if (!tasks.length) { pill?.remove(); return; }
  if (!pill) {
    pill = document.createElement('span');
    pill.dataset.pill = '';
    top.appendChild(pill);
  }
  pill.className = 'progress-pill' + (done === tasks.length ? ' done' : '');
  pill.textContent = `${done}/${tasks.length}`;
}

function refreshDot(date) {
  const cell = root?.querySelector(`.cal-cell[data-date="${date}"]`);
  if (!cell) return;
  cell.querySelectorAll('.cal-dots').forEach(x => x.remove());
  const e = entryFor(date);
  const html = dotsHtml(e);
  if (html) cell.insertAdjacentHTML('beforeend', html);
}
