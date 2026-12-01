// v2 啟動流程：載資料 → 載插件（它們註冊一切）→ 內建設定頁 → 渲染殼。

import { core } from './core.js';
import { loadPlugins } from './loader.js';
import { registerSettings } from './settings.js';
import { registerMarketplace } from './marketplace.js';

async function boot() {
  let loadError = null;
  try {
    await core.load();
  } catch (e) {
    loadError = e;
    core.state.data = { subjects: [], questions: [], error_causes: [], tags: [], diary_entries: [], profile: {} };
  }

  registerSettings(core);
  registerMarketplace(core);
  await loadPlugins(core);
  core.renderShell();
  core.hooks.emit('app.ready');

  const root = document.getElementById('view-root');
  if (loadError && !window.__V2_MOCK__) {
    root.innerHTML = `
      <div class="card"><div class="card-body">
        <p>載入資料失敗：${String(loadError)}</p>
        <p class="hint">請用 Tauri 執行，或用瀏覽器預覽（會載入假資料）。</p>
      </div></div>`;
  }
}

boot();
