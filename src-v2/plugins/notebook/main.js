// 記事本插件：錯題＋知識筆記。登記、編輯、搜尋篩選、圖片與 AI OCR。

export const manifest = {
  id: 'notebook',
  label: '記事本',
  kind: 'code',
  version: '0.1.0',
  builtin: true,
  permissions: ['data:read', 'data:write', 'ai:ocr', 'ui'],
};

const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const filters = { search: '', kind: '', subject: '', cause: '', tag: '', important: false };
let unmountHook = null;

const ICON = '<svg class="nav-icon" viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 12h7M9 16h7"/></svg>';

export function activate(core) {
  core.registerNav({ id: 'notebook', label: '記事本', icon: ICON, view: 'notebook', order: 10 });
  core.registerView('notebook', {
    mount: container => mountView(container, core),
  });
}

// ---------- 圖片工具 ----------

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

async function compressImage(dataUrl, maxEdge = 1600) {
  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = dataUrl;
  });
  const w = img.naturalWidth, h = img.naturalHeight;
  if (Math.max(w, h) <= maxEdge) return dataUrl;
  const scale = maxEdge / Math.max(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

// ---------- 檢視 ----------

function mountView(container, core) {
  const off = core.hooks.on('data.changed', () => {
    if (container.isConnected) renderList(container.querySelector('#nb-list'), core);
  });
  unmountHook = off;

  container.innerHTML = `
    <header class="view-header">
      <h1>記事本</h1>
      <div class="view-actions">
        <button class="btn" id="nb-review">開始重做</button>
        <button class="btn primary" id="nb-add">＋ 新增記事</button>
      </div>
    </header>
    <div class="filters">
      <input type="text" id="nb-search" class="search-input" placeholder="搜尋內容、解釋、考試名稱…">
      <select id="nb-kind">
        <option value="">全部類型</option>
        <option value="wrong" ${filters.kind === 'wrong' ? 'selected' : ''}>錯題</option>
        <option value="note" ${filters.kind === 'note' ? 'selected' : ''}>知識筆記</option>
      </select>
      <select id="nb-subject"><option value="">全部科目</option></select>
      <select id="nb-cause"><option value="">全部錯因</option></select>
      <select id="nb-tag"><option value="">全部標籤</option></select>
      <label class="checkbox"><input type="checkbox" id="nb-important" ${filters.important ? 'checked' : ''}> 只看重要</label>
    </div>
    <div id="nb-list" class="card-list"></div>`;

  const search = container.querySelector('#nb-search');
  search.value = filters.search;
  search.addEventListener('input', () => { filters.search = search.value; renderList(container.querySelector('#nb-list'), core); });
  container.querySelector('#nb-kind').onchange = e => { filters.kind = e.target.value; renderList(container.querySelector('#nb-list'), core); };
  container.querySelector('#nb-important').onchange = e => { filters.important = e.target.checked; renderList(container.querySelector('#nb-list'), core); };

  renderFilterOptions(container, core);
  container.querySelector('#nb-subject').onchange = e => { filters.subject = e.target.value; renderList(container.querySelector('#nb-list'), core); };
  container.querySelector('#nb-cause').onchange = e => { filters.cause = e.target.value; renderList(container.querySelector('#nb-list'), core); };
  container.querySelector('#nb-tag').onchange = e => { filters.tag = e.target.value; renderList(container.querySelector('#nb-list'), core); };

  container.querySelector('#nb-add').onclick = () => openEditor(core);
  container.querySelector('#nb-review').onclick = () => {
    if (!core.startMode('review')) core.ui.toast('複習插件沒有啟用');
  };
  renderList(container.querySelector('#nb-list'), core);
}

function renderFilterOptions(container, core) {
  const data = core.state.data;
  const subj = container.querySelector('#nb-subject');
  const cause = container.querySelector('#nb-cause');
  const tag = container.querySelector('#nb-tag');
  subj.innerHTML = '<option value="">全部科目</option>' +
    (data.subjects || []).map(s => `<option value="${esc(s.id)}" ${filters.subject === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  cause.innerHTML = '<option value="">全部錯因</option>' +
    (data.error_causes || []).map(c => `<option value="${esc(c.id)}" ${filters.cause === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  tag.innerHTML = '<option value="">全部標籤</option>' +
    (data.tags || []).map(t => `<option value="${esc(t.id)}" ${filters.tag === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
}

function filteredQuestions(core) {
  const data = core.state.data;
  let qs = data.questions || [];
  if (filters.kind === 'note') qs = qs.filter(q => q.kind === 'note');
  else if (filters.kind === 'wrong') qs = qs.filter(q => q.kind !== 'note');
  if (filters.subject) qs = qs.filter(q => q.subject_id === filters.subject);
  if (filters.cause) qs = qs.filter(q => (q.error_cause_ids || []).includes(filters.cause));
  if (filters.tag) qs = qs.filter(q => (q.tag_ids || []).includes(filters.tag));
  if (filters.important) qs = qs.filter(q => q.important);
  const s = filters.search.trim().toLowerCase();
  if (s) {
    qs = qs.filter(q => {
      const subj = data.subjects.find(x => x.id === q.subject_id)?.name || '';
      const causes = (q.error_cause_ids || []).map(id => data.error_causes.find(c => c.id === id)?.name || '').join(' ');
      const tags = (q.tag_ids || []).map(id => data.tags.find(t => t.id === id)?.name || '').join(' ');
      return [q.prompt, q.correct_answer, q.my_answer, q.exam_name, q.ocr_text || '', subj, causes, tags]
        .join('\n').toLowerCase().includes(s);
    });
  }
  return qs;
}

function subjectColor(core, id) {
  const list = core.state.data.subjects || [];
  const palette = ['#4f46e5', '#0f766e', '#b45309', '#be123c', '#0369a1', '#7e22ce', '#4d7c0f', '#a16207'];
  const i = list.findIndex(s => s.id === id);
  return palette[(i < 0 ? 0 : i) % palette.length];
}

function renderList(list, core) {
  const data = core.state.data;
  const qs = filteredQuestions(core);
  if (!qs.length) {
    list.innerHTML = `<p class="empty">${filters.search
      ? `找不到符合「${esc(filters.search)}」的記事。`
      : '還沒有記事。點右上角「＋ 新增記事」開始記錄錯題或知識。'}</p>`;
    return;
  }

  list.innerHTML = qs.map(q => {
    const isNote = q.kind === 'note';
    const subj = data.subjects.find(s => s.id === q.subject_id);
    const color = subjectColor(core, q.subject_id);
    const causeNames = (q.error_cause_ids || []).map(id => data.error_causes.find(c => c.id === id)?.name).filter(Boolean);
    const tagNames = (q.tag_ids || []).map(id => data.tags.find(t => t.id === id)?.name).filter(Boolean);
    const qtypeLabel = q.qtype?.type === 'choice' ? '選擇題' : '填充題';
    const emptyOptions = q.qtype?.type === 'choice' && (q.qtype.options || []).every(o => !String(o || '').trim());
    return `
      <div class="card question-card" style="--card-accent:${color}" data-id="${esc(q.id)}">
        <div class="card-top">
          <span class="badge subject" style="background:${color}1f;color:${color}">${esc(subj?.name || '(未分類)')}</span>
          ${isNote ? '<span class="badge note">知識筆記</span>' : `<span class="badge">${qtypeLabel}</span>`}
          ${q.exam_name ? `<span class="badge">${esc(q.exam_name)}</span>` : ''}
          ${q.important ? '<span class="badge important">★ 重要</span>' : ''}
          ${!isNote && q.retired ? '<span class="badge retired">已淡出</span>' : ''}
          <span class="card-actions">
            <button class="btn small" data-edit="${esc(q.id)}">編輯</button>
            <button class="btn small danger" data-del="${esc(q.id)}">刪除</button>
          </span>
        </div>
        <div class="card-body">
          ${q.prompt ? `<p class="prompt">${esc(q.prompt)}</p>` : ''}
          ${q.images?.length ? `<div class="thumbs">${q.images.map(img => `<img src="${esc(img)}" class="thumb">`).join('')}</div>` : ''}
          ${!isNote && q.qtype?.type === 'choice' && !emptyOptions
            ? `<ul class="options">${(q.qtype.options || []).map((o, i) =>
                `<li class="${i === q.qtype.answer_index ? 'correct' : ''}">${String.fromCharCode(65 + i)}. ${esc(o)}</li>`).join('')}</ul>`
            : ''}
          ${!isNote && emptyOptions ? '<p class="meta">選項在圖片裡（A／B／C／D）</p>' : ''}
          ${isNote
            ? `<p class="meta">解釋：<b>${esc(q.correct_answer || '(未填)')}</b></p>
               ${q.my_answer ? `<p class="meta">例句：${esc(q.my_answer)}</p>` : ''}`
            : `<p class="meta">正確答案：<b>${esc(q.correct_answer || '(未填)')}</b>　我的答案：${esc(q.my_answer || '(未填)')}</p>`}
          ${(causeNames.length || tagNames.length) ? `<div class="chip-row">
            ${causeNames.map(n => `<span class="chip cause">${esc(n)}</span>`).join('')}
            ${tagNames.map(n => `<span class="chip tag">#${esc(n)}</span>`).join('')}
          </div>` : ''}
        </div>
      </div>`;
  }).join('');

  list.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    openEditor(core, data.questions.find(q => q.id === b.dataset.edit));
  });
  list.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    const q = data.questions.find(x => x.id === b.dataset.del);
    if (!(await core.ui.confirm(`刪除「${(q.prompt || '(圖片題)').slice(0, 30)}」？`, { danger: true, okText: '刪除' }))) return;
    await core.data.deleteQuestion(q.id);
  });
  list.querySelectorAll('img.thumb').forEach(img => img.onclick = () => showImage(core, img.src));
}

