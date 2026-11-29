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
    if (!core.enabledFor(id)) continue;
    try {
      const mod = await import(`../plugins/${id}/main.js`);
      const m = mod.manifest;
      if (!core.checkPermissions(id, m.permissions)) continue;
      core.plugins.set(id, { manifest: m });
      mod.activate(core);
      loaded.push(id);
    } catch (e) {
      console.error(`插件 ${id} 載入失敗：`, e);
    }
  }
  core.hooks.emit('plugins.loaded', loaded);
}
