// 插件頁：已安裝清單＋瀏覽 registry＋一鍵安裝。
// 市場插件是單檔 ES module，安裝後存在 localStorage（ls2:market:<id>），
// 由 loader 用 blob module 載入；可停用／移除。

import { esc } from './core.js';

const ICON = '<svg class="nav-icon" viewBox="0 0 24 24"><path d="M10 3h4v4a2 2 0 1 0 4 0V3h3v7h-4a2 2 0 1 0 0 4h4v7h-7v-4a2 2 0 1 0-4 0v4H3v-7h4a2 2 0 1 0 0-4H3V3h7z"/></svg>';

export function registerMarketplace(core) {
  core.registerNav({ id: 'plugins', label: '插件', icon: ICON, view: 'plugins', order: 90 });
  core.registerView('plugins', { mount: root => render(root, core) });
}

const GITHUB_REGISTRY = 'https://raw.githubusercontent.com/Augus1217/learningsystem-plugins/main/registry.json';

function localRegistryUrl() {
  return new URL('./marketplace/registry.json', document.baseURI).href;
}

function defaultRegistryUrl() {
  return GITHUB_REGISTRY;
}

async function render(root, core) {
  const installed = [...core.plugins.entries()]
    .map(([id, info]) => ({
      id,
      ...info.manifest,
      enabled: info.enabled,
      error: info.error,
      market: !!info.market,
    }))
    .sort((a, b) => (Number(!!b.builtin) - Number(!!a.builtin))
      || String(a.label || a.id).localeCompare(String(b.label || b.id)));

  const registryUrl = core.storage('market').get('registry', defaultRegistryUrl());

  root.innerHTML = `
    <header class="view-header">
      <h1>插件</h1>
      <span class="hint">所有畫面都是插件；可以停用、移除，或從 registry 安裝新的。</span>
    </header>

    <div class="card">
      <div class="card-top"><h3>已安裝</h3></div>
      <div class="card-body">
        ${installed.map(p => pluginRow(p)).join('') || '<p class="hint">沒有插件。</p>'}
      </div>
    </div>

    <div class="card">
      <div class="card-top"><h3>瀏覽插件</h3></div>
      <div class="card-body">
        <div class="market-registry">
          <input type="text" data-registry value="${esc(registryUrl)}" placeholder="registry.json URL">
          <button class="btn" data-refresh>重新整理</button>
        </div>
        <p class="hint">預設讀 GitHub registry；讀不到時用 App 內建的本機備援。也可以貼其他 raw URL。</p>
        <div data-market-list><p class="hint">載入中…</p></div>
      </div>
    </div>`;

  bindInstalled(root, core);

  const input = root.querySelector('[data-registry]');
  const list = root.querySelector('[data-market-list]');

  const load = async () => {
    const url = input.value.trim() || defaultRegistryUrl();
    core.storage('market').set('registry', url);
    list.innerHTML = '<p class="hint">載入中…</p>';
    try {
      let usedUrl = url;
      let res;
      try {
        res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      } catch (e) {
        if (url !== GITHUB_REGISTRY) throw e;
        usedUrl = localRegistryUrl();
        res = await fetch(usedUrl, { cache: 'no-store' });
        if (!res.ok) throw e;
        input.value = usedUrl;
        core.storage('market').set('registry', usedUrl);
      }
      const reg = await res.json();
      const plugins = Array.isArray(reg.plugins) ? reg.plugins : [];
      list.innerHTML = plugins.length
        ? `<div class="market-grid">${plugins.map(p => marketCard(p, core)).join('')}</div>`
        : '<p class="hint">這個 registry 沒有插件。</p>';
      bindInstall(root, core, plugins, usedUrl);
    } catch (e) {
      list.innerHTML = `<p class="hint">讀取 registry 失敗：${esc(e.message || e)}</p>`;
    }
  };

  root.querySelector('[data-refresh]').onclick = load;
  await load();
}

