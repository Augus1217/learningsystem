// 統計插件：錯題分佈（依科目、依錯因、最常錯的題目）。
// 這是第一個「非核心」插件，用來驗證插件 API 真的能長出一個頁面。

export const manifest = {
  id: 'stats',
  label: '統計',
  kind: 'code',
  version: '0.1.0',
  builtin: false,
  permissions: ['data:read'],
};

const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const ICON = '<svg class="nav-icon" viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>';

export function activate(core) {
  core.registerNav({ id: 'stats', label: '統計', icon: ICON, view: 'stats', order: 40 });
  core.registerView('stats', { mount: root => render(root, core) });
}

function render(root, core) {
  const d = core.state.data;
  const qs = (d.questions || []).filter(q => q.kind !== 'note');

  if (!qs.length) {
    root.innerHTML = `<header class="view-header"><h1>統計</h1></header>
      <p class="empty">還沒有錯題。先到記事本登記幾題，這裡才會有東西看。</p>`;
    return;
  }

  const bySubject = {};
  qs.forEach(q => { bySubject[q.subject_id] = (bySubject[q.subject_id] || 0) + 1; });
  const byCause = {};
  qs.forEach(q => (q.error_cause_ids || []).forEach(id => {
    byCause[id] = (byCause[id] || 0) + 1;
  }));

  const subjectRows = bars(Object.entries(bySubject), id =>
    d.subjects.find(s => s.id === id)?.name || '(未分類)');
  const causeRows = bars(Object.entries(byCause), id =>
    d.error_causes.find(c => c.id === id)?.name || '(未知)');

  const hardest = [...qs]
    .filter(q => (q.wrong_count || 0) > 0)
    .sort((a, b) => (b.wrong_count || 0) - (a.wrong_count || 0))
    .slice(0, 5);

  root.innerHTML = `
    <header class="view-header"><h1>統計</h1></header>
    <div class="stat-grid">
      <div class="card">
        <div class="card-top"><h3>依科目</h3></div>
        <div class="card-body">${subjectRows || '<p class="hint">沒有資料。</p>'}</div>
      </div>
      <div class="card">
        <div class="card-top"><h3>依錯因</h3></div>
        <div class="card-body">${causeRows || '<p class="hint">沒有資料。</p>'}</div>
      </div>
    </div>
    <div class="card">
      <div class="card-top"><h3>最常錯的題目</h3></div>
      <div class="card-body">
        ${hardest.length ? `<ul class="hardest-list">
          ${hardest.map(q => `
            <li>
              <span>${esc((q.prompt || '(圖片題)').slice(0, 60))}</span>
              <span class="badge warn">錯 ${q.wrong_count} 次</span>
            </li>`).join('')}
        </ul>` : '<p class="hint">還沒有答錯紀錄。</p>'}
      </div>
    </div>`;
}

function bars(entries, nameOf) {
  if (!entries.length) return '';
  const max = Math.max(1, ...entries.map(([, n]) => n));
  return entries
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => `
      <div class="stat-row">
        <span class="stat-label">${esc(nameOf(id))}</span>
        <div class="stat-bar"><div style="width:${Math.round((n / max) * 100)}%"></div></div>
        <span class="stat-count">${n}</span>
      </div>`).join('');
}
