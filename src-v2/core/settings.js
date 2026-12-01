// 內建設定頁：AI 供應商與任務指派、資料位置與搬遷（屬於核心基建）。
// 各插件的設定區塊（個人資料、科目）由插件自己註冊。

import { esc } from './core.js';

const AI_TASKS = [
  { label: '圖片 OCR', pid: 'ocr_provider_id', model: 'ocr_model' },
  { label: '答案比對', pid: 'grade_provider_id', model: 'grade_model' },
];

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.1-flash-lite', 'gemma-4-31b-it'];
const NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const NVIDIA_MODELS = ['z-ai/glm-5.3-flash'];

export function registerSettings(core) {
  core.registerView('settings', { mount: root => renderSettings(root, core) });
  core.registerNav({
    id: 'settings', view: 'settings', label: '設定', order: 100,
    icon: '<svg class="nav-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  });
}

function sectionCard(title, bodyHtml, actionsHtml = '') {
  return `
    <div class="card settings-section">
      <div class="card-top"><h3>${esc(title)}</h3><span class="card-actions">${actionsHtml}</span></div>
      <div class="card-body">${bodyHtml}</div>
    </div>`;
}

async function renderSettings(root, core) {
  const s = core.state.ai || { providers: [], task_config: {} };
  const providers = s.providers || [];

  const pluginSections = [...core.registry.settingsSections]
    .sort((a, b) => (a.order ?? 50) - (b.order ?? 50));

  root.innerHTML = `
    <header class="view-header"><h1>設定</h1></header>
    <div id="settings-sections"></div>
    <div id="settings-core"></div>`;

  const box = root.querySelector('#settings-sections');
  for (const sec of pluginSections) {
    const card = document.createElement('div');
    card.innerHTML = sectionCard(sec.title, '<div class="sec-mount"></div>');
    const mountEl = card.querySelector('.sec-mount');
    box.appendChild(card.firstElementChild);
    try { sec.mount(mountEl, core); } catch (e) { console.error(`設定區塊 ${sec.title}`, e); }
  }

  // ---------- 插件管理 ----------
  const aiBox = root.querySelector('#settings-core');
  const plugins = [...core.plugins.entries()]
    .map(([id, info]) => ({ id, ...info.manifest, enabled: info.enabled, error: info.error }))
    .sort((a, b) => (Number(!!b.builtin) - Number(!!a.builtin))
      || String(a.label || a.id).localeCompare(String(b.label || b.id)));

  const pluginCard = document.createElement('div');
  pluginCard.innerHTML = sectionCard(
    '插件',
    `
      <p class="hint">所有畫面都是插件；停用後側邊欄或設定區塊會消失。重新載入後生效。</p>
      ${plugins.map(p => `
        <div class="plugin-row">
          <div>
            <b>${esc(p.label || p.id)}</b>
            <span class="badge">${p.builtin ? '內建' : '第三方'}</span>
            <span class="badge">v${esc(p.version || '?')}</span>
            ${p.error ? '<span class="badge warn">載入失敗</span>' : ''}
            <div class="meta">${esc((p.permissions || []).join(' · ') || '無權限')}</div>
          </div>
          <label class="checkbox">
            <input type="checkbox" data-plugin-toggle="${esc(p.id)}" ${p.enabled ? 'checked' : ''}> 啟用
          </label>
        </div>`).join('')}
    `,
  );
  aiBox.appendChild(pluginCard.firstElementChild);
  aiBox.querySelectorAll('[data-plugin-toggle]').forEach(cb => {
    cb.onchange = () => {
      core.setEnabled(cb.dataset.pluginToggle, cb.checked);
      core.ui.toast('重新載入後生效…');
      setTimeout(() => location.reload(), 600);
    };
  });

  // ---------- AI ----------
  const aiCard = document.createElement('div');
  aiCard.innerHTML = sectionCard(
    'AI 供應商',
    `
      ${providers.map((p, i) => {
        const keyCount = (p.api_keys || []).filter(k => k && k.trim()).length;
        const isOllama = /11434|ollama/i.test(p.base_url + ' ' + p.name);
        return `
        <div class="provider-row" data-provider="${i}">
          <div>
            <b>${esc(p.name)}</b>
            ${keyCount ? `<span class="chip key">${keyCount} 把 Key</span>` : ''}
            <div class="meta">${esc(p.base_url)}</div>
            <div class="meta">模型：${esc((p.models || []).join(', ') || '(未設定)')}</div>
          </div>
          <div class="row-actions">
            ${isOllama ? `<button class="btn small" data-detect="${i}">偵測模型</button>` : ''}
            <button class="btn small danger" data-remove="${i}">刪除</button>
          </div>
        </div>`;
      }).join('') || '<p class="hint">還沒有供應商。可用下面的快速設定。</p>'}
      <div class="row-actions">
        <button class="btn small" id="ai-quick-ollama">一鍵設定本地 Ollama</button>
        <button class="btn small" id="ai-gemini">Gemini 免費預設</button>
        <button class="btn small" id="ai-nvidia">NVIDIA NIM 預設</button>
        <button class="btn small" id="ai-add">＋ 新增供應商</button>
      </div>
    `,
    '',
  );
  aiBox.appendChild(aiCard.firstElementChild);

  const aiCard2 = document.createElement('div');
  aiCard2.innerHTML = sectionCard(
    '任務指派',
    `
      <p class="hint">每個 AI 任務可以指定不同的供應商與模型。</p>
      ${AI_TASKS.map(t => {
        const pid = s.task_config?.[t.pid] || '';
        const model = s.task_config?.[t.model] || '';
        const prov = providers.find(p => p.id === pid);
        return `
        <div class="task-assign">
          <label>${esc(t.label)}</label>
          <select data-task-pid="${t.pid}">
            <option value="">（未設定）</option>
            ${providers.map(p => `<option value="${p.id}" ${p.id === pid ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
          </select>
          <select data-task-model="${t.model}" data-for-pid="${t.pid}">
            <option value="">（選擇模型）</option>
            ${(prov?.models || []).map(m => `<option value="${esc(m)}" ${m === model ? 'selected' : ''}>${esc(m)}</option>`).join('')}
          </select>
        </div>`;
      }).join('')}
      <div class="row-actions">
        <button class="btn primary" id="ai-save">儲存 AI 設定</button>
        <span class="hint" id="ai-save-status"></span>
      </div>
    `,
  );
  aiBox.appendChild(aiCard2.firstElementChild);

  // ---------- 資料 ----------
  const dataCard = document.createElement('div');
  dataCard.innerHTML = sectionCard(
    '資料',
    `
      <div class="row-actions">
        <button class="btn" id="data-export">匯出備份</button>
        <button class="btn" id="data-import">匯入還原</button>
        <span id="data-status" class="hint"></span>
      </div>
      <div id="storage-info" class="mt"><p class="hint">載入中…</p></div>
    `,
  );
  aiBox.appendChild(dataCard.firstElementChild);

  bindAI(aiBox, core);
  await bindData(aiBox, core);
}

function bindAI(box, core) {
  const s = core.state.ai;
  const save = async () => { await core.data.saveAi(s); };

  box.querySelector('#ai-quick-ollama')?.addEventListener('click', async () => {
    if ((s.providers || []).length &&
        !(await core.ui.confirm('這會覆蓋目前的供應商與任務指派設定，確定？', { danger: true }))) return;
    let models = ['qwen3.5:0.8b', 'qwen3.5:2b', 'qwen3.5:4b', 'qwen3.5:9b'];
    try {
      models = await core.data.listOllamaModels('http://localhost:11434/v1');
    } catch (e) { console.warn('偵測 Ollama 模型失敗', e); }
    const id = crypto.randomUUID();
    const def = models.includes('qwen3.5:9b') ? 'qwen3.5:9b' : (models[0] || 'qwen3.5:9b');
    s.providers = [{ id, name: '本地 Ollama', base_url: 'http://localhost:11434/v1', api_key: null, api_keys: [], models }];
    s.task_config = {
      ocr_provider_id: id, ocr_model: def,
      grade_provider_id: id, grade_model: def,
    };
    await save();
    core.ui.toast('已設定本地 Ollama');
    core.switchView('settings');
  });

  const addProviderPreset = async (name, baseUrl, models, askKeys) => {
    const keysRaw = askKeys ? await core.ui.prompt(`${name} API keys（多把用逗號分隔，可留空）`) : '';
    if (keysRaw === null) return;
    const keys = keysRaw.split(/[,\n]/).map(t => t.trim()).filter(Boolean);
    let p = s.providers.find(x => x.base_url === baseUrl);
    if (!p) {
      p = { id: crypto.randomUUID(), name, base_url: baseUrl, api_key: null, api_keys: [], models: [...models] };
      s.providers.push(p);
    }
    if (keys.length) p.api_keys = keys;
    if (!s.task_config) s.task_config = {};
    s.task_config.ocr_provider_id = p.id;
    s.task_config.ocr_model = p.models[0] || '';
    s.task_config.grade_provider_id = p.id;
    s.task_config.grade_model = p.models[0] || '';
    await save();
    core.ui.toast(`已設定 ${name}`);
    core.switchView('settings');
  };

  box.querySelector('#ai-gemini')?.addEventListener('click', () =>
    addProviderPreset('Google Gemini（免費額度）', GEMINI_BASE_URL, GEMINI_MODELS, true));
  box.querySelector('#ai-nvidia')?.addEventListener('click', () =>
    addProviderPreset('NVIDIA NIM — GLM 5.3 Flash', NVIDIA_BASE_URL, NVIDIA_MODELS, true));

  box.querySelector('#ai-add')?.addEventListener('click', async () => {
    const name = await core.ui.prompt('供應商名稱（例：OpenAI）');
    if (!name) return;
    const baseUrl = await core.ui.prompt('Base URL（例：https://api.openai.com/v1）');
    if (!baseUrl) return;
    const modelsRaw = await core.ui.prompt('模型清單，用「,」分隔');
    const models = (modelsRaw || '').split(',').map(t => t.trim()).filter(Boolean);
    const keysRaw = await core.ui.prompt('API keys（多把用逗號分隔，本地可留空）');
    const api_keys = (keysRaw || '').split(/[,\n]/).map(t => t.trim()).filter(Boolean);
    s.providers.push({ id: crypto.randomUUID(), name, base_url: baseUrl.trim(), api_key: null, api_keys, models });
    await save();
    core.switchView('settings');
  });

  box.querySelectorAll('[data-remove]').forEach(btn => btn.addEventListener('click', async () => {
    const i = parseInt(btn.dataset.remove, 10);
    if (!(await core.ui.confirm(`刪除供應商「${s.providers[i]?.name}」？`, { danger: true, okText: '刪除' }))) return;
    const pid = s.providers[i]?.id;
    s.providers.splice(i, 1);
    if (s.task_config) {
      for (const k of Object.keys(s.task_config)) {
        if (k.endsWith('_provider_id') && s.task_config[k] === pid) s.task_config[k] = null;
      }
    }
    await save();
    core.switchView('settings');
  }));

  box.querySelectorAll('[data-detect]').forEach(btn => btn.addEventListener('click', async () => {
    const i = parseInt(btn.dataset.detect, 10);
    const p = s.providers[i];
    btn.disabled = true;
    btn.textContent = '偵測中…';
    try {
      p.models = await core.data.listOllamaModels(p.base_url);
      await save();
      core.switchView('settings');
    } catch (e) {
      core.ui.toast('偵測失敗：' + e);
      btn.disabled = false;
      btn.textContent = '偵測模型';
    }
  }));

  box.querySelectorAll('[data-task-pid]').forEach(sel => sel.addEventListener('change', () => {
    s.task_config = s.task_config || {};
    s.task_config[sel.dataset.taskPid] = sel.value || null;
    const modelSel = box.querySelector(`[data-task-model][data-for-pid="${sel.dataset.taskPid}"]`);
    const prov = (s.providers || []).find(p => p.id === sel.value);
    modelSel.innerHTML = '<option value="">（選擇模型）</option>' +
      (prov?.models || []).map(m => `<option value="${esc(m)}">${esc(m)}</option>`).join('');
    s.task_config[sel.dataset.taskPid.replace('_provider_id', '_model')] = prov?.models?.[0] || null;
  }));

  box.querySelectorAll('[data-task-model]').forEach(sel => sel.addEventListener('change', () => {
    s.task_config = s.task_config || {};
    s.task_config[sel.dataset.taskModel] = sel.value || null;
  }));

  box.querySelector('#ai-save')?.addEventListener('click', async () => {
    const status = box.querySelector('#ai-save-status');
    try {
      await save();
      status.textContent = '已儲存';
      setTimeout(() => { status.textContent = ''; }, 2000);
    } catch (e) {
      status.textContent = '儲存失敗：' + e;
    }
  });
}

async function bindData(card, core) {
  const fmtBytes = n => n < 1024 ? `${n} B`
    : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;

  const renderInfo = async () => {
    const box = card.querySelector('#storage-info');
    try {
      const info = await core.data.storageInfo();
      box.innerHTML = `
        <p class="hint">資料檔：<code>${esc(info.data_path)}</code></p>
        <p class="hint">自動備份：<code>${esc(info.backups_dir)}</code>（目前 ${info.backup_count} 份，最多保留 10 份）</p>
        <p class="meta">記事 ${info.questions} 筆 · 日記 ${info.diary} 筆 · 資料檔 ${fmtBytes(info.data_bytes)}</p>
        ${info.portable ? '<p class="meta">📦 可攜模式：資料存在程式旁邊。</p>' : ''}`;
    } catch (e) {
      box.innerHTML = `<p class="hint">讀取失敗：${esc(e)}</p>`;
    }
  };
  await renderInfo();
  card.querySelector('#btn-refresh-storage')?.addEventListener('click', renderInfo);

  card.querySelector('#data-export')?.addEventListener('click', async () => {
    try {
      const path = await core.data.pickSave();
      if (!path) return;
      await core.data.exportTo(path);
      core.ui.toast('已匯出備份');
    } catch (e) { core.ui.toast('匯出失敗：' + e); }
  });

  card.querySelector('#data-import')?.addEventListener('click', async () => {
    try {
      const path = await core.data.pickOpen();
      if (!path) return;
      const pv = await core.data.previewImport(path);
      const lines = [
        pv.kind === 'backup' ? `備份檔格式：v${pv.format}（程式 ${pv.app_version || '未知'}）` : '舊版備份檔',
        pv.exported_at ? `匯出時間：${pv.exported_at}` : '',
        `錯題 ${pv.questions} 筆 · 日記 ${pv.diary} 筆 · 科目 ${pv.subjects} 個`,
        pv.has_ai_settings ? '含 AI 供應商設定（不含 API Key）' : '不含 AI 設定',
        pv.plugin_count ? `插件資料 ${pv.plugin_count} 項` : '',
        '',
        '匯入會覆蓋目前的資料（覆蓋前自動備份）。確定？',
      ].filter(Boolean);
      if (!(await core.ui.confirm(lines.join('\n'), { okText: '匯入' }))) return;
      const sum = await core.data.importFrom(path);
      await core.data.load();
      core.hooks.emit('data.changed', { cmd: 'import_data' });
      if (sum.plugins) {
        core.importPluginStorage(sum.plugins);
        core.ui.toast('已還原插件資料，重新載入…');
        setTimeout(() => location.reload(), 800);
        return;
      }
      core.switchView('settings');
      core.ui.toast(`匯入完成：錯題 ${sum.questions} 筆`);
    } catch (e) { core.ui.toast('匯入失敗：' + e); }
  });
}