function pluginRow(p) {
  return `
    <div class="plugin-row">
      <div>
        <b>${esc(p.label || p.id)}</b>
        <span class="badge">${p.builtin ? '內建' : '第三方'}</span>
        <span class="badge">v${esc(p.version || '?')}</span>
        ${p.market ? '<span class="badge note">市場</span>' : ''}
        ${p.error ? '<span class="badge warn">載入失敗</span>' : ''}
        <div class="meta">${esc((p.permissions || []).join(' · ') || '無權限')}</div>
      </div>
      <div class="row-actions" style="margin-top:0">
        <label class="checkbox">
          <input type="checkbox" data-toggle="${esc(p.id)}" ${p.enabled ? 'checked' : ''}> 啟用
        </label>
        ${p.market ? `<button class="btn small danger" data-remove="${esc(p.id)}">移除</button>` : ''}
      </div>
    </div>`;
}

function bindInstalled(root, core) {
  root.querySelectorAll('[data-toggle]').forEach(cb => {
    cb.onchange = () => {
      core.setEnabled(cb.dataset.toggle, cb.checked);
      core.ui.toast('重新載入後生效…');
      setTimeout(() => location.reload(), 600);
    };
  });
  root.querySelectorAll('[data-remove]').forEach(btn => {
    btn.onclick = async () => {
      const id = btn.dataset.remove;
      const p = core.plugins.get(id)?.manifest;
      const ok = await core.ui.confirm(
        `移除插件「${p?.label || id}」？\n它的資料（storage）會保留，重新安裝後還在。`,
        { danger: true, okText: '移除' },
      );
      if (!ok) return;
      localStorage.removeItem(`ls2:market:${id}`);
      core.ui.toast('已移除，重新載入…');
      setTimeout(() => location.reload(), 600);
    };
  });
}

function marketCard(p, core) {
  const installed = core.plugins.has(p.id);
  const isContent = p.kind === 'content';
  return `
    <div class="market-card">
      <h4>${esc(p.name || p.id)} <span class="badge">v${esc(p.version || '?')}</span>${isContent ? '<span class="badge note">內容包</span>' : ''}</h4>
      <p class="meta">${esc(p.description || '')}</p>
      <p class="meta">權限：${esc((p.permissions || []).join(' · ') || '無')}</p>
      <div class="market-actions">
        ${isContent
          ? `<button class="btn primary" data-install="${esc(p.id)}">套用</button>`
          : installed
            ? '<span class="badge">已安裝</span>'
            : `<button class="btn primary" data-install="${esc(p.id)}">安裝</button>`}
      </div>
    </div>`;
}

function bindInstall(root, core, plugins, registryUrl) {
  root.querySelectorAll('[data-install]').forEach(btn => {
    btn.onclick = async () => {
      const entry = plugins.find(p => p.id === btn.dataset.install);
      if (!entry) return;

      if (entry.kind === 'content') {
        const ok = await core.ui.confirm(
          `套用內容包「${entry.name || entry.id}」？\n純資料、不含程式。`,
          { okText: '套用' },
        );
        if (!ok) return;
        if (!entry.pack) {
          core.ui.toast('registry 沒有提供 pack');
          return;
        }
        btn.disabled = true;
        btn.textContent = '套用中…';
        try {
          const packUrl = new URL(entry.pack, registryUrl).href;
          const res = await fetch(packUrl, { cache: 'no-store' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const pack = await res.json();
          await core.applyContentPack(pack);
          core.ui.toast('內容包已套用');
        } catch (e) {
          core.ui.toast('套用失敗：' + e);
          btn.disabled = false;
          btn.textContent = '套用';
        }
        return;
      }

      const perms = (entry.permissions || []).join(' · ') || '無';
      const ok = await core.ui.confirm(
        `安裝「${entry.name || entry.id}」？\n權限：${perms}\n\n插件程式會在你的 App 內執行。`,
        { okText: '安裝' },
      );
      if (!ok) return;
      if (!entry.entry) {
        core.ui.toast('registry 沒有提供 entry');
        return;
      }
      btn.disabled = true;
      btn.textContent = '安裝中…';
      try {
        const codeUrl = new URL(entry.entry, registryUrl).href;
        const res = await fetch(codeUrl, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const code = await res.text();
        const manifest = { ...entry, builtin: false };
        localStorage.setItem(`ls2:market:${entry.id}`, JSON.stringify({ manifest, code }));
        core.ui.toast('已安裝，重新載入…');
        setTimeout(() => location.reload(), 700);
      } catch (e) {
        core.ui.toast('安裝失敗：' + e);
        btn.disabled = false;
        btn.textContent = '安裝';
      }
    };
  });
}
