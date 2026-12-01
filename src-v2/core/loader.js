// 插件載入器。M1 載入出廠插件；M2 加本地資料夾載入與權限對話框。

// 已安裝插件清單；M3 的 marketplace 會改寫這個檔案。
// fetch 失敗時退回內建清單，確保核心插件一定載得到。
const FALLBACK = ['exams', 'subjects', 'notebook', 'progress', 'review', 'calendar', 'stats'];

async function pluginList() {
  try {
    const res = await fetch(new URL('../plugins/installed.json', import.meta.url));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    return Array.isArray(j.plugins) && j.plugins.length ? j.plugins : FALLBACK;
  } catch (e) {
    console.warn('讀取插件清單失敗，使用內建清單', e);
    return FALLBACK;
  }
}

export async function loadPlugins(core) {
  const loaded = [];
  for (const id of await pluginList()) {
    try {
      const mod = await import(`../plugins/${id}/main.js`);
      const m = mod.manifest;
      const enabled = core.enabledFor(id);
      // 停用的插件也要讀 manifest，設定頁才列得出來、能重新啟用
      core.plugins.set(id, { manifest: m, enabled, error: null });
      if (!enabled) continue;
      if (!core.checkPermissions(id, m.permissions)) continue;
      mod.activate(core);
      loaded.push(id);
    } catch (e) {
      console.error(`插件 ${id} 載入失敗：`, e);
      const prev = core.plugins.get(id);
      if (prev) prev.error = String(e);
      else core.plugins.set(id, { manifest: { id, label: id, version: '?', permissions: [] }, enabled: false, error: String(e) });
    }
  }
  await loadMarketPlugins(core);
  core.hooks.emit('plugins.loaded', loaded);
}

/// 從 localStorage 載入市場安裝的單檔插件（code 存在 ls2:market:<id>）。
async function loadMarketPlugins(core) {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('ls2:market:')) keys.push(k);
  }
  for (const key of keys) {
    const id = key.slice('ls2:market:'.length);
    if (core.plugins.has(id)) continue; // 內建優先
    let rec;
    try { rec = JSON.parse(localStorage.getItem(key)); } catch { continue; }
    if (!rec?.code || !rec?.manifest) continue;

    const enabled = core.enabledFor(id);
    core.plugins.set(id, { manifest: rec.manifest, enabled, error: null, market: true });
    if (!enabled) continue;

    try {
      const url = URL.createObjectURL(new Blob([rec.code], { type: 'text/javascript' }));
      const mod = await import(url);
      URL.revokeObjectURL(url);
      const m = mod.manifest || rec.manifest;
      core.plugins.set(id, { manifest: m, enabled, error: null, market: true });
      if (!core.checkPermissions(id, m.permissions)) continue;
      mod.activate(core);
    } catch (e) {
      console.error(`市場插件 ${id} 載入失敗：`, e);
      const prev = core.plugins.get(id);
      if (prev) prev.error = String(e);
    }
  }
}
