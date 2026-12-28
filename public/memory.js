/* 同游 · 共记 — 本地记忆本前端（无外部依赖） */
(() => {
  'use strict';
  const token = document.querySelector('meta[name="memory-token"]').content;
  const $ = (id) => document.getElementById(id);
  const els = {
    dot: $('statusDot'), status: $('statusText'), topStatus: document.querySelector('.top-status'),
    total: $('totalCount'), core: $('coreCount'), pinned: $('pinnedCount'), kindCount: $('kindCount'), countSub: $('countSub'),
    add: $('addBtn'), refresh: $('refreshBtn'), exportBtn: $('exportBtn'), search: $('searchInput'), source: $('sourceSelect'),
    filters: $('kindFilters'), summary: $('listSummary'), clear: $('clearFilterBtn'), list: $('memoryList'), empty: $('emptyState'),
    emptyMark: $('emptyState').querySelector('.empty-mark'), emptyTitle: $('emptyTitle'), emptyText: $('emptyText'), emptyBtn: $('emptyAddBtn'),
    error: $('loadError'), errorText: $('loadErrorText'), retry: $('retryBtn'), audit: $('auditList'),
    dialog: $('memoryDialog'), form: $('memoryForm'), eyebrow: $('dialogEyebrow'), dialogTitle: $('dialogTitle'), close: $('closeDialogBtn'), cancel: $('cancelDialogBtn'),
    text: $('textInput'), count: $('charCount'), kinds: $('kindChoices'), importance: $('importanceInput'), importanceWord: $('importanceWord'),
    tags: $('tagsInput'), pinnedInput: $('pinnedInput'), formError: $('formError'), save: $('saveBtn'), toast: $('toastRegion'),
  };
  const DEFAULT_KINDS = { fact: '事实', preference: '偏好', promise: '约定', relationship: '关系', boundary: '边界', lesson: '教训', event: '重要经历' };
  const DEFAULT_SOURCES = { qq: '外部对话', living: '同游客厅', collab: '协作间', manual: '主人手记', system: '同游' };
  const KIND_MARK = { fact: '实', preference: '好', promise: '约', relationship: '伴', boundary: '界', lesson: '悟', event: '记' };
  const IMPORTANCE_WORDS = ['', '随手一提 · 相关时更容易被翻到', '有点重要 · 相关时更容易被想起', '值得记住 · 日常相关时会带上', '很重要 · 相关时优先带上', '核心记忆 · 每次聊天都会带上'];
  const ACTION_WORDS = { remember: '记下了', dedupe: '合并了相似记忆', update: '修改了', forget: '删去了', recall: '翻到了' };
  const state = { memories: [], stats: null, kinds: { ...DEFAULT_KINDS }, sources: { ...DEFAULT_SOURCES }, audit: [], kind: 'all', source: '', query: '', editingId: null, loading: false, online: false, saving: false, loadedOnce: false };
  let refreshTimer = null;

  async function api(path, options = {}) {
    const headers = { Authorization: `Bearer ${token}`, ...(options.headers || {}) };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(path, { ...options, headers, cache: 'no-store', signal: AbortSignal.timeout(9000) });
    let body = null; try { body = await response.json(); } catch { /* handled below */ }
    if (!response.ok || !body || !body.ok) throw new Error((body && body.message) || `记忆服务没有正常回应（${response.status}）。`);
    return body;
  }
  function toast(message, error = false) {
    const node = document.createElement('div'); node.className = `toast${error ? ' is-error' : ''}`; node.textContent = message; els.toast.append(node);
    setTimeout(() => node.remove(), 3800);
  }
  function setStatus(online, text) {
    state.online = online; els.topStatus.classList.toggle('is-online', online); els.topStatus.classList.toggle('is-offline', !online && state.loadedOnce);
    els.status.textContent = text;
  }
  function node(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function parseTags(text) { return text.split(/[，,；;]/).map((s) => s.trim().replace(/^#+/, '')).filter(Boolean); }
  function dateText(iso) { const d = new Date(iso); if (Number.isNaN(d.getTime())) return ''; const now = new Date(); const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; if (d.toDateString() === now.toDateString()) return `今天 ${hm}`; return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`; }

  async function load({ quiet = false } = {}) {
    if (state.loading) return; state.loading = true;
    if (!quiet) els.refresh.disabled = true;
    try {
      const data = await api('/api/memories');
      state.memories = data.memories || []; state.stats = data.stats;
      if (data.meta) { if (data.meta.kinds) state.kinds = data.meta.kinds; if (data.meta.sources) state.sources = data.meta.sources; }
      try { const audit = await api('/api/audit?limit=12'); state.audit = audit.items || []; } catch { /* 动静不是主功能，失败不挡住纸条 */ }
      state.loadedOnce = true; els.error.hidden = true; setStatus(true, '记忆服务在线');
      if (els.search !== document.activeElement) { /* 输入时绝不重写输入框 */ }
      renderAll();
    } catch (error) {
      setStatus(false, state.loadedOnce ? '记忆服务离线' : '还没连上记忆服务');
      if (!state.loadedOnce) { els.list.replaceChildren(); els.empty.hidden = true; els.error.hidden = false; els.errorText.textContent = '原有聊天不会受影响。请确认同游已经启动，然后刷新这一页。'; }
      else if (!quiet) toast(error.message || '刷新失败，请稍后再试。', true);
    } finally { state.loading = false; els.refresh.disabled = false; }
  }
  function renderAll() { renderStats(); renderKinds(); renderList(); renderAudit(); }

  function renderStats() {
    const s = state.stats || { total: 0, pinned: 0, core: 0, kinds: {} }; const kinds = Object.values(s.kinds || {}).filter((n) => n > 0).length;
    els.total.textContent = String(s.total ?? 0); els.core.textContent = String(s.core ?? 0); els.pinned.textContent = String(s.pinned ?? 0); els.kindCount.textContent = String(kinds);
    els.countSub.textContent = s.total ? `${s.core} 条会一直带在身边，其余在聊到时想起。` : '空白的第一页，等你落笔。';
  }
  function renderKinds() {
    const counts = (state.stats && state.stats.kinds) || {}; const frag = document.createDocumentFragment();
    const make = (kind, label, count) => {
      const b = node('button', `kind-chip${state.kind === kind ? ' is-active' : ''}`); b.type = 'button'; b.dataset.kind = kind; b.setAttribute('aria-pressed', String(state.kind === kind));
      if (KIND_MARK[kind]) { const dot = node('i', 'kind-dot'); dot.setAttribute('aria-hidden', 'true'); b.append(dot); }
      b.append(document.createTextNode(label)); if (kind !== 'all') b.append(node('b', '', String(count || 0))); return b;
    };
    frag.append(make('all', '全部', state.memories.length));
    for (const [kind, label] of Object.entries(state.kinds)) if (kind === state.kind || counts[kind] > 0) frag.append(make(kind, label, counts[kind]));
    els.filters.replaceChildren(frag);
  }
  function filtered() {
    const q = state.query.trim().toLocaleLowerCase();
    return state.memories.filter((m) => {
      if (state.kind !== 'all' && m.kind !== state.kind) return false; if (state.source && m.source !== state.source) return false;
      if (q && !m.text.toLocaleLowerCase().includes(q) && !(m.tags || []).some((t) => t.toLocaleLowerCase().includes(q))) return false; return true;
    });
  }
  function renderList() {
    const items = filtered(); const total = state.memories.length; const filtering = Boolean(state.kind !== 'all' || state.source || state.query.trim());
    els.clear.hidden = !filtering;
    if (!total) els.summary.textContent = '还没有纸条，第一页等你来写。';
    else if (!filtering) els.summary.textContent = `共 ${total} 条记忆 · 重要的排在前面`;
    else { const parts = []; if (state.kind !== 'all') parts.push(state.kinds[state.kind] || state.kind); if (state.source) parts.push(state.sources[state.source] || state.source); if (state.query.trim()) parts.push(`含“${state.query.trim()}”`); els.summary.textContent = `找到 ${items.length} 条 · ${parts.join(' · ')}`; }
    els.list.replaceChildren(); const hasItems = items.length > 0; els.list.hidden = !hasItems; els.empty.hidden = hasItems || !state.loadedOnce;
    if (!hasItems && state.loadedOnce) {
      els.emptyMark.textContent = filtering ? '？' : '✎'; els.emptyTitle.textContent = filtering ? '这一页暂时没找到' : '记忆本还空着';
      els.emptyText.textContent = filtering ? '换个关键词，或把筛选清空再看看。' : '从第一件值得记住的小事开始吧。主人可以在同游客厅说一声“请记住……”，也可以现在亲手写下第一条。';
      els.emptyBtn.textContent = filtering ? '看全部记忆' : '写下第一条记忆';
    }
    if (!hasItems) return;
    const frag = document.createDocumentFragment();
    for (const m of items) frag.append(memoryCard(m));
    els.list.append(frag);
  }
  function memoryCard(m) {
    const pinned = Boolean(m.pinned); const core = pinned || m.importance >= 5;
    const card = node('article', `memory-card k-${m.kind}${pinned ? ' is-pinned' : ''}`); card.dataset.id = m.id;
    card.append(node('div', 'memory-avatar', KIND_MARK[m.kind] || '念'));
    const main = node('div', 'memory-main'); const badges = node('div', 'memory-badges');
    badges.append(node('span', 'badge-kind', m.kindLabel || state.kinds[m.kind] || m.kind)); const dot = node('span', 'badge-dot'); dot.setAttribute('aria-hidden', 'true'); badges.append(dot);
    badges.append(node('span', 'badge-source', `来自 ${m.sourceLabel || state.sources[m.source] || '同游'}`));
    if (core) badges.append(node('span', 'badge-core', pinned ? '★ 置顶 · 一直带上' : '✦ 核心 · 一直带上'));
    const imp = node('span', 'badge-imp', `${'●'.repeat(m.importance)}${'○'.repeat(5 - m.importance)}`); imp.title = `重要度 ${m.importance}/5`; imp.setAttribute('aria-label', `重要度 ${m.importance}/5`); badges.append(imp);
    main.append(badges); main.append(node('p', 'memory-text', m.text));
    const foot = node('div', 'memory-foot'); const tags = node('div', 'memory-tags'); for (const tag of m.tags || []) tags.append(node('span', 'memory-tag', tag)); if ((m.tags || []).length) foot.append(tags);
    const meta = node('span', 'memory-meta'); meta.append(document.createTextNode(`${dateText(m.updatedAt)} 更新`)); if (m.revision > 1) { const i = node('i', '', '·'); meta.append(i, document.createTextNode(`第 ${m.revision} 版`)); } if (m.recallCount > 0) { meta.append(node('i', '', '·'), document.createTextNode(`被想起 ${m.recallCount} 次`)); } foot.append(meta); main.append(foot);
    const actions = node('div', 'memory-actions'); const pin = node('button', `icon-btn${pinned ? ' is-pinned' : ''}`, pinned ? '★' : '☆'); pin.type = 'button'; pin.dataset.action = 'pin'; pin.title = pinned ? '取消置顶' : '置顶：每次聊天都带上'; pin.setAttribute('aria-label', `${pin.title}：${m.text.slice(0, 24)}`); pin.setAttribute('aria-pressed', String(pinned)); actions.append(pin);
    const edit = node('button', 'card-text-btn', '修改'); edit.type = 'button'; edit.dataset.action = 'edit'; edit.setAttribute('aria-label', `修改记忆：${m.text.slice(0, 24)}`); actions.append(edit);
    const del = node('button', 'card-text-btn delete', '删去'); del.type = 'button'; del.dataset.action = 'delete'; del.setAttribute('aria-label', `删去记忆：${m.text.slice(0, 24)}`); actions.append(del);
    card.append(main, actions); return card;
  }
  function renderAudit() {
    els.audit.replaceChildren(); if (!state.audit.length) { els.audit.append(node('li', 'audit-empty', '还没有动静，等你写下第一条。')); return; }
    for (const item of state.audit.slice(0, 8)) {
      const li = node('li'); const source = item.sourceLabel || state.sources[item.source] || '同游';
      if (item.action === 'recall') li.append(node('b', '', source), document.createTextNode('递上了记忆'));
      else li.append(node('b', '', source), document.createTextNode(` ${ACTION_WORDS[item.action] || '动了一下'}记忆`));
      const time = node('time', '', dateText(item.at).replace(/^\d+月\d+日 /, '')); time.dateTime = item.at; li.append(time); els.audit.append(li);
    }
  }

  /* ------------------------------- 弹窗 ------------------------------- */
  function buildKindChoices() {
    const frag = document.createDocumentFragment();
    for (const [kind, label] of Object.entries(state.kinds)) {
      const wrap = node('label', `kind-choice k-${kind}`); const input = document.createElement('input'); input.type = 'radio'; input.name = 'kind'; input.value = kind; const span = node('span'); const dot = node('i', 'kind-dot'); dot.setAttribute('aria-hidden', 'true'); span.append(dot, document.createTextNode(label)); wrap.append(input, span); frag.append(wrap);
    }
    els.kinds.replaceChildren(frag);
  }
  function fillKindChoices() { if (els.kinds.children.length !== Object.keys(state.kinds).length) buildKindChoices(); }
  function setImportanceWord() { els.importanceWord.textContent = IMPORTANCE_WORDS[Number(els.importance.value)] || IMPORTANCE_WORDS[3]; }
  function updateCharCount() { els.count.textContent = String(Array.from(els.text.value).length); }
  function clearFormError() { els.formError.hidden = true; els.formError.textContent = ''; }
  function openDialog(memory = null) {
    state.editingId = memory ? memory.id : null; clearFormError(); fillKindChoices();
    els.eyebrow.textContent = memory ? '改纸条 · EDIT MEMORY' : '新纸条 · NEW MEMORY'; els.dialogTitle.textContent = memory ? '改一改这条记忆' : '添一条记忆';
    els.text.value = memory ? memory.text : ''; els.tags.value = memory ? (memory.tags || []).join(', ') : ''; els.importance.value = String(memory ? memory.importance : 3); els.pinnedInput.checked = memory ? Boolean(memory.pinned) : false;
    const radio = els.kinds.querySelector(`input[value="${memory ? memory.kind : 'fact'}"]`) || els.kinds.querySelector('input'); if (radio) radio.checked = true;
    els.save.innerHTML = `${memory ? '收好改动' : '收进记忆本'} <span aria-hidden="true">→</span>`; els.save.disabled = false; els.save.removeAttribute('aria-busy'); updateCharCount(); setImportanceWord();
    if (!els.dialog.open) els.dialog.showModal(); setTimeout(() => els.text.focus(), 30);
  }
  function closeDialog() { if (state.saving) return; if (els.dialog.open) els.dialog.close(); }
  async function saveMemory(event) {
    event.preventDefault(); if (state.saving) return; clearFormError();
    const checked = els.kinds.querySelector('input[name="kind"]:checked'); const text = els.text.value.trim(); const tags = parseTags(els.tags.value);
    if (!text) { els.formError.textContent = '先写下要记住的一句话吧。'; els.formError.hidden = false; els.text.focus(); return; }
    const payload = { text, kind: checked ? checked.value : 'fact', tags, importance: Number(els.importance.value), pinned: els.pinnedInput.checked };
    state.saving = true; els.save.disabled = true; els.save.setAttribute('aria-busy', 'true');
    try {
      if (state.editingId) { await api(`/api/memories/${encodeURIComponent(state.editingId)}`, { method: 'PATCH', body: JSON.stringify({ ...payload, actor: 'manual' }) }); toast('这条记忆已经改好了。'); }
      else { const result = await api('/api/memories', { method: 'POST', body: JSON.stringify({ ...payload, source: 'manual' }) }); toast(result.deduped ? '记忆本里已有同样的一条，已合并标签和重要度。' : '收好了。下一次它会在合适的时候被想起。'); }
      state.saving = false; els.dialog.close(); await load({ quiet: true });
    } catch (error) { state.saving = false; els.save.disabled = false; els.save.removeAttribute('aria-busy'); els.formError.textContent = error.message || '没收好，请再试一次。'; els.formError.hidden = false; }
  }

  /* ------------------------------- 事件 ------------------------------- */
  els.add.addEventListener('click', () => openDialog());
  els.emptyBtn.addEventListener('click', () => { if (state.memories.length && (state.kind !== 'all' || state.source || state.query.trim())) clearFilters(); else openDialog(); });
  els.refresh.addEventListener('click', async () => { await load(); if (state.online) toast('记忆本已经是最新的。'); });
  els.retry.addEventListener('click', () => load());
  els.search.addEventListener('input', () => { state.query = els.search.value; renderList(); });
  els.source.addEventListener('change', () => { state.source = els.source.value; renderList(); });
  els.filters.addEventListener('click', (event) => { const btn = event.target.closest('button[data-kind]'); if (!btn) return; state.kind = btn.dataset.kind; renderKinds(); renderList(); });
  els.clear.addEventListener('click', clearFilters);
  function clearFilters() { state.kind = 'all'; state.source = ''; state.query = ''; els.search.value = ''; els.source.value = ''; renderKinds(); renderList(); els.search.focus(); }
  els.list.addEventListener('click', async (event) => {
    const btn = event.target.closest('button[data-action]'); if (!btn) return; const card = btn.closest('.memory-card'); const m = card && state.memories.find((x) => x.id === card.dataset.id); if (!m) return;
    if (btn.dataset.action === 'pin') { btn.disabled = true; try { await api(`/api/memories/${encodeURIComponent(m.id)}`, { method: 'PATCH', body: JSON.stringify({ pinned: !m.pinned, actor: 'manual' }) }); toast(m.pinned ? '已取消置顶；核心记忆仍会每次带上。' : '已置顶。以后每次聊天都会带上这条。'); await load({ quiet: true }); } catch (error) { btn.disabled = false; toast(error.message || '没有改成，请再试一次。', true); } }
    else if (btn.dataset.action === 'edit') openDialog(m);
          else if (btn.dataset.action === 'delete') { if (!window.confirm(`真的要把这条记忆从大家共用的记忆本里删去吗？\n\n“${m.text}”\n\n删去后，大肥鱼、DeepSeek 和千问以后都不会再想起它。`)) return; btn.disabled = true; try { await api(`/api/memories/${encodeURIComponent(m.id)}`, { method: 'DELETE', headers: { 'X-Memory-Actor': 'manual' } }); toast('这条记忆已经删去了。'); await load({ quiet: true }); } catch (error) { btn.disabled = false; toast(error.message || '没有删成，请再试一次。', true); } }
  });
  els.text.addEventListener('input', () => { updateCharCount(); clearFormError(); }); els.importance.addEventListener('input', setImportanceWord); els.tags.addEventListener('input', clearFormError);
  els.form.addEventListener('submit', saveMemory); els.close.addEventListener('click', closeDialog); els.cancel.addEventListener('click', closeDialog);
  els.dialog.addEventListener('click', (event) => { if (event.target === els.dialog) closeDialog(); });
  els.exportBtn.addEventListener('click', async () => {
    els.exportBtn.disabled = true;
    try { const response = await fetch('/api/export', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }); if (!response.ok) throw new Error('导出没有成功，请稍后再试。'); const blob = await response.blob(); const url = URL.createObjectURL(blob); const a = document.createElement('a'); const now = new Date(); a.href = url; a.download = `同游记忆本-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.json`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1500); toast('备份已经导出到你下载的地方。'); }
    catch (error) { toast(error.message || '导出没有成功，请稍后再试。', true); } finally { els.exportBtn.disabled = false; }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load({ quiet: true }); });
  buildKindChoices(); load(); refreshTimer = setInterval(() => { if (!document.hidden && !els.dialog.open && !state.saving) load({ quiet: true }); }, 12000);
  window.addEventListener('beforeunload', () => clearInterval(refreshTimer));
})();