function showImage(core, src) {
  const el = document.createElement('div');
  el.className = 'image-viewer-inner';
  el.innerHTML = `<img src="${esc(src)}" style="max-width:94vw;max-height:88vh;border-radius:8px">`;
  const m = core.ui.modal(el, { onClose: () => {} });
  el.onclick = () => m.close();
}

// ---------- 編輯視窗 ----------

function openEditor(core, existing = null) {
  const data = core.state.data;
  const pendingImages = existing ? [...(existing.images || [])] : [];
  const editingId = existing?.id || null;

  const el = document.createElement('div');
  el.innerHTML = `
    <div class="modal-header"><h2 data-title>${editingId ? '編輯記事' : '新增錯題'}</h2></div>
    <div class="modal-body">
      <div class="form-row">
        <label>類型</label>
        <label class="checkbox"><input type="radio" name="v2qkind" value="wrong" checked> 錯題</label>
        <label class="checkbox"><input type="radio" name="v2qkind" value="note"> 知識筆記</label>
        <span class="hint" data-kind-hint>錯題：考試答錯、要重做的題目</span>
      </div>
      <div class="form-row">
        <label>科目</label>
        <select data-subject></select>
        <button class="btn" data-new-subject>＋ 新增科目</button>
      </div>
      <div class="form-row" data-exam-row>
        <label>考試名稱</label>
        <input type="text" data-exam-name placeholder="例：八上第二次段考">
        <label>考試日期</label>
        <input type="date" data-exam-date>
      </div>
      <div class="form-group">
        <label data-prompt-label>題目</label>
        <textarea data-prompt rows="3" placeholder="貼上題目文字；也可以上傳圖片後按「AI 辨識」"></textarea>
      </div>
      <div class="form-group">
        <label>圖片（可直接 Ctrl+V 貼上截圖）</label>
        <div class="thumbs" data-thumbs></div>
        <div class="row-actions">
          <input type="file" accept="image/*" multiple hidden data-file>
          <button class="btn small" data-pick>選擇圖片</button>
          <button class="btn small" data-ocr>AI 辨識圖片</button>
          <span class="hint" data-ocr-status></span>
        </div>
      </div>
      <div class="form-group" data-qtype-group>
        <label>題型</label>
        <label class="checkbox"><input type="radio" name="v2qtype" value="choice" checked> 選擇題</label>
        <label class="checkbox"><input type="radio" name="v2qtype" value="fill"> 填充／計算題</label>
      </div>
      <div class="form-group" data-choice-area>
        <label>選項（選一個作為正確答案）</label>
        <label class="checkbox" style="display:block;margin-bottom:6px">
          <input type="checkbox" data-image-options> 選項在圖片裡（只標 A／B／C／D）
        </label>
        <div data-options></div>
        <button class="btn small" data-add-option>＋ 新增選項</button>
      </div>
      <div class="form-group" data-fill-area hidden>
        <label data-correct-label>正確答案</label>
        <input type="text" data-correct placeholder="例：3/4">
      </div>
      <div class="form-group">
        <label data-mine-label>我的答案</label>
        <input type="text" data-mine placeholder="可留空">
      </div>
      <div class="form-group" data-causes-group>
        <label>錯的原因（可多選）</label>
        <div class="check-list" data-causes></div>
        <button class="btn small" data-new-cause>＋ 新增錯因</button>
      </div>
      <div class="form-group">
        <label>標籤（可多選）</label>
        <div class="check-list" data-tags></div>
        <button class="btn small" data-new-tag>＋ 新增標籤</button>
      </div>
      <div class="form-group">
        <label class="checkbox"><input type="checkbox" data-important> 標記為重要</label>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn" data-cancel>取消</button>
      <button class="btn primary" data-save>儲存</button>
    </div>`;

  const m = core.ui.modal(el);
  const $ = sel => el.querySelector(sel);
  const $$ = sel => [...el.querySelectorAll(sel)];

  // ---- 科目 / 錯因 / 標籤下拉與勾選 ----
  const renderSubjects = (selected) => {
    $('[data-subject]').innerHTML = '<option value="">（選一個）</option>' +
      (data.subjects || []).map(s => `<option value="${esc(s.id)}" ${s.id === selected ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  };
  const firstSubject = data.subjects?.[0]?.id || '';
  renderSubjects(existing?.subject_id || firstSubject);

  const renderCauses = (selected = []) => {
    $('[data-causes]').innerHTML = (data.error_causes || []).map(c =>
      `<label class="checkbox"><input type="checkbox" value="${esc(c.id)}" ${selected.includes(c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('')
      || '<p class="hint">還沒有錯因，可按「＋ 新增錯因」。</p>';
  };
  const renderTags = (selected = []) => {
    $('[data-tags]').innerHTML = (data.tags || []).map(t =>
      `<label class="checkbox"><input type="checkbox" value="${esc(t.id)}" ${selected.includes(t.id) ? 'checked' : ''}> ${esc(t.name)}</label>`).join('')
      || '<p class="hint">還沒有標籤。</p>';
  };
  renderCauses(existing?.error_cause_ids || []);
  renderTags(existing?.tag_ids || []);

  $('[data-new-subject]').onclick = async () => {
    const name = await core.ui.prompt('新科目名稱：');
    if (name === null || !name.trim()) return;
    const d = await core.data.addSubject(name.trim());
    renderSubjects(d.subjects[d.subjects.length - 1].id);
  };
  $('[data-new-cause]').onclick = async () => {
    const name = await core.ui.prompt('錯因名稱（例：粗心）：');
    if (name === null || !name.trim()) return;
    const d = await core.data.addCause(name.trim());
    renderCauses([...selectedCauses(), d.error_causes[d.error_causes.length - 1].id]);
  };
  $('[data-new-tag]').onclick = async () => {
    const name = await core.ui.prompt('標籤名稱：');
    if (name === null || !name.trim()) return;
    const d = await core.data.addTag(name.trim());
    renderTags([...selectedTags(), d.tags[d.tags.length - 1].id]);
  };
  const selectedCauses = () => $$('[data-causes] input:checked').map(i => i.value);
  const selectedTags = () => $$('[data-tags] input:checked').map(i => i.value);

  // ---- 類型切換 ----
  const kind = () => el.querySelector('input[name="v2qkind"]:checked')?.value === 'note' ? 'note' : 'wrong';
  const qtype = () => el.querySelector('input[name="v2qtype"]:checked')?.value === 'fill' ? 'fill' : 'choice';
  const applyKind = () => {
    const isNote = kind() === 'note';
    $('[data-exam-row]').hidden = isNote;
    $('[data-qtype-group]').hidden = isNote;
    $('[data-causes-group]').hidden = isNote;
    $('[data-prompt-label]').textContent = isNote ? '主題／內容' : '題目';
    $('[data-kind-hint]').textContent = isNote ? '知識筆記：學到的新東西（成語、公式、觀念）' : '錯題：考試答錯、要重做的題目';
    $('[data-correct-label]').textContent = isNote ? '解釋／意思' : '正確答案';
    $('[data-mine-label]').textContent = isNote ? '例句／補充' : '我的答案';
    $('[data-title]').textContent = editingId ? '編輯記事' : (isNote ? '新增知識筆記' : '新增錯題');
    applyQtype();
  };
  const applyQtype = () => {
    const isNote = kind() === 'note';
    const isChoice = !isNote && qtype() === 'choice';
    $('[data-choice-area]').hidden = !isChoice;
    $('[data-fill-area]').hidden = !isNote && !isChoice;
  };
  $$('input[name="v2qkind"]').forEach(r => r.onchange = applyKind);
  $$('input[name="v2qtype"]').forEach(r => r.onchange = applyQtype);
  if (existing?.kind === 'note') { el.querySelector('input[name="v2qkind"][value="note"]').checked = true; }
  else if (existing?.qtype?.type === 'fill') { el.querySelector('input[name="v2qtype"][value="fill"]').checked = true; }
  applyKind();

  // ---- 選項列 ----
  const renderOptions = (options = ['', '', '', ''], answerIndex = 0) => {
    $('[data-options]').innerHTML = options.map((o, i) => `
      <div class="option-row">
        <label class="radio-inline"><input type="radio" name="v2answer" value="${i}" ${i === answerIndex ? 'checked' : ''}></label>
        <input type="text" class="option-input" value="${esc(o)}" placeholder="選項 ${String.fromCharCode(65 + i)}">
        <button class="btn small danger" data-del-option>✕</button>
      </div>`).join('');
    $$('[data-del-option]').forEach((btn, i) => btn.onclick = () => {
      const rows = $$('[data-options] .option-input');
      if (rows.length <= 2) { core.ui.toast('至少要兩個選項'); return; }
      const values = rows.map(r => r.value);
      values.splice(i, 1);
      const checked = el.querySelector('input[name="v2answer"]:checked')?.value;
      const nextIndex = parseInt(checked, 10) > i ? parseInt(checked, 10) - 1 : (parseInt(checked, 10) === i ? 0 : parseInt(checked, 10) || 0);
      renderOptions(values, Math.max(0, nextIndex));
    });
  };
  $('[data-add-option]').onclick = () => {
    const rows = $$('[data-options] .option-input');
    renderOptions([...rows.map(r => r.value), ''], parseInt(el.querySelector('input[name="v2answer"]:checked')?.value || 0, 10));
  };
  $('[data-image-options]').onchange = e => {
    if (e.target.checked) renderOptions(['', '', '', ''], 0);
  };

  if (existing && !kindIsNote(existing) && existing.qtype?.type === 'choice') {
    const opts = existing.qtype.options || ['', '', '', ''];
    const imgOpt = opts.every(o => !String(o || '').trim());
    $('[data-image-options]').checked = imgOpt;
    renderOptions(imgOpt ? ['', '', '', ''] : opts, existing.qtype.answer_index || 0);
  } else {
    renderOptions();
  }

  function kindIsNote(q) { return q.kind === 'note'; }

  // ---- 圖片 ----
  const renderThumbs = () => {
    $('[data-thumbs]').innerHTML = pendingImages.map((img, i) => `
      <span class="thumb-wrap">
        <img src="${esc(img)}" class="thumb" data-view="${i}">
        <button class="thumb-remove" data-rm="${i}" title="移除">✕</button>
      </span>`).join('') || '<p class="hint">尚未加入圖片</p>';
    $$('[data-rm]').forEach(b => b.onclick = () => { pendingImages.splice(parseInt(b.dataset.rm, 10), 1); renderThumbs(); });
    $$('img[data-view]').forEach(img => img.onclick = () => showImage(core, img.src));
  };
  renderThumbs();

  const addImages = async files => {
    for (const f of files) {
      const raw = await readFileAsDataURL(f);
      pendingImages.push(await compressImage(raw));
    }
    renderThumbs();
  };
  $('[data-pick]').onclick = () => $('[data-file]').click();
  $('[data-file]').onchange = e => { addImages([...e.target.files]); e.target.value = ''; };

  const pasteHandler = e => {
    const items = [...(e.clipboardData?.items || [])].filter(i => i.type.startsWith('image/'));
    if (!items.length) return;
    e.preventDefault();
    Promise.all(items.map(i => readFileAsDataURL(i.getAsFile()))).then(async urls => {
      for (const u of urls) pendingImages.push(await compressImage(u));
      renderThumbs();
      core.ui.toast('已貼上圖片');
    });
  };
  document.addEventListener('paste', pasteHandler);

  // ---- OCR ----
  $('[data-ocr]').onclick = async () => {
    if (!pendingImages.length) { core.ui.toast('請先加入圖片'); return; }
    const status = $('[data-ocr-status]');
    $('[data-ocr]').disabled = true;
    status.textContent = 'AI 辨識中…';
    try {
      let merged = { prompt: '', options: null, answer: '' };
      for (const img of pendingImages) {
        const res = await core.data.ocr(img);
        const j = res.json || {};
        if (j.prompt) merged.prompt += (merged.prompt ? '\n' : '') + j.prompt;
        if (Array.isArray(j.options) && j.options.length) merged.options = j.options;
        if (j.answer) merged.answer = j.answer;
      }
      if (merged.prompt) {
        const ta = $('[data-prompt]');
        ta.value = ta.value ? ta.value + '\n' + merged.prompt : merged.prompt;
      }
      if (merged.options?.length) {
        el.querySelector('input[name="v2qkind"][value="wrong"]').checked = true;
        el.querySelector('input[name="v2qtype"][value="choice"]').checked = true;
        applyKind();
        $('[data-image-options]').checked = false;
        renderOptions(merged.options, 0);
        if (merged.answer) {
          const letter = merged.answer.trim().toUpperCase()[0];
          if (letter >= 'A' && letter <= 'Z') {
            const idx = letter.charCodeAt(0) - 65;
            const radio = el.querySelector(`input[name="v2answer"][value="${idx}"]`);
            if (radio) radio.checked = true;
            else $('[data-correct]') && ($('[data-correct]').value = merged.answer);
          } else if ($('[data-correct]')) $('[data-correct]').value = merged.answer;
        }
      } else if (merged.answer && $('[data-correct]')) {
        $('[data-correct]').value = merged.answer;
      }
      status.textContent = '';
    } catch (e) {
      status.textContent = '';
      core.ui.toast('OCR 失敗：請確認已設定 OCR 供應商與模型');
    } finally {
      $('[data-ocr]').disabled = false;
    }
  };

  // ---- 儲存 ----
  $('[data-cancel]').onclick = () => { document.removeEventListener('paste', pasteHandler); m.close(); };
  const prevClose = m.close;
  m.close = () => { document.removeEventListener('paste', pasteHandler); prevClose(); };

  $('[data-save]').onclick = async () => {
    const data = core.state.data;
    if (!data.subjects?.length) { core.ui.toast('請先新增一個科目'); return; }
    const isNote = kind() === 'note';
    const promptText = $('[data-prompt]').value.trim();
    if (!promptText) { core.ui.toast(isNote ? '請填「主題／內容」' : '請填題目'); return; }

    const isChoice = !isNote && qtype() === 'choice';
    const imageOptions = isChoice && $('[data-image-options]').checked;
    const inputs = $$('[data-options] .option-input');
    const nonEmpty = inputs.map((r, i) => ({ text: r.value.trim(), originalIndex: i })).filter(r => r.text);
    const checkedOpt = el.querySelector('input[name="v2answer"]:checked');
    const rawIndex = checkedOpt ? parseInt(checkedOpt.value, 10) : -1;
    const answerIndex = imageOptions
      ? rawIndex
      : (checkedOpt ? nonEmpty.findIndex(r => r.originalIndex === rawIndex) : -1);

    if (isChoice && !imageOptions && nonEmpty.length < 2) { core.ui.toast('選擇題至少要兩個選項'); return; }
    if (isChoice && !imageOptions && (answerIndex < 0 || answerIndex >= nonEmpty.length)) { core.ui.toast('請選一個正確答案'); return; }
    if (isChoice && imageOptions && (answerIndex < 0 || answerIndex > 3)) { core.ui.toast('請選一個正確答案（A～D）'); return; }

    const q = {
      id: editingId || '',
      subject_id: $('[data-subject]').value,
      kind: isNote ? 'note' : 'wrong',
      exam_name: isNote ? '' : $('[data-exam-name]').value.trim(),
      exam_date: isNote ? null : ($('[data-exam-date]').value || null),
      prompt: promptText,
      images: [...pendingImages],
      ocr_text: null,
      qtype: isChoice
        ? { type: 'choice', options: imageOptions ? ['', '', '', ''] : nonEmpty.map(r => r.text), answer_index: answerIndex }
        : { type: 'fill_in' },
      correct_answer: isNote
        ? $('[data-correct]')?.value.trim() || ''
        : (isChoice
          ? (imageOptions ? String.fromCharCode(65 + answerIndex) : (nonEmpty.find(r => r.originalIndex === answerIndex)?.text || ''))
          : $('[data-correct]').value.trim()),
      my_answer: $('[data-mine]').value.trim(),
      error_cause_ids: isNote ? [] : selectedCauses(),
      important: $('[data-important]').checked,
      tag_ids: selectedTags(),
      wrong_count: existing?.wrong_count ?? 0,
      correct_streak: existing?.correct_streak ?? 0,
      retired: existing?.retired ?? false,
      created_at: '',
      updated_at: '',
    };
    if (isNote) {
      // 筆記也用 correct_answer 放「解釋」，跟 v1 一致
      q.correct_answer = $('[data-correct]')?.value.trim() || q.correct_answer;
    }

    try {
      if (editingId) await core.data.updateQuestion(q);
      else await core.data.addQuestion(q);
      document.removeEventListener('paste', pasteHandler);
      m.close();
      core.ui.toast(editingId ? '已更新' : '已新增記事');
    } catch (e) {
      core.ui.toast('儲存失敗：' + e);
    }
  };
}

export function unmountGlobal() {
  if (unmountHook) unmountHook();
}
