// 進度插件 v2：科目 accordion、資料夾、進度條、子進度、格子、對應落後。
// 設計原則：每個層級只留一個主要動作，其餘收進 ⋯。

export const manifest = {
  id: 'progress',
  label: '進度',
  kind: 'code',
  version: '0.1.0',
  builtin: true,
  permissions: ['data:write', 'ui'],
};

const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const uuid = () => (crypto.randomUUID && crypto.randomUUID()) ||
  'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);

const ICON = '<svg class="nav-icon" viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>';

const DEFAULT_TRACKS = ['學校進度', '作業進度', '複習進度'];

// ---------- 資料 ----------

function board(core) {
  const d = core.state.data;
  if (!d.progress_board) d.progress_board = { subjects: [] };
  if (!Array.isArray(d.progress_board.subjects)) d.progress_board.subjects = [];
  return d.progress_board;
}

function blockFor(core, subjectId, create = false) {
  const b = board(core);
  let block = b.subjects.find(x => x.subject_id === subjectId);
  if (!block && create) {
    block = { subject_id: subjectId, tracks: [], folders: [] };
    b.subjects.push(block);
  }
  if (block) normalizeBlock(block);
  return block || null;
}

function normalizeBlock(block) {
  if (!Array.isArray(block.tracks)) block.tracks = [];
  if (!Array.isArray(block.folders)) block.folders = [];
  block.tracks.forEach(normalizeTrack);
  // 舊資料：進度條用了資料夾但 folders 沒登記
  const used = new Set(block.tracks.map(t => (t.folder || '').trim()).filter(Boolean));
  for (const f of used) if (!block.folders.includes(f)) block.folders.push(f);
  return block;
}

function normalizeTrack(t) {
  if (!Array.isArray(t.cells)) t.cells = [];
  if (!Array.isArray(t.children)) t.children = [];
  t.folder = t.folder || '';
  t.linked_track_id = t.linked_track_id || '';
  t.link_mode = t.link_mode || 'label';
  t.children.forEach(normalizeTrack);
  return t;
}

function allCells(t) {
  let out = [...(t.cells || [])];
  (t.children || []).forEach(c => { out = out.concat(allCells(c)); });
  return out;
}

function stats(t) {
  const cells = allCells(t);
  const done = cells.filter(c => c.done).length;
  return { done, total: cells.length, pct: cells.length ? Math.round((done / cells.length) * 100) : 0 };
}

function findTrack(block, id) {
  const walk = (arr, parent) => {
    for (let i = 0; i < arr.length; i++) {
      if (arr[i].id === id) return { track: arr[i], siblings: arr, index: i, parent };
      const r = walk(arr[i].children || [], arr[i]);
      if (r) return r;
    }
    return null;
  };
  return walk(block.tracks, null);
}

function removeTrack(block, id) {
  const found = findTrack(block, id);
  if (!found) return null;
  found.siblings.splice(found.index, 1);
  return found.track;
}

function sourceOf(block, track) {
  if (!track.linked_track_id) return null;
  return findTrack(block, track.linked_track_id)?.track || null;
}

function trackLabel(t) {
  return t.folder ? `${t.folder} › ${t.name}` : t.name;
}

// ---------- 落後計算 ----------

function normalizeUnit(label) {
  return String(label || '')
    .toLowerCase().replace(/\s+/g, '')
    .replace(/[（）()【】\[\]、,，.。:：]/g, '');
}

function computeLag(source, target, mode = 'label') {
  if (!source || !target) return null;
  const src = allCells(source);
  const tgt = allCells(target);
  const srcDone = src.filter(c => c.done);
  const tgtDone = tgt.filter(c => c.done);
  if (!srcDone.length || !tgt.length) return null;

  if (mode === 'count') {
    const diff = srcDone.length - tgtDone.length;
    return diff > 0 ? { kind: 'count', diff } : null;
  }

  if (mode === 'percent') {
    const sp = src.length ? Math.round((srcDone.length / src.length) * 100) : 0;
    const tp = tgt.length ? Math.round((tgtDone.length / tgt.length) * 100) : 0;
    const diff = sp - tp;
    return diff > 0 ? { kind: 'percent', diff } : null;
  }

  // 逐格名稱：至少一半對得上才逐格指名，否則退回數量
  const tgtByLabel = new Map(tgt.map(c => [normalizeUnit(c.label), c]));
  const matched = srcDone.filter(c => tgtByLabel.has(normalizeUnit(c.label)));
  if (matched.length >= Math.max(1, Math.ceil(srcDone.length / 2))) {
    const missing = matched.filter(c => !tgtByLabel.get(normalizeUnit(c.label)).done).map(c => c.label);
    return missing.length ? { kind: 'label', missing } : null;
  }
  const diff = srcDone.length - tgtDone.length;
  return diff > 0 ? { kind: 'count', diff } : null;
}

function lagText(lag) {
  if (!lag) return '';
  if (lag.kind === 'label') return `落後 ${lag.missing.length} 格：${lag.missing.join('、')}`;
  if (lag.kind === 'percent') return `落後 ${lag.diff}%（以百分比估算）`;
  return `落後 ${lag.diff} 格（以數量估算）`;
}

// ---------- 選單 ----------

