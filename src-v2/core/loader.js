// 插件載入器。M1 載入出廠插件；M2 加本地資料夾載入與權限對話框。

const BUILTIN_ORDER = ['exams', 'subjects', 'notebook', 'progress', 'review', 'calendar'];

export async function loadPlugins(core) {
  const loaded = [];
  for (const id of BUILTIN_ORDER) {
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
