// 科目插件：科目管理（設定區塊）。

export const manifest = {
  id: 'subjects',
  label: '科目',
  kind: 'code',
  version: '0.1.0',
  builtin: true,
  permissions: ['data:write'],
};

const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const COMMON = ['國文', '英文', '數學', '自然', '社會'];

export function activate(core) {
  core.registerSettingsSection({
    id: 'subjects',
    title: '科目',
    order: 10,
    mount: el => render(el, core),
  });

  core.hooks.on('data.changed', () => {
    // 科目變動時重繪自己的區塊（若已掛載）
    if (el && el.isConnected) render(el, core);
  });

  let el = null;
  function render(box, core_) {
    el = box;
    const data = core.state.data;
    const subjects = data.subjects || [];
    const counts = {};
    (data.questions || []).forEach(q => {
      counts[q.subject_id] = (counts[q.subject_id] || 0) + 1;
    });

    box.innerHTML = `
      ${subjects.length ? subjects.map(sub => `
        <div class="subject-row" data-id="${esc(sub.id)}">
          <span class="badge subject">${esc(sub.name)}</span>
          <span class="meta">記事 ${counts[sub.id] || 0} 筆</span>
          <span class="row-actions">
            <button class="btn small" data-rename="${esc(sub.id)}">改名</button>
            <button class="btn small danger" data-del="${esc(sub.id)}">刪除</button>
          </span>
        </div>`).join('')
      : '<p class="hint">還沒有科目。用下面新增，或按「一鍵加入國英數自社」。</p>'}
      <div class="row-actions">
        <input type="text" data-new placeholder="新科目名稱（例：英文）">
        <button class="btn primary" data-add>新增科目</button>
        <button class="btn small" data-common>一鍵加入國英數自社</button>
      </div>
      <p class="hint">科目是錯題、進度、行事曆共用的分類；還有資料的科目不能刪除。</p>`;

    box.querySelector('[data-add]').onclick = async () => {
      const input = box.querySelector('[data-new]');
      const name = input.value.trim();
      if (!name) return;
      await core.data.addSubject(name);
      core.ui.toast(`已新增 ${name}`);
    };
    box.querySelector('[data-new]').onkeydown = e => {
      if (e.key === 'Enter') box.querySelector('[data-add]').click();
    };
    box.querySelector('[data-common]').onclick = async () => {
      const existing = new Set(subjects.map(s => s.name));
      for (const name of COMMON) {
        if (!existing.has(name)) await core.data.addSubject(name);
      }
      core.ui.toast('已加入國英數自社');
    };
    box.querySelectorAll('[data-rename]').forEach(btn => btn.onclick = async () => {
      const sub = subjects.find(s => s.id === btn.dataset.rename);
      const name = await core.ui.prompt('科目名稱：', sub?.name || '');
      if (name === null || !name.trim()) return;
      await core.data.updateSubject(sub.id, name.trim());
    });
    box.querySelectorAll('[data-del]').forEach(btn => btn.onclick = async () => {
      const sub = subjects.find(s => s.id === btn.dataset.del);
      const n = counts[sub.id] || 0;
      if (n > 0) { core.ui.toast(`「${sub.name}」還有 ${n} 筆記事，不能刪除`); return; }
      if (!(await core.ui.confirm(`刪除科目「${sub.name}」？`, { danger: true, okText: '刪除' }))) return;
      await core.data.deleteSubject(sub.id);
    });
  }
}
