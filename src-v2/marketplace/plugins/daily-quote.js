// 市場範例插件：每日一句。單檔、只讀資料，用來驗證 marketplace 安裝流程。

export const manifest = {
  id: 'daily-quote',
  label: '每日一句',
  kind: 'code',
  version: '1.0.0',
  builtin: false,
  permissions: ['data:read'],
};

const QUOTES = [
  { text: '慢慢來，比較快。', who: '學習筆記' },
  { text: '你不需要很厲害才開始，但你要開始才會很厲害。', who: '老話' },
  { text: '把不會的弄會，就是進步。', who: '小習' },
  { text: '今天多做一題，考前少慌一點。', who: '小習' },
  { text: '讀不完的時候，先讀最重要的那一頁。', who: '學習筆記' },
  { text: '休息也是計畫的一部分。', who: '小習' },
  { text: '誠實記錄時間，才知道時間去哪了。', who: '小習' },
];

const ICON = '<svg class="nav-icon" viewBox="0 0 24 24"><path d="M7 7h4v6H7a4 4 0 0 1-4-4V7z"/><path d="M17 7h4v6h-4a4 4 0 0 1-4-4V7z"/></svg>';

export function activate(core) {
  core.registerNav({
    id: 'daily-quote',
    label: '每日一句',
    icon: ICON,
    view: 'daily-quote',
    order: 45,
  });

  core.registerView('daily-quote', {
    mount(root) {
      const day = Math.floor(Date.now() / 86400000);
      const q = QUOTES[day % QUOTES.length];
      root.innerHTML = `
        <header class="view-header"><h1>每日一句</h1></header>
        <div class="card">
          <div class="card-body" style="text-align:center;padding:48px 24px">
            <p style="font-size:24px;line-height:1.9;color:var(--ink);margin-bottom:14px">
              「${q.text}」
            </p>
            <p class="meta">— ${q.who}</p>
          </div>
        </div>`;
    },
  });
}
