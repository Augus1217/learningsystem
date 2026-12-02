// v2 核心：殼的 API。功能全部來自插件（見 plugins/），核心只有資料與服務。

const isTauri = () => typeof window !== 'undefined' && !!window.__TAURI__;

export async function invoke(cmd, args = {}) {
  if (typeof window !== 'undefined' && window.__V2_MOCK__) {
    return window.__V2_MOCK__.invoke(cmd, args);
  }
  if (!isTauri()) throw new Error('此環境沒有後端：請用瀏覽器預覽或 Tauri 執行。');
  return window.__TAURI__.core.invoke(cmd, args);
}

// ---------- 工具 ----------

export const esc = (v) => String(v ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');

export function localDateStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function uuid() {
  return (crypto.randomUUID && crypto.randomUUID()) ||
    'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

// ---------- 事件 ----------

const listeners = new Map();

function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event)?.delete(fn);
}
function emit(event, payload) {
  (listeners.get(event) || []).forEach(fn => {
    try { fn(payload); } catch (e) { console.error(`[hook ${event}]`, e); }
  });
}

// ---------- 狀態 ----------

const state = { data: null, ai: null, view: '', booted: false };

// ---------- 資料 API（唯一允許改核心資料的入口） ----------

async function load() {
  state.data = await invoke('get_data');
  try {
    state.ai = await invoke('get_ai_settings');
  } catch {
    state.ai = { providers: [], task_config: {} };
  }
  state.booted = true;
}

async function saveAll() {
  await invoke('save_data', { data: state.data });
  emit('data.saved');
}

async function mutate(cmd, args) {
  const d = await invoke(cmd, args);
  state.data = d;
  emit('data.changed', { cmd });
  return d;
}

/** 更新 profile（ exams 插件用）：改 state 後整包存檔 */
async function saveProfile(patch) {
  state.data.profile = { ...(state.data.profile || {}), ...patch };
  await saveAll();
  emit('profile.changed');
  return state.data.profile;
}

const data = {
  load, saveAll, mutate, saveProfile,
  addQuestion: q => mutate('add_question', { q }),
  updateQuestion: q => mutate('update_question', { q }),
  deleteQuestion: id => mutate('delete_question', { id }),
  addSubject: name => mutate('add_subject', { name }),
  updateSubject: (id, name) => mutate('update_subject', { id, name }),
  deleteSubject: id => mutate('delete_subject', { id }),
  addCause: name => mutate('add_error_cause', { name }),
  addTag: (name, parentId = null) => mutate('add_tag', { name, parentId }),
  async getAi() {
    if (!state.ai) state.ai = await invoke('get_ai_settings');
    return state.ai;
  },
  async saveAi(settings) {
    await invoke('save_ai_settings', { settings });
    state.ai = settings;
    emit('ai.changed');
  },
  ocr: image => invoke('ocr_image', { settings: state.ai, image }),
  grade: ({ question, correct, mine, images }) =>
    invoke('grade_answer', { settings: state.ai, question, correct, mine, images }),
  storageInfo: () => invoke('storage_info'),
  exportTo: path => invoke('export_data_with_plugins', { path, plugins: exportPluginStorage() }),
  importFrom: path => invoke('import_data', { path }),
  pickSave: () => invoke('pick_save_json'),
  pickOpen: () => invoke('pick_open_json'),
  previewImport: path => invoke('preview_import', { path }),
  readTextFile: path => invoke('read_text_file', { path }),
  listOllamaModels: baseUrl => invoke('list_ollama_models', { baseUrl }),
};

// ---------- 註冊機制 ----------

const contentAppliers = new Map();

const registry = {
  nav: [],
  views: new Map(),
  slots: new Map(),
  settingsSections: [],
  modes: new Map(),
};

/** 檢查插件宣告的權限（M1：揭露制，全部放行；M2 加對話框） */
function checkPermissions(pluginId, permissions) {
  void pluginId; void permissions;
  return true;
}