function openMenu(anchor, items, point = null) {
  document.querySelectorAll('.ctx-menu').forEach(m => m.remove());
  const menu = document.createElement('div');
  menu.className = 'ctx-menu';
  menu.innerHTML = items.map((it, i) =>
    `<button data-i="${i}" class="${it.danger ? 'danger' : ''}">${esc(it.label)}</button>`).join('');
  document.body.appendChild(menu);
  const w = menu.offsetWidth, h = menu.offsetHeight;
  const r = point
    ? { right: point.x, bottom: point.y }
    : anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(point ? point.x : r.right - w, innerWidth - w - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(point ? point.y : r.bottom + 4, innerHeight - h - 8))}px`;

  const close = () => {
    menu.remove();
    document.removeEventListener('click', onDoc, true);
    document.removeEventListener('keydown', onKey, true);
  };
  const onDoc = e => { if (!menu.contains(e.target)) close(); };
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  setTimeout(() => document.addEventListener('click', onDoc, true), 0);
  document.addEventListener('keydown', onKey, true);
  menu.querySelectorAll('[data-i]').forEach(b => b.onclick = () => {
    const item = items[parseInt(b.dataset.i, 10)];
    close();
    item.onClick();
  });
}

/// 右鍵選單；也支援鍵盤 ContextMenu／Shift+F10
function contextMenu(el, itemsFactory) {
  const openAt = (x, y) => {
    const items = itemsFactory();
    if (items?.length) openMenu(null, items, { x, y });
  };
  el.addEventListener('contextmenu', e => {
    if (e.target.closest('input, textarea, select')) return;
    e.preventDefault();
    e.stopPropagation();
    openAt(e.clientX, e.clientY);
  });
  el.addEventListener('keydown', e => {
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault();
      e.stopPropagation();
      const r = el.getBoundingClientRect();
      openAt(r.left + 16, r.bottom - 4);
    }
  });
}

// ---------- 畫面 ----------

let currentRoot = null;
let currentCore = null;
let popCellId = '';

export function activate(core) {
  core.registerNav({ id: 'progress', label: '進度', icon: ICON, view: 'progress', order: 20 });
  core.registerView('progress', {
    mount: root => mount(root, core),
    unmount: () => { currentRoot = null; currentCore = null; },
  });
  core.registerSettingsSection({
    id: 'content-packs',
    title: '內容包',
    order: 30,
    mount: (el) => mountContentPacks(el, core),
  });
  core.registerContentApplier('progress', async (pack) => {
    await applyPack(core, pack);
    core.storage('progress').set('lastPack', `${pack.name || '內容包'} ${pack.version || ''}`.trim());
    core.switchView('progress');
  });
}

function mount(root, core) {
  currentRoot = root;
  currentCore = core;
  render();
}

function render() {
  const root = currentRoot, core = currentCore;
  if (!root || !core) return;
  const subjects = core.state.data.subjects || [];
  if (!subjects.length) {
    root.innerHTML = `<header class="view-header"><h1>進度</h1></header>
      <p class="empty">還沒有科目。先到設定新增科目。</p>`;
    return;
  }

  const stored = core.storage('progress').get('open', '');
  const openId = stored === 'none'
    ? ''
    : (subjects.some(s => s.id === stored) ? stored : subjects[0].id);

  root.innerHTML = `
    <header class="view-header">
      <h1>進度</h1>
      <span class="hint">點科目展開；進度條與格子可拖曳排序；右鍵可改名／複製／刪除。</span>
    </header>
    <div class="pg-list">
      ${subjects.map(sub => subjectHtml(core, sub, sub.id === openId)).join('')}
    </div>`;

  bind(root, core);
  if (popCellId) {
    const el = root.querySelector(`[data-cell="${popCellId}"]`);
    if (el) {
      el.classList.add('just-checked');
      setTimeout(() => el.classList.remove('just-checked'), 400);
    }
    popCellId = '';
  }
}

function subjectHtml(core, sub, open) {
  const block = blockFor(core, sub.id);
  const totals = block
    ? block.tracks.reduce((acc, t) => {
        const s = stats(t);
        acc.done += s.done; acc.total += s.total; return acc;
      }, { done: 0, total: 0 })
    : { done: 0, total: 0 };

  const lagging = block
    ? block.tracks.filter(t => {
        const src = sourceOf(block, t);
        return src && computeLag(src, t, t.link_mode);
      }).length
    : 0;

  return `
    <div class="card pg-subject ${open ? 'open' : ''}" data-subject="${esc(sub.id)}">
      <div class="pg-subject-head">
        <button class="pg-subject-toggle" data-toggle>
          <span class="pg-caret">${open ? '▾' : '▸'}</span>
          <span class="pg-subject-name">${esc(sub.name)}</span>
        </button>
        <span class="pg-subject-total">${totals.done}/${totals.total}</span>
        ${lagging ? `<span class="badge warn">${lagging} 條落後</span>` : ''}
        <span class="pg-subject-actions">
          <button class="btn small" data-subject-add>＋</button>
        </span>
      </div>
      ${open ? `<div class="pg-subject-body">${block ? bodyHtml(core, sub, block) : emptyHtml()}</div>` : ''}
    </div>`;
}

function emptyHtml() {
  return `
    <div class="pg-empty">
      <p class="hint">這個科目還沒有進度。</p>
      <div class="row-actions">
        <button class="btn primary" data-default-tracks>建立預設三條（學校／作業／複習）</button>
        <button class="btn" data-add-track>＋ 新增進度條</button>
        <button class="btn" data-add-folder>＋ 新增資料夾</button>
      </div>
    </div>`;
}

function bodyHtml(core, sub, block) {
  const ungrouped = block.tracks.filter(t => !t.folder);
  const folderNames = [...new Set([
    ...block.folders,
    ...block.tracks.map(t => t.folder).filter(Boolean),
  ])];

  const ungroupedHtml = ungrouped.length
    ? `<div class="pg-ungrouped" data-drop-ungrouped>${ungrouped.map(t => trackHtml(core, sub, block, t)).join('')}</div>`
    : '<div class="pg-ungrouped" data-drop-ungrouped></div>';

  const foldersHtml = folderNames.map(name => {
    const items = block.tracks.filter(t => t.folder === name);
    if (items.length === 1) {
      return trackHtml(core, sub, block, items[0], { flatFolder: name });
    }
    return `
      <details class="pg-folder" open data-drop-folder="${esc(name)}">
        <summary>
          <span class="pg-folder-name">${esc(name)}</span>
          <span class="hint">${items.length} 條</span>
        </summary>
        <div class="pg-folder-body">
          ${items.map(t => trackHtml(core, sub, block, t)).join('')
            || '<p class="hint">這個資料夾還是空的。</p>'}
        </div>
      </details>`;
  }).join('');

  return `
    ${ungroupedHtml}
    ${foldersHtml}
    <div class="row-actions pg-add-row">
      <button class="btn small" data-add-track>＋ 進度條</button>
      <button class="btn small" data-add-folder>＋ 資料夾</button>
    </div>`;
}

function trackHtml(core, sub, block, t, opts = {}) {
  const s = stats(t);
  const src = sourceOf(block, t);
  const lag = src ? computeLag(src, t, t.link_mode) : null;
  const linkText = src ? `對應 ${trackLabel(src)}` : '';
  const flat = opts.flatFolder;
  const hasChildren = (t.children || []).length > 0;

  const head = `
    <div class="pg-head">
      <button class="pg-name" draggable="true" data-drag="${esc(t.id)}" data-subject="${esc(sub.id)}"
              title="拖曳可排序">${flat ? `<span class="pg-flat-folder">${esc(flat)}</span><span class="pg-flat-sep">›</span>` : ''}${esc(t.name)}</button>
      <div class="pg-bar"><div style="width:${s.pct}%"></div></div>
      <span class="pg-count">${s.done}/${s.total}</span>
    </div>
    ${linkText ? `<div class="pg-tools"><span class="pg-link">${esc(linkText)}</span></div>` : ''}
    ${lag ? `<p class="pg-lag">${esc(lagText(lag))}</p>` : ''}`;

  const cells = cellsHtml(t);

  const children = hasChildren ? `
    <div class="pg-sub-box">
      ${t.children.map(child => {
        const cs = stats(child);
        return `
          <details class="pg-sub" data-track-id="${esc(child.id)}">
            <summary>
              <span class="pg-sub-name">${esc(child.name)}</span>
              <div class="pg-bar"><div style="width:${cs.pct}%"></div></div>
              <span class="pg-count">${cs.done}/${cs.total}</span>
            </summary>
            ${cellsHtml(child)}
          </details>`;
      }).join('')}
    </div>` : '';

  return `
    <div class="pg-track ${flat ? 'pg-flat' : ''}" data-drop-track="${esc(t.id)}" data-track-id="${esc(t.id)}">
      ${head}
      ${children}
      ${hasChildren && !(t.cells || []).length ? '' : cells}
    </div>`;

}

function cellHtml(c, trackId) {
  return `
    <button class="pgcell ${c.done ? 'done' : ''}" data-cell="${esc(c.id)}" data-track="${esc(trackId)}"
            draggable="true" title="點一下勾選；拖曳排序；右鍵選單">
      <span class="pg-label">${c.done ? '✓ ' : ''}${esc(c.label)}</span>
    </button>`;
}

function cellsHtml(track) {
  return `
    <div class="pg-cells" data-cell-zone="${esc(track.id)}">
      ${(track.cells || []).map(c => cellHtml(c, track.id)).join('')}
      <input class="pgcell-input" data-new-cell="${esc(track.id)}" placeholder="＋ 新增格子（可貼多行）">
    </div>`;
}

// ---------- 事件 ----------

function bind(root, core) {
  const data = core.state.data;

  root.querySelectorAll('[data-toggle]').forEach(btn => btn.onclick = () => {
    const subj = btn.closest('[data-subject]').dataset.subject;
    const cur = core.storage('progress').get('open', '');
    core.storage('progress').set('open', cur === subj ? 'none' : subj);
    render();
  });

  root.querySelectorAll('[data-subject-add]').forEach(btn => btn.onclick = () => {
    const subj = btn.closest('[data-subject]').dataset.subject;
    openMenu(btn, [
      { label: '新增進度條', onClick: () => addTrack(core, subj) },
      { label: '新增資料夾', onClick: () => addFolder(core, subj) },
    ]);
  });

  root.querySelectorAll('.pg-subject-head').forEach(head => {
    const subj = head.closest('[data-subject]').dataset.subject;
    contextMenu(head, () => {
      const sub = data.subjects.find(s => s.id === subj);
      if (!sub) return [];
      return [
        { label: '重新命名科目', onClick: () => renameSubject(core, sub) },
        { label: '刪除科目', danger: true, onClick: () => deleteSubject(core, sub) },
      ];
    });
  });

  root.querySelectorAll('[data-default-tracks]').forEach(btn => btn.onclick = async () => {
    const subj = btn.closest('[data-subject]').dataset.subject;
    const block = blockFor(core, subj, true);
    if (block.tracks.length) { core.ui.toast('已經有進度條了'); return; }
    DEFAULT_TRACKS.forEach(name => block.tracks.push(newTrack(name)));
    await save(core);
    render();
  });

  root.querySelectorAll('[data-add-track]').forEach(btn => btn.onclick = () => {
    const subj = btn.closest('[data-subject]').dataset.subject;
    addTrack(core, subj);
  });

  root.querySelectorAll('[data-add-folder]').forEach(btn => btn.onclick = () => {
    const subj = btn.closest('[data-subject]').dataset.subject;
    addFolder(core, subj);
  });

  root.querySelectorAll('.pg-folder > summary').forEach(summary => {
    const subj = summary.closest('[data-subject]').dataset.subject;
    const name = summary.closest('.pg-folder')?.dataset.dropFolder || '';
    contextMenu(summary, () => [
      { label: '新增進度條到這裡', onClick: () => addTrack(core, subj, name) },
      { label: '複製資料夾（不含內容）', onClick: () => copyFolder(core, subj, name) },
      { label: '重新命名資料夾', onClick: () => renameFolder(core, subj, name) },
      { label: '刪除資料夾', danger: true, onClick: () => deleteFolder(core, subj, name) },
    ]);
  });

  const trackMenuItems = (subj, id) => {
    const block = blockFor(core, subj);
    const found = findTrack(block, id);
    if (!found) return [];
    const isChild = !!found.parent;
    const t = found.track;
    const items = [
      { label: '重新命名', onClick: () => renameTrack(core, subj, id) },
      { label: '複製整條', onClick: () => copyTrack(core, subj, id) },
      { label: '設定對應', onClick: () => openLinkPanel(core, subj, id) },
    ];
    if (!isChild) items.push({ label: '新增子進度', onClick: () => addSub(core, subj, id) });
    if (isChild) items.push({ label: '移到上層', onClick: () => liftChild(core, subj, id) });
    if (!isChild && t.folder
        && block.tracks.filter(x => x.folder === t.folder).length === 1) {
      items.push({ label: '重新命名資料夾', onClick: () => renameFolder(core, subj, t.folder) });
      items.push({ label: '刪除資料夾', danger: true, onClick: () => deleteFolder(core, subj, t.folder) });
    }
    items.push({ label: '刪除', danger: true, onClick: () => deleteTrack(core, subj, id) });
    return items;
  };

  root.querySelectorAll('.pg-track').forEach(trackEl => {
    const subj = trackEl.closest('[data-subject]').dataset.subject;
    const id = trackEl.dataset.trackId;
    contextMenu(trackEl, () => trackMenuItems(subj, id));
  });
  root.querySelectorAll('.pg-sub[data-track-id] > summary').forEach(summary => {
    const subj = summary.closest('[data-subject]').dataset.subject;
    const id = summary.closest('.pg-sub').dataset.trackId;
    contextMenu(summary, () => trackMenuItems(subj, id));
  });

  // 格子勾選
  root.querySelectorAll('[data-cell]').forEach(btn => btn.onclick = async (e) => {
    const subj = btn.closest('[data-subject]').dataset.subject;
    const block = blockFor(core, subj);
    const found = findTrack(block, btn.dataset.track);
    const cell = found?.track.cells?.find(c => c.id === btn.dataset.cell);
    if (!cell) return;
    cell.done = !cell.done;
    cell.done_at = cell.done ? new Date().toISOString() : '';
    popCellId = cell.id;
    await save(core);
    render();
  });

  root.querySelectorAll('[data-cell]').forEach(btn => {
    const subj = btn.closest('[data-subject]').dataset.subject;
    const trackId = btn.dataset.track;
    const cellId = btn.dataset.cell;
    contextMenu(btn, () => {
      const block = blockFor(core, subj);
      const found = findTrack(block, trackId);
      if (!found) return [];
      const cells = found.track.cells || [];
      const idx = cells.findIndex(c => c.id === cellId);
      if (idx < 0) return [];
      const cell = cells[idx];
      const items = [
        { label: '重新命名', onClick: () => renameCell(core, subj, trackId, cell.id) },
        { label: '複製', onClick: () => copyCell(core, subj, trackId, cell.id) },
      ];
      if (idx > 0) items.push({ label: '上移', onClick: () => moveCell(core, subj, trackId, cell.id, -1) });
      if (idx < cells.length - 1) items.push({ label: '下移', onClick: () => moveCell(core, subj, trackId, cell.id, 1) });
      items.push({ label: '刪除', danger: true, onClick: () => deleteCell(core, subj, trackId, cell.id) });
      return items;
    });
  });

  // 新增格子：Enter；支援多行、逗號、頓號
  root.querySelectorAll('[data-new-cell]').forEach(inp => inp.onkeydown = async (e) => {
    if (e.key !== 'Enter') return;
    const raw = inp.value.trim();
    if (!raw) return;
    const subj = inp.closest('[data-subject]').dataset.subject;
    const block = blockFor(core, subj);
    const found = findTrack(block, inp.dataset.newCell);
    if (!found) return;
    raw.split(/[\n,，、;；]+/).map(x => x.trim()).filter(Boolean).forEach(label => {
      found.track.cells.push({ id: uuid(), label, done: false, done_at: '' });
    });
    await save(core);
    render();
    const again = root.querySelector(`[data-new-cell="${found.track.id}"]`);
    if (again) again.focus();
  });

  bindDrag(root, core);
  bindCellDrag(root, core);
}

// ---------- 拖曳排序 ----------

function bindDrag(root, core) {
  const drag = { id: '', subject: '' };
  root.querySelectorAll('[data-drag]').forEach(handle => {
    handle.addEventListener('dragstart', e => {
      drag.id = handle.dataset.drag;
      drag.subject = handle.dataset.subject;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', drag.id);
      handle.closest('.pg-track')?.classList.add('dragging');
    });
    handle.addEventListener('dragend', () => {
      handle.closest('.pg-track')?.classList.remove('dragging');
      root.querySelectorAll('.drop-target').forEach(x => x.classList.remove('drop-target'));
      drag.id = '';
    });
  });

  const zone = (el, onDrop) => {
    el.addEventListener('dragover', e => {
      if (!drag.id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      el.classList.add('drop-target');
    });
    el.addEventListener('dragleave', e => {
      if (e.relatedTarget && el.contains(e.relatedTarget)) return;
      el.classList.remove('drop-target');
    });
    el.addEventListener('drop', async e => {
      e.preventDefault();
      el.classList.remove('drop-target');
      if (!drag.id) return;
      const subj = el.closest('[data-subject]')?.dataset.subject;
      if (!subj || subj !== drag.subject) { core.ui.toast('只能在同一科內移動'); return; }
      const block = blockFor(core, subj);
      const moved = findTrack(block, drag.id);
      if (!moved || moved.parent) { core.ui.toast('子進度不能拖動'); return; }
      const track = removeTrack(block, drag.id);
      onDrop(block, track);
      await save(core);
      drag.id = '';
      render();
    });
  };

  root.querySelectorAll('[data-drop-track]').forEach(el => zone(el, (block, track) => {
    const target = findTrack(block, el.dataset.dropTrack);
    if (!target || target.parent) { block.tracks.push(track); return; }
    track.folder = target.track.folder || '';
    const idx = block.tracks.indexOf(target.track);
    block.tracks.splice(idx, 0, track);
  }));

  root.querySelectorAll('[data-drop-folder]').forEach(el => zone(el, (block, track) => {
    track.folder = el.dataset.dropFolder;
    block.tracks.push(track);
  }));

  root.querySelectorAll('[data-drop-ungrouped]').forEach(el => zone(el, (block, track) => {
    track.folder = '';
    block.tracks.push(track);
  }));
}

function bindCellDrag(root, core) {
  let drag = null;

  const clear = () => {
    root.querySelectorAll('.pgcell.dragging, .pgcell.drop-target, .pg-cells.drop-target')
      .forEach(x => x.classList.remove('dragging', 'drop-target'));
    drag = null;
  };

  root.querySelectorAll('.pgcell[draggable="true"]').forEach(cell => {
    cell.addEventListener('dragstart', e => {
      drag = { id: cell.dataset.cell, trackId: cell.dataset.track };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', drag.id);
      cell.classList.add('dragging');
    });
    cell.addEventListener('dragend', clear);
    cell.addEventListener('dragover', e => {
      if (!drag || drag.trackId !== cell.dataset.track || drag.id === cell.dataset.cell) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      cell.classList.add('drop-target');
    });
    cell.addEventListener('dragleave', () => cell.classList.remove('drop-target'));
    cell.addEventListener('drop', async e => {
      e.preventDefault();
      e.stopPropagation();
      if (!drag || drag.trackId !== cell.dataset.track || drag.id === cell.dataset.cell) { clear(); return; }
      const subj = cell.closest('[data-subject]').dataset.subject;
      const block = blockFor(core, subj);
      const found = findTrack(block, drag.trackId);
      if (!found) { clear(); return; }
      const cells = found.track.cells || [];
      const from = cells.findIndex(c => c.id === drag.id);
      const to = cells.findIndex(c => c.id === cell.dataset.cell);
      if (from < 0 || to < 0) { clear(); return; }
      const [moved] = cells.splice(from, 1);
      cells.splice(from < to ? to - 1 : to, 0, moved);
      clear();
      await save(core);
      render();
    });
  });

  root.querySelectorAll('[data-cell-zone]').forEach(zone => {
    zone.addEventListener('dragover', e => {
      if (!drag || drag.trackId !== zone.dataset.cellZone) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      zone.classList.add('drop-target');
    });
    zone.addEventListener('dragleave', e => {
      if (e.relatedTarget && zone.contains(e.relatedTarget)) return;
      zone.classList.remove('drop-target');
    });
    zone.addEventListener('drop', async e => {
      e.preventDefault();
      if (!drag || drag.trackId !== zone.dataset.cellZone) { clear(); return; }
      const subj = zone.closest('[data-subject]').dataset.subject;
      const block = blockFor(core, subj);
      const found = findTrack(block, drag.trackId);
      if (!found) { clear(); return; }
      const cells = found.track.cells || [];
      const from = cells.findIndex(c => c.id === drag.id);
      if (from < 0) { clear(); return; }
      const [moved] = cells.splice(from, 1);
      cells.push(moved);
      clear();
      await save(core);
      render();
    });
  });
}

// ---------- 動作 ----------

function newTrack(name, folder = '') {
  return {
    id: uuid(), name, folder, cells: [], children: [],
    linked_track_id: '', link_mode: 'label',
  };
}

async function save(core) {
  await core.data.saveAll();
}

async function addTrack(core, subjectId, folder = '') {
  const name = await core.ui.prompt('新進度條名稱（例：課本）');
  if (name === null || !name.trim()) return;
  const block = blockFor(core, subjectId, true);
  if (folder && !block.folders.includes(folder)) block.folders.push(folder);
  block.tracks.push(newTrack(name.trim(), folder));
  core.storage('progress').set('open', subjectId);
  await save(core);
  render();
}

async function addFolder(core, subjectId) {
  const name = await core.ui.prompt('新資料夾名稱（例：第一冊）');
  if (name === null || !name.trim()) return;
  const block = blockFor(core, subjectId, true);
  if (!block.folders.includes(name.trim())) block.folders.push(name.trim());
  core.storage('progress').set('open', subjectId);
  await save(core);
  render();
}

async function addSub(core, subjectId, trackId) {
  const name = await core.ui.prompt('子進度名稱（例：習作）');
  if (name === null || !name.trim()) return;
  const block = blockFor(core, subjectId);
  const found = findTrack(block, trackId);
  if (!found) return;
  found.track.children.push(newTrack(name.trim()));
  await save(core);
  render();
}

async function renameTrack(core, subjectId, trackId) {
  const block = blockFor(core, subjectId);
  const found = findTrack(block, trackId);
  if (!found) return;
  const name = await core.ui.prompt('進度條名稱：', found.track.name);
  if (name === null || !name.trim()) return;
  found.track.name = name.trim();
  await save(core);
  render();
}

async function renameSubject(core, sub) {
  const name = await core.ui.prompt('科目名稱：', sub.name);
  if (name === null || !name.trim()) return;
  try {
    await core.data.updateSubject(sub.id, name.trim());
    core.ui.toast('已改名');
    render();
  } catch (e) {
    core.ui.toast('改名失敗：' + e);
  }
}

async function deleteSubject(core, sub) {
  if (!(await core.ui.confirm(`刪除科目「${sub.name}」？`, { danger: true, okText: '刪除' }))) return;
  try {
    await core.data.deleteSubject(sub.id);
    core.ui.toast('已刪除科目');
    render();
  } catch (e) {
    core.ui.toast(String(e));
  }
}

async function renameFolder(core, subjectId, name) {
  const block = blockFor(core, subjectId);
  const next = await core.ui.prompt('資料夾名稱：', name);
  if (next === null || !next.trim() || next.trim() === name) return;
  block.folders = block.folders.map(f => (f === name ? next.trim() : f));
  block.tracks.forEach(t => { if (t.folder === name) t.folder = next.trim(); });
  await save(core);
  render();
}

async function copyFolder(core, subjectId, name) {
  const block = blockFor(core, subjectId);
  const next = await core.ui.prompt('新資料夾名稱：', `${name}（副本）`);
  if (next === null || !next.trim()) return;
  block.folders.push(next.trim());
  await save(core);
  render();
}

async function deleteFolder(core, subjectId, name) {
  const block = blockFor(core, subjectId);
  const n = block.tracks.filter(t => t.folder === name).length;
  if (!(await core.ui.confirm(
    n ? `刪除資料夾「${name}」與裡面的 ${n} 條進度條？` : `刪除空資料夾「${name}」？`,
    { danger: true, okText: '刪除' }))) return;
  block.folders = block.folders.filter(f => f !== name);
  block.tracks = block.tracks.filter(t => t.folder !== name);
  await save(core);
  render();
}

function cloneTrack(t, suffix = true) {
  return {
    ...t,
    id: uuid(),
    name: suffix ? `${t.name}（副本）` : t.name,
    cells: (t.cells || []).map(c => ({ ...c, id: uuid() })),
    children: (t.children || []).map(c => cloneTrack(c, false)),
  };
}

async function copyTrack(core, subjectId, trackId) {
  const block = blockFor(core, subjectId);
  const found = findTrack(block, trackId);
  if (!found) return;
  const copy = cloneTrack(found.track);
  found.siblings.splice(found.index + 1, 0, copy);
  await save(core);
  core.ui.toast('已複製整條進度');
  render();
}

async function liftChild(core, subjectId, trackId) {
  const block = blockFor(core, subjectId);
  const found = findTrack(block, trackId);
  if (!found || !found.parent) return;
  found.siblings.splice(found.index, 1);
  found.track.folder = '';
  block.tracks.push(found.track);
  await save(core);
  render();
}

async function deleteTrack(core, subjectId, trackId) {
  const block = blockFor(core, subjectId);
  const found = findTrack(block, trackId);
  if (!found) return;
  const n = allCells(found.track).length;
  if (!(await core.ui.confirm(
    `刪除「${found.track.name}」與它的 ${n} 個格子？`,
    { danger: true, okText: '刪除' }))) return;
  found.siblings.splice(found.index, 1);
  await save(core);
  render();
}

async function renameCell(core, subjectId, trackId, cellId) {
  const block = blockFor(core, subjectId);
  const found = findTrack(block, trackId);
  const cell = found?.track.cells?.find(c => c.id === cellId);
  if (!cell) return;
  const label = await core.ui.prompt('格子名稱：', cell.label);
  if (label === null || !label.trim()) return;
  cell.label = label.trim();
  await save(core);
  render();
}

async function copyCell(core, subjectId, trackId, cellId) {
  const block = blockFor(core, subjectId);
  const found = findTrack(block, trackId);
  const cells = found?.track.cells || [];
  const i = cells.findIndex(c => c.id === cellId);
  if (i < 0) return;
  const copy = { ...cells[i], id: uuid(), label: `${cells[i].label}（副本）`, done: false, done_at: '' };
  cells.splice(i + 1, 0, copy);
  await save(core);
  core.ui.toast('已複製格子');
  render();
}

async function moveCell(core, subjectId, trackId, cellId, delta) {
  const block = blockFor(core, subjectId);
  const found = findTrack(block, trackId);
  const cells = found?.track.cells || [];
  const i = cells.findIndex(c => c.id === cellId);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= cells.length) return;
  [cells[i], cells[j]] = [cells[j], cells[i]];
  await save(core);
  render();
}

async function deleteCell(core, subjectId, trackId, cellId) {
  const block = blockFor(core, subjectId);
  const found = findTrack(block, trackId);
  const cells = found?.track.cells || [];
  const i = cells.findIndex(c => c.id === cellId);
  if (i < 0) return;
  if (!(await core.ui.confirm(`刪除格子「${cells[i].label}」？`, { danger: true, okText: '刪除' }))) return;
  cells.splice(i, 1);
  await save(core);
  render();
}

// ---------- 對應面板 ----------

function openLinkPanel(core, subjectId, trackId) {
  const block = blockFor(core, subjectId);
  const found = findTrack(block, trackId);
  if (!found) return;
  const track = found.track;
  const candidates = block.tracks.filter(t => t.id !== trackId);
  if (!candidates.length) {
    core.ui.toast('這一科只有一條進度，沒有東西可以對應');
    return;
  }

  const el = document.createElement('div');
  el.innerHTML = `
    <div class="modal-header"><h2>設定對應</h2></div>
    <div class="modal-body">
      <p class="hint">讓這條進度跟另一條比，落後會顯示在進度頁。</p>
      <div class="form-row">
        <label>來源</label>
        <select data-src>
          <option value="">（不比較）</option>
          ${candidates.map(t => `<option value="${esc(t.id)}" ${track.linked_track_id === t.id ? 'selected' : ''}>${esc(trackLabel(t))}</option>`).join('')}
        </select>
      </div>
      <div class="form-row">
        <label>比對方式</label>
        <select data-mode>
          <option value="label" ${track.link_mode === 'label' ? 'selected' : ''}>逐格名稱（對得上才指名）</option>
          <option value="count" ${track.link_mode === 'count' ? 'selected' : ''}>只比數量</option>
          <option value="percent" ${track.link_mode === 'percent' ? 'selected' : ''}>比百分比</option>
        </select>
      </div>
      <div class="pg-preview" data-preview></div>
    </div>
    <div class="modal-footer">
      <button class="btn" data-cancel>取消</button>
      <button class="btn primary" data-save>儲存</button>
    </div>`;

  const m = core.ui.modal(el, { small: true });
  const srcSel = el.querySelector('[data-src]');
  const modeSel = el.querySelector('[data-mode]');
  const preview = el.querySelector('[data-preview]');

  const update = () => {
    const src = block.tracks.find(t => t.id === srcSel.value);
    if (!src) { preview.innerHTML = '<p class="hint">目前不比較。</p>'; return; }
    const lag = computeLag(src, track, modeSel.value);
    preview.innerHTML = lag
      ? `<p class="pg-lag">${esc(lagText(lag))}</p>`
      : '<p class="hint">目前沒有落後。</p>';
  };
  srcSel.onchange = update;
  modeSel.onchange = update;
  update();

  el.querySelector('[data-cancel]').onclick = () => m.close();
  el.querySelector('[data-save]').onclick = async () => {
    track.linked_track_id = srcSel.value || '';
    track.link_mode = modeSel.value;
    await save(core);
    m.close();
    render();
  };
}

// ---------- 內容包（純資料） ----------

function validatePack(pack) {
  if (!pack || typeof pack !== 'object') throw new Error('內容包格式錯誤');
  if (pack.kind !== 'content') throw new Error('這不是內容包（kind 不是 content）');
  if (pack.applies !== 'progress') throw new Error('這個內容包不是給進度用的');
  const content = pack.content;
  if (!content || typeof content.subject !== 'string' || !content.subject.trim()) {
    throw new Error('內容包缺少科目名稱');
  }
  if (!Array.isArray(content.folders) && !Array.isArray(content.tracks)) {
    throw new Error('內容包沒有資料夾或進度條');
  }
}

function packFolders(pack) {
  const out = [];
  (pack.content.folders || []).forEach(f => {
    if (!f || !f.name) return;
    out.push({ name: String(f.name).trim(), tracks: Array.isArray(f.tracks) ? f.tracks : [] });
  });
  if (Array.isArray(pack.content.tracks)) {
    out.push({ name: '', tracks: pack.content.tracks });
  }
  return out;
}

function cellLabel(c) {
  if (typeof c === 'string') return c.trim();
  if (c && typeof c.label === 'string') return c.label.trim();
  return '';
}

function planPack(core, pack) {
  const subjectName = pack.content.subject.trim();
  const subject = (core.state.data.subjects || [])
    .find(s => s.name.trim() === subjectName) || null;
  const block = subject ? blockFor(core, subject.id) : null;
  let folders = 0, tracks = 0, cells = 0;

  for (const folder of packFolders(pack)) {
    if (folder.name && (!block || !block.folders.includes(folder.name))) folders++;
    for (const track of folder.tracks) {
      const name = String(track?.name || '').trim();
      if (!name) continue;
      const existing = block?.tracks.find(t =>
        (t.folder || '') === folder.name && t.name === name);
      if (!existing) tracks++;
      for (const c of (track.cells || [])) {
        const label = cellLabel(c);
        if (!label) continue;
        if (!existing || !existing.cells.some(x => x.label === label)) cells++;
      }
    }
  }
  return { subject, folders, tracks, cells };
}

async function mountContentPacks(el, core) {
  const last = core.storage('progress').get('lastPack', '');
  el.innerHTML = `
    <p class="hint">內容包是純資料、不含程式。套用後只新增缺少的資料夾／進度條／格子；<b>已勾的格子不會被改</b>，可以重複套用。</p>
    <div class="row-actions">
      <button class="btn primary" data-import-pack>匯入內容包…</button>
      <span class="hint" data-pack-status>${last ? `上次套用：${esc(last)}` : ''}</span>
    </div>`;
  el.querySelector('[data-import-pack]').onclick = () => importContentPack(core, el);
}

async function importContentPack(core, el) {
  const status = el.querySelector('[data-pack-status]');
  let path;
  try {
    path = await core.data.pickOpen();
  } catch (e) {
    core.ui.toast('開啟檔案失敗：' + e);
    return;
  }
  if (!path) return;

  let raw;
  try {
    raw = await core.data.readTextFile(path);
  } catch (e) {
    core.ui.toast(String(e));
    return;
  }

  let pack;
  try {
    pack = JSON.parse(raw);
    validatePack(pack);
  } catch (e) {
    core.ui.toast(e.message || '內容包格式錯誤');
    return;
  }

  const plan = planPack(core, pack);
  const total = plan.folders + plan.tracks + plan.cells;
  if (!total) {
    core.ui.toast('這個內容包已經套用過，沒有新東西');
    return;
  }

  const subjectLine = plan.subject
    ? `科目：${pack.content.subject}（已存在）`
    : `科目：${pack.content.subject}（不存在，套用時會建立）`;
  const msg = [
    subjectLine,
    `新增 資料夾 ${plan.folders}、進度條 ${plan.tracks}、格子 ${plan.cells}`,
    '',
    '要套用嗎？',
  ].join('\n');

  if (!(await core.ui.confirm(msg, { okText: '套用' }))) return;

  await applyPack(core, pack);
  if (status) status.textContent = `上次套用：${pack.name || '內容包'} ${pack.version || ''}`.trim();
  core.ui.toast('內容包已套用');
  core.switchView('progress');
}

async function applyPack(core, pack) {
  const subjectName = pack.content.subject.trim();
  let subject = (core.state.data.subjects || [])
    .find(s => s.name.trim() === subjectName);
  if (!subject) {
    const d = await core.data.addSubject(subjectName);
    subject = d.subjects.find(s => s.name.trim() === subjectName);
  }
  if (!subject) throw new Error('建立科目失敗');

  const block = blockFor(core, subject.id, true);
  for (const folder of packFolders(pack)) {
    if (folder.name && !block.folders.includes(folder.name)) block.folders.push(folder.name);
    for (const track of folder.tracks) {
      const name = String(track?.name || '').trim();
      if (!name) continue;
      let t = block.tracks.find(x => (x.folder || '') === folder.name && x.name === name);
      if (!t) {
        t = newTrack(name, folder.name);
        block.tracks.push(t);
      }
      for (const c of (track.cells || [])) {
        const label = cellLabel(c);
        if (!label || t.cells.some(x => x.label === label)) continue;
        t.cells.push({ id: uuid(), label, done: false, done_at: '' });
      }
    }
  }

  await core.data.saveAll();
  core.storage('progress').set('open', subject.id);
  core.storage('progress').set('lastPack', `${pack.name || '內容包'} ${pack.version || ''}`.trim());
}
