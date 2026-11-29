// 複習模式插件：AI 判定、間隔重複、複習池篩選、鍵盤作答。
// 不是頁面：由記事本「開始重做」啟動，全頁覆蓋，結束回原處。

export const manifest = {
  id: 'review',
  label: '複習',
  kind: 'code',
  version: '0.1.0',
  builtin: true,
  permissions: ['data:write', 'ai:grade', 'ui'],
};

const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const INTERVALS = [1, 3, 7, 14, 30, 60];

const localDateStr = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return localDateStr(d);
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function subjectColor(core, id) {
  const list = core.state.data.subjects || [];
  const palette = ['#4f46e5', '#0f766e', '#b45309', '#be123c', '#0369a1', '#7e22ce', '#4d7c0f', '#a16207'];
  const i = list.findIndex(s => s.id === id);
  return palette[(i < 0 ? 0 : i) % palette.length];
}

function isDue(q) {
  const today = localDateStr();
  return !q.next_review_at || q.next_review_at <= today;
}

export function activate(core) {
  let keyHandler = null;

  core.registerMode('review', {
    start(host, opts, close) {
      const state = {
        session: null,
        resultShown: false,
        filters: {
          subjectId: opts?.subjectId || '',
          tagId: '',
          dueOnly: true,
          important: false,
          hardOnly: false,
        },
        lastResult: null,
      };

      const requestClose = async () => {
        if (state.session) {
          const ok = await core.ui.confirm('結束這次重做？', { okText: '結束' });
          if (!ok) return;
        }
        close();
      };

      const questions = () => (core.state.data.questions || []).filter(q => q.kind !== 'note');

      const pool = () => {
        let qs = questions().filter(q => !q.retired);
        const f = state.filters;
        if (f.dueOnly) qs = qs.filter(isDue);
        if (f.subjectId) qs = qs.filter(q => q.subject_id === f.subjectId);
        if (f.tagId) qs = qs.filter(q => (q.tag_ids || []).includes(f.tagId));
        if (f.important) qs = qs.filter(q => q.important);
        if (f.hardOnly) qs = qs.filter(q => (q.wrong_count || 0) >= 2);
        return qs;
      };

      const shell = (title, body, extra = '') => `
        <div class="mode-panel">
          <div class="mode-header">
            <h2>${esc(title)}</h2>
            <button class="task-del" data-close title="關閉">✕</button>
          </div>
          ${body}
          ${extra}
        </div>`;

      const bindShell = () => {
        host.querySelectorAll('[data-close]').forEach(b => b.onclick = requestClose);
      };

      // ---------- 設定畫面 ----------

      const renderSetup = () => {
        state.session = null;
        state.resultShown = false;
        const data = core.state.data;
        const f = state.filters;
        const qs = pool();
        const subjects = data.subjects || [];
        const tags = data.tags || [];

        host.innerHTML = shell('重做測驗', `
          <div class="review-setup">
            <div class="filters review-filters">
              <select data-f-subject>
                <option value="">全部科目</option>
                ${subjects.map(s => `<option value="${esc(s.id)}" ${f.subjectId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
              </select>
              <select data-f-tag>
                <option value="">全部標籤</option>
                ${tags.map(t => `<option value="${esc(t.id)}" ${f.tagId === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
              </select>
              <label class="checkbox"><input type="checkbox" data-f-due ${f.dueOnly ? 'checked' : ''}> 只看今天到期</label>
              <label class="checkbox"><input type="checkbox" data-f-important ${f.important ? 'checked' : ''}> 只看重要</label>
              <label class="checkbox"><input type="checkbox" data-f-hard ${f.hardOnly ? 'checked' : ''}> 錯 2 次以上</label>
            </div>
            ${qs.length ? `
              <p>符合條件：<b>${qs.length}</b> 題</p>
              <div class="review-count">
                <label>這次做幾題</label>
                <input type="number" min="1" max="${qs.length}" value="${Math.min(10, qs.length)}" data-count>
                <span class="hint">1～${qs.length} 題</span>
              </div>
              <p class="hint">答錯會留在池裡；連續答對 3 次後淡出。答對會把「下次複習日」往後推。</p>
              <div class="row-actions">
                <button class="btn primary" data-start>開始重做</button>
                <button class="btn" data-all>全部 ${qs.length} 題</button>
              </div>` : `
              <p class="hint">沒有符合條件的題目。試試取消「只看今天到期」或放寬其他篩選。</p>
              <div class="row-actions">
                <button class="btn" data-ignore-due>不管到期日，做全部錯題</button>
              </div>`}
          </div>`);
        bindShell();

        const bindFilter = (sel, key, isCheck) => {
          const el = host.querySelector(sel);
          if (!el) return;
          el.onchange = () => {
            state.filters[key] = isCheck ? el.checked : el.value;
            renderSetup();
          };
        };
        bindFilter('[data-f-subject]', 'subjectId');
        bindFilter('[data-f-tag]', 'tagId');
        bindFilter('[data-f-due]', 'dueOnly', true);
        bindFilter('[data-f-important]', 'important', true);
        bindFilter('[data-f-hard]', 'hardOnly', true);

        const startBtn = host.querySelector('[data-start]');
        if (startBtn) {
          const input = host.querySelector('[data-count]');
          const start = () => {
            const n = parseInt(input.value, 10);
            if (!n || n < 1) { core.ui.toast('請輸入要做幾題'); input.focus(); return; }
            startSession(Math.min(n, qs.length));
          };
          startBtn.onclick = start;
          input.onkeydown = e => { if (e.key === 'Enter') start(); };
          host.querySelector('[data-all]').onclick = () => startSession(qs.length);
        } else {
          host.querySelector('[data-ignore-due]').onclick = () => {
            state.filters.dueOnly = false;
            renderSetup();
          };
        }
      };

      // ---------- 作答 ----------

      const startSession = (limit) => {
        let qs = shuffle(pool());
        if (limit && qs.length > limit) qs = qs.slice(0, limit);
        if (!qs.length) { core.ui.toast('複習池是空的'); return; }
        state.session = { questions: qs, index: 0, results: [] };
        renderQuestion();
      };

      const renderQuestion = () => {
        const s = state.session;
        if (!s) return;
        if (s.index >= s.questions.length) { renderSummary(); return; }
        const q = s.questions[s.index];
        const subj = (core.state.data.subjects || []).find(x => x.id === q.subject_id);
        const color = subjectColor(core, q.subject_id);
        const isChoice = q.qtype?.type === 'choice';
        const pct = Math.round((s.results.length / s.questions.length) * 100);
        state.resultShown = false;
        state.lastResult = null;

        const options = isChoice
          ? (q.qtype.options || []).map((o, i) => `
              <label class="option-label">
                <input type="radio" name="v2review" value="${i}">
                ${String.fromCharCode(65 + i)}${String(o || '').trim() ? '. ' + esc(o) : ''}
              </label>`).join('')
          : `<input type="text" class="answer-input" data-answer placeholder="輸入答案…">`;

        host.innerHTML = shell('重做測驗', `
          <div class="review-progress">第 ${s.index + 1} / ${s.questions.length} 題 · ${esc(subj?.name || '')}</div>
          <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
          <div class="card question-card" style="--card-accent:${color}">
            <div class="card-body">
              ${q.prompt ? `<p class="prompt">${esc(q.prompt)}</p>` : '<p class="hint">（這題只有圖片，請直接作答）</p>'}
              ${q.images?.length ? `<div class="thumbs">${q.images.map(img => `<img src="${esc(img)}" class="thumb thumb-lg">`).join('')}</div>` : ''}
              <div class="options-input">${options}</div>
              <button class="btn primary" data-submit>提交答案</button>
              <div class="answer-result" data-result></div>
            </div>
          </div>`);
        bindShell();

        host.querySelector('[data-submit]').onclick = submit;
        if (isChoice) {
          host.querySelectorAll('input[name="v2review"]').forEach(r => r.onchange = () => {});
        } else {
          host.querySelector('[data-answer]').onkeydown = e => { if (e.key === 'Enter') submit(); };
        }
      };

      const submit = async () => {
        const s = state.session;
        if (!s || state.resultShown) return;
        const q = s.questions[s.index];
        const resultEl = host.querySelector('[data-result]');
        let mine = '';
        if (q.qtype?.type === 'choice') {
          const checked = host.querySelector('input[name="v2review"]:checked');
          if (!checked) { core.ui.toast('請先選一個答案'); return; }
          const idx = parseInt(checked.value, 10);
          mine = (q.qtype.options?.[idx] || '').trim() || String.fromCharCode(65 + idx);
        } else {
          mine = host.querySelector('[data-answer]').value.trim();
          if (!mine) { core.ui.toast('請輸入答案'); return; }
        }

        resultEl.textContent = '判定中…';
        resultEl.className = 'answer-result pending';

        let correct = false, reason = '', usedAi = false;
        try {
          const res = await core.data.grade({
            question: q.prompt || '(圖片題)',
            correct: q.correct_answer,
            mine,
            images: q.images || [],
          });
          if (res.json && typeof res.json.correct === 'boolean') {
            correct = res.json.correct;
            reason = res.json.reason || '';
          } else {
            correct = /true/i.test(res.text) && !/false/i.test(res.text);
            reason = (res.text || '').slice(0, 200);
          }
          usedAi = true;
        } catch (e) {
          const norm = t => String(t).replace(/\s+/g, '').toLowerCase();
          correct = norm(mine) === norm(q.correct_answer);
          reason = '（AI 未設定或呼叫失敗，使用簡單文字比對）';
        }

        s.results.push({ questionId: q.id, correct });
        state.resultShown = true;
        state.lastResult = { q, correct };

        const fill = host.querySelector('.progress-fill');
        if (fill) fill.style.width = Math.round((s.results.length / s.questions.length) * 100) + '%';

        resultEl.className = 'answer-result ' + (correct ? 'correct' : 'wrong');
        resultEl.innerHTML = `
          <div class="verdict">${correct ? '✅ 答對了！' : '❌ 答錯了'}</div>
          ${reason ? `<p>${esc(reason)}</p>` : ''}
          <p class="meta">正確答案：${esc(q.correct_answer)}${usedAi ? '' : '（未經 AI 判定）'}</p>
          <button class="btn primary" data-next>${s.index + 1 >= s.questions.length ? '看結果' : '下一題'}</button>`;
        host.querySelector('[data-next]').onclick = next;

        await updateAfterReview(q, correct);
      };

      const next = () => {
        const s = state.session;
        if (!s) return;
        s.index++;
        if (s.index >= s.questions.length) renderSummary();
        else renderQuestion();
      };

      const updateAfterReview = async (q, correct) => {
        q.wrong_count = (q.wrong_count || 0) + (correct ? 0 : 1);
        q.correct_streak = correct ? (q.correct_streak || 0) + 1 : 0;
        if (q.correct_streak >= 3) q.retired = true;
        const today = localDateStr();
        q.last_reviewed_at = today;
        if (correct) {
          const idx = Math.min(Math.max(q.correct_streak - 1, 0), INTERVALS.length - 1);
          q.interval_days = INTERVALS[idx];
        } else {
          q.interval_days = 1;
        }
        q.next_review_at = addDays(today, q.interval_days);
        try {
          await core.data.updateQuestion(q);
        } catch (e) {
          console.error('更新複習狀態失敗', e);
        }
      };

      const renderSummary = () => {
        const s = state.session;
        if (!s) return;
        const total = s.results.length;
        const correct = s.results.filter(r => r.correct).length;
        state.session = null;
        const msg = total && correct === total
          ? '全對，狀況很好。'
          : correct >= total * 0.8
            ? '很穩，錯的再複習一次就好。'
            : '錯的會留在複習池，明天再來。';
        host.innerHTML = shell('重做測驗', `
          <div class="review-summary">
            <h2>本輪完成！</h2>
            <p class="big">${correct} / ${total} 答對</p>
            <p class="hint">${msg}</p>
            <div class="row-actions" style="justify-content:center">
              <button class="btn primary" data-again>再來一輪</button>
              <button class="btn" data-close>回到記事本</button>
            </div>
          </div>`);
        bindShell();
        host.querySelector('[data-again]').onclick = () => { state.session = null; renderSetup(); };
      };

      // ---------- 鍵盤 ----------

      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          requestClose();
          return;
        }
        if (!state.session) return;
        if (state.resultShown) {
          if (e.key === 'Enter' || e.key.toLowerCase() === 'n') {
            e.preventDefault();
            next();
          }
          return;
        }
        const q = state.session.questions[state.session.index];
        if (q?.qtype?.type === 'choice' && /^[1-4]$/.test(e.key)) {
          const idx = parseInt(e.key, 10) - 1;
          const radio = host.querySelector(`input[name="v2review"][value="${idx}"]`);
          if (radio) { radio.checked = true; e.preventDefault(); }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          submit();
        }
      };
      document.addEventListener('keydown', onKey);
      keyHandler = onKey;

      renderSetup();
    },

    stop() {
      if (keyHandler) {
        document.removeEventListener('keydown', keyHandler);
        keyHandler = null;
      }
    },
  });
}