const register = {
  nav(def) { registry.nav.push(def); },
  view(id, def) { registry.views.set(id, def); },
  slot(name, def) {
    if (!registry.slots.has(name)) registry.slots.set(name, []);
    registry.slots.get(name).push(def);
  },
  settingsSection(def) { registry.settingsSections.push(def); },
  mode(id, def) { registry.modes.set(id, def); },
};

function registerContentApplier(applies, fn) {
  contentAppliers.set(applies, fn);
}

async function applyContentPack(pack) {
  const fn = contentAppliers.get(pack?.applies);
  if (!fn) throw new Error(`沒有插件能套用「${pack?.applies || '未知'}」內容包`);
  return fn(pack);
}

// ---------- 儲存（每插件自己的空間） ----------

function exportPluginStorage() {
  const out = {};
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('ls2:') && !k.startsWith('ls2-mock-')) keys.push(k);
  }
  keys.forEach(k => { out[k] = localStorage.getItem(k); });
  return out;
}

function importPluginStorage(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('ls2:') && !k.startsWith('ls2-mock-')) keys.push(k);
  }
  keys.forEach(k => localStorage.removeItem(k));
  Object.entries(obj).forEach(([k, v]) => {
    if (k.startsWith('ls2:') && !k.startsWith('ls2-mock-') && typeof v === 'string') {
      localStorage.setItem(k, v);
    }
  });
}

function storage(pluginId) {
  const key = k => `ls2:${pluginId}:${k}`;
  return {
    get(k, fallback = null) {
      try {
        const v = localStorage.getItem(key(k));
        return v == null ? fallback : JSON.parse(v);
      } catch { return fallback; }
    },
    set(k, value) { localStorage.setItem(key(k), JSON.stringify(value)); },
    remove(k) { localStorage.removeItem(key(k)); },
  };
}

// ---------- UI 原語 ----------

const ui = (() => {
  function host() {
    const h = document.getElementById('modal-host');
    if (!h) throw new Error('殼還沒準備好');
    h.hidden = false;
    return h;
  }
  function modal(el, opts = {}) {
    const h = host();
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    el.classList.add('modal');
    if (opts.small) el.classList.add('small');
    wrap.appendChild(el);
    h.appendChild(wrap);
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      wrap.remove();
      if (!h.childElementCount) h.hidden = true;
      opts.onClose?.();
    };
    if (!opts.persistent) {
      wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
      const onKey = e => {
        if (e.key === 'Escape') { document.removeEventListener('keydown', onKey); close(); }
      };
      document.addEventListener('keydown', onKey);
    }
    return { el, close };
  }

  function confirm(message, { okText = '確定', danger = false } = {}) {
    return new Promise(resolve => {
      let settled = false;
      const finish = v => { if (settled) return; settled = true; resolve(v); };
      const el = document.createElement('div');
      el.innerHTML = `
        <div class="modal-body"><p>${esc(message)}</p></div>
        <div class="modal-footer">
          <button class="btn" data-cancel>取消</button>
          <button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(okText)}</button>
        </div>`;
      const m = modal(el, { small: true, onClose: () => finish(false) });
      el.querySelector('[data-cancel]').onclick = () => m.close();
      el.querySelector('[data-ok]').onclick = () => { finish(true); m.close(); };
    });
  }

  function prompt_(message, value = '') {
    return new Promise(resolve => {
      let settled = false;
      const finish = v => { if (settled) return; settled = true; resolve(v); };
      const el = document.createElement('div');
      el.innerHTML = `
        <div class="modal-body">
          <p>${esc(message)}</p>
          <input type="text" class="prompt-input" value="${esc(value)}">
        </div>
        <div class="modal-footer">
          <button class="btn" data-cancel>取消</button>
          <button class="btn primary" data-ok>確定</button>
        </div>`;
      const m = modal(el, { small: true, onClose: () => finish(null) });
      const input = el.querySelector('.prompt-input');
      input.focus(); input.select();
      const ok = () => { const v = input.value; finish(v); m.close(); };
      el.querySelector('[data-ok]').onclick = ok;
      input.onkeydown = e => { if (e.key === 'Enter') ok(); };
    });
  }

  let toastTimer = null;
  function toast(msg) {
    const h = document.getElementById('toast-host');
    let el = h.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      h.appendChild(el);
    }
    el.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.remove(), 2600);
  }

  return { modal, confirm, prompt: prompt_, toast };
})();

// ---------- 殼 ----------

function switchView(view) {
  const prev = registry.views.get(state.view);
  if (prev?.unmount) { try { prev.unmount(); } catch (e) { console.error(e); } }
  state.view = view;
  core.storage('shell').set('lastView', view);
  document.querySelectorAll('#nav-items .nav-item, #nav-footer .nav-item').forEach(b =>
    b.classList.toggle('active', b.dataset.view === view));
  const topbar = document.getElementById('slot-topbar');
  if (topbar) topbar.hidden = view === 'today';
  const root = document.getElementById('view-root');
  if (root) { root.scrollTop = 0; root.innerHTML = ''; }
  const def = registry.views.get(view);
  if (def?.mount) def.mount(root);
  else root.innerHTML = '<p class="empty">這個畫面不存在。</p>';
}

/// 全頁模式：插件註冊後，其他插件可用 core.startMode('review') 啟動。
function startMode(id, opts = {}) {
  const def = registry.modes.get(id);
  if (!def) return false;
  const host = document.getElementById('modal-host');
  if (!host) return false;
  host.hidden = false;
  const wrap = document.createElement('div');
  wrap.className = 'mode-backdrop';
  host.appendChild(wrap);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try { def.stop?.(); } catch (e) { console.error(e); }
    wrap.remove();
    if (!host.childElementCount) host.hidden = true;
  };
  try {
    def.start(wrap, opts, close);
  } catch (e) {
    console.error(`模式 ${id} 啟動失敗`, e);
    close();
    return false;
  }
  return true;
}

function renderShell() {
  const navBox = document.getElementById('nav-items');
  const footBox = document.getElementById('nav-footer');
  const items = [...registry.nav].sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
  const itemHtml = n => `
    <button class="nav-item" data-view="${esc(n.view)}">${n.icon || ''}<span>${esc(n.label)}</span></button>
  `;
  navBox.innerHTML = items.filter(n => (n.order ?? 50) < 100).map(itemHtml).join('');
  footBox.innerHTML = items.filter(n => (n.order ?? 50) >= 100).map(itemHtml).join('');
  document.querySelectorAll('#nav-items .nav-item, #nav-footer .nav-item').forEach(btn => {
    btn.onclick = () => switchView(btn.dataset.view);
  });

  for (const [name, defs] of registry.slots) {
    const host = document.getElementById(`slot-${name}`);
    if (!host) continue;
    host.innerHTML = '';
    defs.forEach(d => {
      const el = document.createElement('div');
      el.className = `slot-${name}`;
      host.appendChild(el);
      d.mount(el);
    });
  }

  switchView(registry.views.has('today') ? 'today' : (items[0]?.view || ''));
}

// ---------- 組裝 ----------

export const core = {
  version: '2.0.0-m1',
  state,
  invoke,
  hooks: { on, emit },
  data,
  ui,
  storage,
  exportPluginStorage,
  importPluginStorage,
  registry,
  register,
  registerMode: register.mode,
  startMode,
  registerContentApplier,
  applyContentPack,
  registerNav: register.nav,
  registerView: register.view,
  registerSlot: register.slot,
  registerSettingsSection: register.settingsSection,
  plugins: new Map(),        // id -> { manifest }
  enabledFor(id) { return core.storage('plugins').get(`enabled:${id}`, true); },
  setEnabled(id, on) { core.storage('plugins').set(`enabled:${id}`, on); },
  load,
  renderShell,
  switchView,
  checkPermissions,
};
