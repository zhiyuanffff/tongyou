/* 同游 · 我们的小屋 — shared room client. No frameworks, no external requests. */
(() => {
  'use strict';

  const REACTIONS = ['❤️', '😂', '👍', '🤔', '🎉', '🐟'];
  const AGENT_IDS = ['deepseek', 'dafeiyu', 'qwen'];
  const MEMBER_FALLBACK = {
    you: { id: 'you', name: '你', kind: 'human', role: '这间屋子的主人', tone: 'coral', glyph: 'you' },
    deepseek: { id: 'deepseek', name: 'DeepSeek', kind: 'agent', role: '认真想，也认真接话', tone: 'amber', glyph: 'lantern' },
    dafeiyu: { id: 'dafeiyu', name: '大肥鱼', kind: 'agent', role: '嘴馋，爱说短句', tone: 'blue', glyph: 'whale' },
    qwen: { id: 'qwen', name: '千问', kind: 'agent', role: '优雅靠谱的管家，也是小屋居民', tone: 'violet', glyph: 'fan' },
  };
  const ORDER = ['deepseek', 'dafeiyu', 'qwen', 'you'];
  const reduceMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const LANTERN = [
    '<svg viewBox="0 0 48 48" aria-hidden="true">',
    '<path d="M24 4.8v5.2" stroke="#6d4a22" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>',
    '<rect x="18.2" y="9.3" width="11.6" height="4" rx="2" fill="#745024" opacity=".6"/>',
    '<path d="M15.3 22.2c0-7 4-11.2 8.7-11.2s8.7 4.2 8.7 11.2c0 6-3.8 10.5-8.7 12.3-4.9-1.8-8.7-6.3-8.7-12.3Z" fill="#c47a29"/>',
    '<path d="M19 22.4c0-4.5 2-6.9 5-6.9s5 2.4 5 6.9c0 3.7-2 6.4-5 8-3-1.6-5-4.3-5-8Z" fill="#ffe8ab"/>',
    '<path d="M24 17.5l1.55 4.2 3.75 1.45-3.75 1.35L24 28.9l-1.55-4.4-3.75-1.35 3.75-1.45L24 17.5Z" fill="#c57d2a"/>',
    '<rect x="19" y="34" width="10" height="3.2" rx="1.6" fill="#745024" opacity=".58"/>',
    '<path d="M24 37.2v4.4" stroke="#745024" stroke-width="1.7" stroke-linecap="round" opacity=".55"/>',
    '<circle cx="12.5" cy="13.2" r="1.1" fill="#fff8e4" opacity=".9"/><circle cx="37.1" cy="16" r=".9" fill="#fff8e4" opacity=".78"/>',
    '</svg>',
  ].join('');

  const WHALE = [
    '<svg viewBox="0 0 48 48" aria-hidden="true">',
    '<path d="M22.5 12.3c-.3-2.8.5-4.6 2.8-6.2M22.5 12.3c.3-2.6-.3-4.3-2.2-5.8" stroke="#347f96" stroke-width="1.55" stroke-linecap="round" fill="none"/>',
    '<circle cx="26.1" cy="4.7" r="1.25" fill="#448fa3"/><circle cx="18.7" cy="4.9" r="1.05" fill="#448fa3"/>',
    '<path d="M5.8 25.3c0-7.2 6.7-11 14-11 7.4 0 12.6 3.8 14.8 9l4.6-3.7c1.9-1.5 3.4-.7 3.1 1.5l-1.1 5.8c-.3 1.4-1.2 2.3-2.6 2.6l-3.7.7c-3.1 4.7-8.6 7-14.5 7-8 0-14.6-4.3-14.6-11.9Z" fill="#2b7c96"/>',
    '<path d="M9.3 29.8c4.4 4.2 12.3 5.4 20.1 2.4-2.7 3-5.8 4.1-9.8 4.1-4.6 0-8.8-2.1-10.3-6.5Z" fill="#8acbd8" opacity=".75"/>',
    '<path d="M14.8 34.2c3.4 1.8 7.5 2.4 11.7 1.6" stroke="#c2e6e8" stroke-width="1.15" stroke-linecap="round" fill="none" opacity=".6"/>',
    '<circle cx="15.5" cy="23.7" r="2" fill="#fffaf0"/><circle cx="15.9" cy="23.8" r=".94" fill="#184b5d"/>',
    '<path d="M10.1 28.4c2.6 2.2 5.6 2.5 8.2.8" stroke="#184f62" stroke-width="1.1" stroke-linecap="round" fill="none" opacity=".62"/>',
    '<path d="M37.4 20.8c2.1-.7 3.8-.3 5.2 1" stroke="#21677f" stroke-width="1.1" stroke-linecap="round" fill="none" opacity=".4"/>',
    '</svg>',
  ].join('');

  const FAN = [
    '<svg viewBox="0 0 48 48" aria-hidden="true">',
    '<path d="M24 38.8 8.2 22.6c4.1-7 9.6-10.6 15.8-10.6s11.7 3.6 15.8 10.6L24 38.8Z" fill="#8b6bc4"/>',
    '<path d="M24 37.4 12.4 18c3.6-3.9 7.5-5.9 11.6-5.9S32 14.1 35.6 18L24 37.4Z" fill="#c3abe8" opacity=".9"/>',
    '<path d="M9.6 23.8c4-5.9 9-8.9 14.4-8.9s10.4 3 14.4 8.9" fill="none" stroke="#e7c67d" stroke-width="1.7" stroke-linecap="round"/>',
    '<path d="M24 37.8 15.7 20.1M24 37.8 19.7 17.3M24 37.8V15.1M24 37.8l4.3-20.5M24 37.8l8.3-17.7" stroke="#f9f4ff" stroke-width="1" stroke-linecap="round" opacity=".72"/>',
    '<circle cx="24" cy="38.6" r="2.2" fill="#e2bf6f"/>',
    '<path d="M24 40.6v3.2" stroke="#6d4a9c" stroke-width="1.4" stroke-linecap="round" opacity=".62"/>',
    '<circle cx="12.3" cy="13.8" r=".95" fill="#fff7dd" opacity=".95"/><circle cx="38.4" cy="16.2" r=".8" fill="#fff7dd" opacity=".8"/>',
    '</svg>',
  ].join('');

  const SUN = [
    '<svg class="welcome-sun" viewBox="0 0 64 64" aria-hidden="true">',
    '<g fill="none" stroke="#d4914b" stroke-width="2" stroke-linecap="round">',
    '<path d="M32 5v5M32 27v5M16 18l3.4 3.4M44.6 21.4 48 18M10 32h5M49 32h5" opacity=".78"/>',
    '<path d="M18.2 8.9 21 12.2M46 12.2l2.8-3.3" opacity=".55"/>',
    '</g>',
    '<circle cx="32" cy="27.5" r="12" fill="#e9ae5b"/>',
    '<circle cx="32" cy="27.5" r="9" fill="#f9d88e"/>',
    '<path d="M32 19.3l1.95 5.35L39.3 26.6l-5.35 1.95L32 33.9l-1.95-5.35-5.35-1.95 5.35-1.95L32 19.3Z" fill="#fff3cb"/>',
    '<path d="M6 46.2c5.2-4.7 10.4-4.7 15.6 0s10.4 4.7 15.6 0 10.4-4.7 15.6 0 5.2 3.1 5.2 3.1" fill="none" stroke="#3c8b7c" stroke-width="2.3" stroke-linecap="round"/>',
    '<path d="M12 54.4c4-3.3 8-3.3 12 0s8 3.3 12 0 8-3.3 12 0 4 2.3 4 2.3" fill="none" stroke="#67a99a" stroke-width="1.8" stroke-linecap="round" opacity=".7"/>',
    '</svg>',
  ].join('');

  const REPLY_ICON = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8.2 4.2 3.8 8.5l4.4 4.2M4.2 8.5h5.7c3.7 0 6 2.1 6 5.9" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const SMILE_ICON = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.8" fill="none" stroke="currentColor" stroke-width="1.45"/><circle cx="7.55" cy="8.3" r=".9" fill="currentColor"/><circle cx="12.45" cy="8.3" r=".9" fill="currentColor"/><path d="M7 11.4c.9 1.6 1.9 2.3 3 2.3s2.1-.7 3-2.3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
  const LOADING_HTML = '<div class="loading-state"><span class="loading-orbit" aria-hidden="true"><i></i><i></i><i></i></span><p>小屋里的灯正在亮起来…</p></div>';
  const timeFmt = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  const state = {
    members: [], messages: [], latestSeq: 0, loaded: false, loading: true, loadError: null,
    pending: null, replyTo: null, sending: false, connected: false, hadConnection: false,
    unread: 0, fresh: new Set(), popover: null, reacting: new Set(), reconnectTimer: null, es: null,
    lastFocusBeforeSheet: null,
  };

  const els = {};
  function cacheEls() {
    for (const id of ['app', 'rosterList', 'mobileRosterList', 'messageScroller', 'messageList', 'typingArea',
      'newMessagesBtn', 'newMessagesText', 'composerZone', 'composerForm', 'replyBanner', 'replyBannerText',
      'replyCancelBtn', 'composer', 'recipientHint', 'recipientText', 'sendButton', 'sendButtonLabel', 'presenceList',
      'threadFocus', 'roomStats', 'mobileRosterBtn', 'mobileSheetBackdrop', 'mobileRosterSheet', 'mobileSheetClose',
      'toastRegion', 'popoverRoot', 'liveLabel', 'livePillLabel']) {
      els[id] = document.getElementById(id);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Small rendering helpers                                             */
  /* ------------------------------------------------------------------ */
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const normName = (member) => member?.name || '屋里的人';
  function memberById(id) {
    return state.members.find((m) => m.id === id) || MEMBER_FALLBACK[id] || { id, name: '屋里的人', kind: 'agent', tone: 'amber', role: '' };
  }
  function avatarHtml(member) {
    const tone = ['amber', 'blue', 'violet', 'coral'].includes(member?.tone) ? member.tone : 'amber';
    const inside = tone === 'coral' ? '<span class="avatar-glyph" aria-hidden="true">你</span>' : (tone === 'blue' ? WHALE : (tone === 'violet' ? FAN : LANTERN));
    return `<span class="avatar avatar--${tone}" aria-hidden="true">${inside}</span>`;
  }
  function excerpt(text, max = 80) {
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
    return clean.length > max ? `${clean.slice(0, max)}…` : clean;
  }
  function richTextHtml(text) {
    const raw = String(text ?? '');
    const re = /(https?:\/\/[^\s<>"']+|@[ \t]*(?:DeepSeek|大肥鱼|千问|Qwen))/gi;
    let out = '';
    let last = 0;
    for (const match of raw.matchAll(re)) {
      out += esc(raw.slice(last, match.index));
      const token = match[0];
      if (token.startsWith('@')) {
        out += `<span class="mention">${esc(token)}</span>`;
      } else {
        let url = token;
        let tail = '';
        while (/[.,;:!?，。！？；：、)）】》]$/.test(url)) { tail = url.slice(-1) + tail; url = url.slice(0, -1); }
        if (/^https?:\/\/\S+$/i.test(url)) out += `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>${esc(tail)}`;
        else out += esc(token);
      }
      last = match.index + token.length;
    }
    return out + esc(raw.slice(last));
  }
  function dayKey(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }
  function dateLabel(ts) {
    const d = new Date(ts);
    const now = new Date();
    const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((start(now) - start(d)) / 86400000);
    const monthDay = `${d.getMonth() + 1}月${d.getDate()}日`;
    const year = d.getFullYear() !== now.getFullYear() ? `${d.getFullYear()}年` : '';
    if (diff === 0) return `今天 · ${monthDay} ${WEEKDAYS[d.getDay()]}`;
    if (diff === 1) return `昨天 · ${monthDay} ${WEEKDAYS[d.getDay()]}`;
    if (diff > 1 && diff < 7) return `${WEEKDAYS[d.getDay()]} · ${monthDay}`;
    return `${year}${monthDay} ${WEEKDAYS[d.getDay()]}`;
  }
  function formatTime(ts) {
    try { return timeFmt.format(new Date(ts)); } catch { return ''; }
  }
  function presenceInfo(member) {
    if (member.kind === 'human') return { state: 'online', short: '在线', railShort: '在屋里', detail: '正看着这间小屋' };
    const raw = member.presence || {};
    const st = ['idle', 'thinking', 'offline'].includes(raw.state) ? raw.state : 'offline';
    if (st === 'thinking') return { state: st, short: '思考中', railShort: '正在想', detail: raw.detail || '正在想怎么接话…' };
    if (st === 'idle') return { state: st, short: '在屋里', railShort: '在屋里', detail: raw.detail || '在屋里，随时可以叫它' };
    return { state: 'offline', short: '休息中', railShort: '离线', detail: '暂时没连上，等它回来' };
  }
  function orderedMembers() {
    return [...state.members].sort((a, b) => {
      const ia = ORDER.indexOf(a.id), ib = ORDER.indexOf(b.id);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Presence, roster, right rail                                        */
  /* ------------------------------------------------------------------ */
  function rosterItemHtml(member) {
    const info = presenceInfo(member);
    return `<li class="roster-person roster-person--${esc(member.tone || 'amber')}" data-member="${esc(member.id)}">
      <span class="roster-avatar-wrap">${avatarHtml(member)}<i class="presence-dot" data-state="${info.state}" aria-hidden="true"></i></span>
      <span class="roster-copy"><span class="roster-name">${esc(normName(member))}</span><span class="roster-role">${esc(member.role || '')}</span></span>
      <span class="roster-state" data-state="${info.state}" aria-label="状态：${info.short}">${info.short}</span>
    </li>`;
  }
  function renderRoster() {
    const html = orderedMembers().map(rosterItemHtml).join('');
    els.rosterList.innerHTML = html;
    els.mobileRosterList.innerHTML = html;
  }
  function renderPresenceRail() {
    els.presenceList.innerHTML = orderedMembers().map((member) => {
      const info = presenceInfo(member);
      return `<div class="presence-row presence-row--${esc(member.tone || 'amber')}${info.state === 'thinking' ? ' presence-row--thinking' : ''}" data-member="${esc(member.id)}">
        ${avatarHtml(member)}
        <div class="presence-copy"><div class="presence-name-line">${esc(normName(member))}</div><p title="${esc(info.detail)}">${esc(info.detail)}</p></div>
        <span class="presence-chip" data-state="${info.state}">${info.railShort}</span>
      </div>`;
    }).join('');
  }
  function renderTyping() {
    const wasNear = isNearBottom(170);
    const thinking = orderedMembers().filter((m) => m.kind === 'agent' && presenceInfo(m).state === 'thinking');
    els.typingArea.innerHTML = thinking.map((member) => {
      const info = presenceInfo(member);
      return `<div class="typing-row typing-row--${esc(member.tone || 'amber')}" data-member="${esc(member.id)}">
        ${avatarHtml(member)}<span class="typing-name">${esc(normName(member))} · ${esc(info.detail.replace(/[…\.]+$/, ''))}…</span>
        <span class="typing-dots" aria-hidden="true"><i></i><i></i><i></i></span>
      </div>`;
    }).join('');
    if (thinking.length && wasNear) requestAnimationFrame(() => { if (isNearBottom(220)) scrollToBottom(false); });
  }
  function renderPresence() {
    renderRoster();
    renderPresenceRail();
    renderTyping();
  }
  function renderStats() {
    const spoken = state.messages.filter((m) => m.kind !== 'welcome');
    const total = spoken.filter((m) => m.senderId !== 'system').length;
    els.roomStats.textContent = total === 0
      ? '4 位居民 · 等你起个头 · 都在这台电脑'
      : `屋檐下 4 位居民 · 已经聊了 ${total} 句 · 都住在这台电脑`;
  }
  function renderThreadFocus() {
    const spoken = state.messages.filter((m) => m.kind !== 'welcome' && m.senderId !== 'system');
    if (!spoken.length) {
      els.threadFocus.innerHTML = '<div class="thread-empty"><strong>还没人开口。</strong>说第一句话吧，三位都在这张桌边等着。</div>';
      return;
    }
    const last = spoken[spoken.length - 1];
    const root = last.rootId || last.id;
    const thread = spoken.filter((m) => m.rootId === root || m.id === root).sort((a, b) => a.seq - b.seq);
    const recent = thread.slice(-3);
    const participants = [...new Set(thread.map((m) => normName(memberById(m.senderId))))];
    els.threadFocus.innerHTML = `<ol class="thread-list" aria-label="最近一串对话">
      ${recent.map((m) => {
        const member = memberById(m.senderId);
        return `<li class="thread-step thread-step--${esc(member.tone || 'amber')}"><span class="thread-bullet" aria-hidden="true"></span><div>
          <div class="thread-speaker">${esc(normName(member))}<time datetime="${new Date(m.ts).toISOString()}">${formatTime(m.ts)}</time></div>
          <p class="thread-text">${esc(excerpt(m.text, 110))}</p>
        </div></li>`;
      }).join('')}
    </ol><div class="thread-foot"><span>${thread.length > 1 ? `这一串已经 ${thread.length} 句` : '刚刚起个头'}</span><span>${esc(participants.join('、'))}</span></div>`;
  }

  /* ------------------------------------------------------------------ */
  /* Conversation                                                        */
  /* ------------------------------------------------------------------ */
  function reactionsFor(message) {
    const entries = Object.entries(message.reactions || {}).filter(([emoji, ids]) => REACTIONS.includes(emoji) && Array.isArray(ids) && ids.length);
    if (!entries.length) return '';
    return `<div class="message-reactions">${entries.map(([emoji, ids]) => {
      const mine = ids.includes('you');
      return `<button type="button" class="reaction-chip${mine ? ' is-mine' : ''}" data-action="toggle-reaction" data-id="${esc(message.id)}" data-emoji="${esc(emoji)}" aria-pressed="${mine}" aria-label="${mine ? '收回' : '添上'}对这条消息的 ${esc(emoji)} 表情，当前 ${ids.length} 个">${emoji}<span class="reaction-count">${ids.length}</span></button>`;
    }).join('')}</div>`;
  }
  function welcomeHtml(message) {
    const raw = String(message.text || '小屋亮灯了。');
    const stop = raw.indexOf('。');
    const title = stop >= 0 ? raw.slice(0, stop + 1) : '小屋亮灯了。';
    const body = stop >= 0 ? raw.slice(stop + 1).trim() : raw;
    return `<article class="welcome-card" data-message-id="${esc(message.id)}" aria-label="小屋欢迎语">
      ${SUN}<p class="welcome-kicker">Our little house · welcome home</p>
      <h3>${esc(title)}</h3>${body ? `<p class="welcome-text">${esc(body)}</p>` : ''}
      <div class="welcome-meta"><span><i></i>只住在这台电脑</span><span><i></i>四位居民，一张桌子</span><span><i></i>说话，都算数</span></div>
    </article>`;
  }
  function replyRefHtml(message) {
    if (!message.replyTo) return '';
    const target = state.messages.find((m) => m.id === message.replyTo);
    if (!target) return '';
    const who = normName(memberById(target.senderId));
    return `<button type="button" class="reply-ref" data-action="jump" data-target="${esc(target.id)}" title="看看这句在说什么" aria-label="查看被回应的消息：${esc(who)}，${esc(excerpt(target.text, 56))}">${REPLY_ICON}<span class="reply-ref-name">回应 ${esc(who)}</span><span class="reply-ref-text">${esc(excerpt(target.text, 52))}</span></button>`;
  }
  function messageHtml(message) {
    const member = memberById(message.senderId);
    const id = esc(message.id);
    const fresh = state.fresh.has(message.id) ? ' message--enter' : '';
    const piece = message.senderType === 'agent' || AGENT_IDS.includes(message.senderId) ? (message.kind === 'intro' ? '<span class="message-kicker">刚到小屋</span>' : '') : '';
    return `<article class="message message--${esc(message.senderId)}${fresh}" data-message-id="${id}" tabindex="-1" aria-label="${esc(normName(member))}的消息">
      <div class="message-avatar">${avatarHtml(member)}</div>
      <div class="message-body">
        <div class="message-meta"><span class="message-author">${esc(normName(member))}</span>${piece}<time datetime="${new Date(message.ts).toISOString()}">${formatTime(message.ts)}</time></div>
        ${replyRefHtml(message)}
        <div class="message-bubble">${richTextHtml(message.text)}</div>
        <div class="message-footer">
          <div class="message-actions">
            <button type="button" class="msg-action" data-action="reply" data-id="${id}" aria-label="接${esc(normName(member))}这句话" title="引用这句话，接着聊">${REPLY_ICON}<span>接话</span></button>
            <button type="button" class="msg-action" data-action="react" data-id="${id}" aria-haspopup="dialog" aria-expanded="false" aria-label="给${esc(normName(member))}这条消息一个表情" title="给一个表情">${SMILE_ICON}<span>表情</span></button>
          </div>
          ${reactionsFor(message)}
        </div>
      </div>
    </article>`;
  }
  function pendingHtml(pending) {
    const member = memberById('you');
    return `<article class="message message--you message--pending" data-pending-id="${esc(pending.clientId)}" aria-label="你的消息正在发送">
      <div class="message-avatar">${avatarHtml(member)}</div>
      <div class="message-body">
        <div class="message-meta"><span class="message-author">你</span><span class="pending-status">发送中<i></i><i></i><i></i></span></div>
        ${pending.replyTo && state.messages.some((m) => m.id === pending.replyTo) ? replyRefHtml({ replyTo: pending.replyTo }) : ''}
        <div class="message-bubble">${richTextHtml(pending.text)}</div>
      </div>
    </article>`;
  }
  function renderMessages({ forceBottom = false, smooth = false } = {}) {
    const scroller = els.messageScroller;
    const near = isNearBottom(130);
    const previousTop = scroller.scrollTop;
    let html = '';
    let lastDay = null;
    let showedChat = false;
    for (const message of state.messages) {
      if (message.kind === 'welcome') { html += welcomeHtml(message); lastDay = dayKey(message.ts); continue; }
      const key = dayKey(message.ts);
      if (!showedChat || key !== lastDay) { html += `<div class="day-divider" role="separator"><span>${esc(dateLabel(message.ts))}</span></div>`; lastDay = key; showedChat = true; }
      html += messageHtml(message);
    }
    if (state.pending && !state.pending.acked) html += pendingHtml(state.pending);
    if (state.loading) html = LOADING_HTML;
    els.messageList.innerHTML = html;
    state.fresh.clear();
    renderThreadFocus();
    renderStats();
    const behavior = smooth && !reduceMotion;
    if (forceBottom || near) {
      if (behavior) requestAnimationFrame(() => scrollToBottom(true));
      else scrollToBottom(false);
    } else {
      scroller.scrollTop = previousTop;
    }
    updateNewMessagesButton();
  }
  function isNearBottom(threshold = 110) {
    const s = els.messageScroller;
    return s.scrollHeight - s.scrollTop - s.clientHeight <= threshold;
  }
  function scrollToBottom(behavior = false) {
    const s = els.messageScroller;
    if (behavior && typeof s.scrollTo === 'function') s.scrollTo({ top: s.scrollHeight, behavior: 'smooth' });
    else s.scrollTop = s.scrollHeight;
  }
  function updateNewMessagesButton() {
    els.newMessagesBtn.hidden = state.unread <= 0;
    els.newMessagesText.textContent = state.unread === 1 ? '有 1 条新消息' : `有 ${state.unread} 条新消息`;
  }
  function renderLoadError() {
    els.messageList.innerHTML = `<div class="load-error"><strong>小屋还没亮起来</strong><p>${esc(state.loadError || '一时没联系上本机的小屋服务。')}</p><button type="button" data-action="retry-load">再敲一次门</button></div>`;
  }

  /* ------------------------------------------------------------------ */
  /* API + live sync                                                     */
  /* ------------------------------------------------------------------ */
  async function requestJson(url, options = {}) {
    let response;
    try {
      response = await fetch(url, { cache: 'no-store', ...options });
    } catch {
      throw new Error('没有连上本机的小屋，请看看服务是否还开着');
    }
    let data = null;
    try { data = await response.json(); } catch { /* handled below */ }
    if (!response.ok) throw new Error(data?.error || `小屋没有答应这个请求（${response.status}）`);
    return data;
  }
  function humanPost(path, body) {
    return requestJson(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TongYou-Client': 'web' },
      body: JSON.stringify(body),
    });
  }
  function applySnapshot(data, { initial = false } = {}) {
    const previousIds = new Set(state.messages.map((m) => m.id));
    const previousLatest = state.latestSeq;
    const nearBefore = isNearBottom(150);
    if (Array.isArray(data.members)) state.members = data.members;
    if (initial) {
      state.messages = Array.isArray(data.messages) ? [...data.messages] : [];
    } else {
      const snapshot = Array.isArray(data.messages) ? [...data.messages] : [];
      const snapshotIds = new Set(snapshot.map((m) => m.id));
      const localNewer = state.messages.filter((m) => !snapshotIds.has(m.id) && m.seq > Number(data.latestSeq || 0));
      state.messages = [...snapshot, ...localNewer].sort((a, b) => a.seq - b.seq);
    }
    state.latestSeq = Math.max(Number(data.latestSeq) || 0, ...state.messages.map((m) => m.seq || 0));
    state.fresh.clear();
    if (state.pending && !state.pending.acked) {
      const landed = state.messages.find((m) => m.senderId === 'you' && m.text === state.pending.text && m.ts >= state.pending.createdAt - 2000);
      if (landed) state.pending = null;
    }
    if (state.replyTo && !state.messages.some((m) => m.id === state.replyTo)) state.replyTo = null;
    state.loaded = true; state.loading = false; state.loadError = null;
    renderPresence();
    renderReplyBanner();
    renderMessages({ forceBottom: initial || nearBefore, smooth: !initial && nearBefore && !reduceMotion });
    if (!initial && !nearBefore) {
      const incoming = state.messages.filter((m) => m.seq > previousLatest && !previousIds.has(m.id) && m.senderId !== 'you').length;
      if (incoming > 0) { state.unread += incoming; updateNewMessagesButton(); }
    }
  }
  async function resync() {
    try {
      const data = await requestJson('/api/state');
      applySnapshot(data, { initial: false });
    } catch (error) {
      // EventSource keeps trying; the header pill already shows that live sync is interrupted.
      if (!state.connected) console.debug('同游：稍后再同步', error.message);
    }
  }
  async function loadRoom() {
    state.loading = true; state.loadError = null;
    if (!state.messages.length) renderMessages();
    try {
      const data = await requestJson('/api/state');
      state.loading = false;
      applySnapshot(data, { initial: true });
      els.app.dataset.ready = 'true';
      connectEvents();
    } catch (error) {
      state.loading = false; state.loadError = error.message || '一时没联系上本机的小屋服务。';
      applyConnectionUi(false, true);
      els.app.dataset.connection = 'offline';
      els.app.dataset.ready = 'true';
      renderLoadError();
    }
  }

  function applyConnectionUi(connected, failed = false) {
    els.app.dataset.connection = connected ? 'online' : 'offline';
    els.liveLabel.textContent = connected ? '实时同看' : (failed ? '还没连上小屋' : '正在接回小屋…');
    els.livePillLabel.textContent = connected ? 'LIVE' : (failed ? 'OFFLINE' : 'RECONNECT');
  }
  function setConnection(next) {
    const prev = state.connected;
    state.connected = next;
    applyConnectionUi(next);
    if (next) {
      if (state.hadConnection && !prev) toast('又接上小屋了，大家的动静会继续同步。', 'warm');
      state.hadConnection = true;
    } else if (prev && state.hadConnection) {
      toast('实时连线抖了一下，正在接回来…', 'warm');
    }
  }
  function connectEvents() {
    clearTimeout(state.reconnectTimer);
    const old = state.es;
    state.es = null;
    if (old) { try { old.close(); } catch { /* ignore */ } }
    let es;
    try { es = new EventSource('/api/events'); } catch { scheduleReconnect(); return; }
    state.es = es;
    es.onopen = () => {
      if (state.es !== es) return;
      setConnection(true);
      void resync();
    };
    es.addEventListener('update', (event) => {
      if (state.es !== es) return;
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      handleServerEvent(data);
    });
    es.onerror = () => {
      if (state.es !== es) return;
      setConnection(false);
      if (es.readyState === 2) scheduleReconnect();
    };
  }
  function scheduleReconnect() {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = setTimeout(() => { if (!state.es || state.es.readyState === 2) connectEvents(); }, 2500);
  }
  function handleServerEvent(data) {
    if (!data || typeof data !== 'object') return;
    if (data.type === 'message' && data.message) receiveServerMessage(data.message, 'sse');
    else if (data.type === 'reaction' && data.messageId) {
      const target = state.messages.find((m) => m.id === data.messageId);
      if (target) { target.reactions = data.reactions || {}; if (state.popover?.messageId === target.id) closePopover(false); renderMessages({ forceBottom: false }); }
    } else if (data.type === 'presence' && data.agentId) {
      const member = state.members.find((m) => m.id === data.agentId);
      if (member) { member.presence = data.presence || { state: 'offline', detail: '' }; renderPresence(); }
    } else if (data.type === 'hello') {
      if (Number(data.latestSeq) > state.latestSeq) void resync();
    }
  }
  function receiveServerMessage(message, origin) {
    if (!message || typeof message.id !== 'string') return;
    const existing = state.messages.find((m) => m.id === message.id);
    if (existing) {
      existing.reactions = message.reactions || existing.reactions;
      renderMessages({ forceBottom: false });
      return;
    }
    const nearBefore = isNearBottom(150);
    const isOwn = message.senderId === 'you';
    if (state.pending && !state.pending.acked && isOwn && message.text === state.pending.text && message.ts >= state.pending.createdAt - 2000) state.pending.acked = true;
    state.messages.push(message);
    state.messages.sort((a, b) => a.seq - b.seq);
    state.latestSeq = Math.max(state.latestSeq, message.seq || 0);
    state.fresh.add(message.id);
    const follow = isOwn || nearBefore;
    renderMessages({ forceBottom: follow, smooth: true });
    if (!isOwn && !nearBefore) { state.unread += 1; updateNewMessagesButton(); }
  }

  /* ------------------------------------------------------------------ */
  /* Composer, local reply and reactions                                 */
  /* ------------------------------------------------------------------ */
  function updateComposerSpace() {
    if (!els.composerZone) return;
    els.app.style.setProperty('--composer-space', `${Math.ceil(els.composerZone.getBoundingClientRect().height)}px`);
  }
  function autoGrow() {
    const ta = els.composer;
    ta.style.height = 'auto';
    const wanted = Math.max(35, Math.min(ta.scrollHeight, 176));
    ta.style.height = `${wanted}px`;
    ta.style.overflowY = ta.scrollHeight > 176 ? 'auto' : 'hidden';
  }
  function updateSendButton() {
    if (!els.composer || !els.sendButton) return;
    els.sendButton.disabled = state.sending || !els.composer.value.trim();
    els.sendButton.classList.toggle('is-sending', state.sending);
    if (els.sendButtonLabel) els.sendButtonLabel.textContent = state.sending ? '发送中' : '发送';
  }
  function mentionedByDraft(text) {
    const ds = /@\s*deepseek(?![a-z0-9_])/i.test(text) || /(?<![a-z0-9_])deepseek(?![a-z0-9_])/i.test(text);
    const fish = /@\s*大肥鱼/.test(text) || /大肥鱼/.test(text);
    const qwen = /@\s*(?:千问|qwen(?![a-z0-9_]))/i.test(text) || /千问/.test(text) || /(?<![a-z0-9_])qwen(?![a-z0-9_])/i.test(text);
    return { ds, fish, qwen };
  }
  function updateRecipientHint() {
    const draft = els.composer.value;
    const { ds, fish, qwen } = mentionedByDraft(draft);
    const named = [];
    if (ds) named.push({ id: 'deepseek', name: 'DeepSeek' });
    if (fish) named.push({ id: 'dafeiyu', name: '大肥鱼' });
    if (qwen) named.push({ id: 'qwen', name: '千问' });
    let mode = 'open';
    let label = '不点名：三位都会收到';
    if (named.length === 3) { mode = 'all-named'; label = '会同时叫到 DeepSeek、大肥鱼和千问'; }
    else if (named.length === 2) { mode = 'both-named'; label = `会同时叫到 ${named[0].name} 和 ${named[1].name}`; }
    else if (named.length === 1) { mode = named[0].id; label = `只叫 ${named[0].name} 来接话`; }
    else {
      const target = state.replyTo ? state.messages.find((m) => m.id === state.replyTo) : null;
      if (target && AGENT_IDS.includes(target.senderId)) {
        mode = target.senderId;
        label = `正在接 ${normName(memberById(target.senderId))} 的话，${normName(memberById(target.senderId))} 会收到`;
      }
    }
    els.recipientHint.dataset.mode = mode;
    els.recipientText.textContent = label;
  }
  function renderReplyBanner() {
    const target = state.replyTo ? state.messages.find((m) => m.id === state.replyTo) : null;
    if (!target) { els.replyBanner.hidden = true; els.replyBannerText.textContent = ''; }
    else {
      els.replyBanner.hidden = false;
      els.replyBannerText.textContent = `回应 ${normName(memberById(target.senderId))}：${excerpt(target.text, 64)}`;
    }
    updateRecipientHint();
    requestAnimationFrame(updateComposerSpace);
  }
  function setReply(messageId) {
    if (!state.messages.some((m) => m.id === messageId)) return;
    state.replyTo = messageId;
    closePopover(false);
    renderReplyBanner();
    els.composer.focus({ preventScroll: true });
  }
  function cancelReply() {
    state.replyTo = null;
    renderReplyBanner();
    els.composer.focus({ preventScroll: true });
  }
  function insertMention(name) {
    const token = `@${name} `;
    const ta = els.composer;
    const start = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
    const end = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : ta.value.length;
    const before = ta.value.slice(0, start);
    const after = ta.value.slice(end);
    const prefix = before && !/[\s]$/.test(before) ? ' ' : '';
    const suffix = after && !/^[\s，。！？,.!?]/.test(after) ? ' ' : '';
    ta.value = `${before}${prefix}${token}${suffix}${after}`;
    const caret = before.length + prefix.length + token.length + (suffix && !/^[\s]$/.test(suffix) ? 0 : 0);
    // Put the caret after the inserted mention (before an optional separating space is fine).
    ta.setSelectionRange(caret, caret);
    ta.focus({ preventScroll: true });
    onComposerChanged();
  }
  function onComposerChanged() {
    autoGrow(); updateSendButton(); updateRecipientHint(); updateComposerSpace();
  }
  async function sendCurrentDraft() {
    if (state.sending) return;
    const text = els.composer.value.trim();
    if (!text) {
      els.composerForm.classList.remove('is-nudged'); void els.composerForm.offsetWidth; els.composerForm.classList.add('is-nudged');
      els.composer.focus(); return;
    }
    const replyTo = state.replyTo;
    const clientId = `web-${Date.now().toString(36)}-${(crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2))}`;
    state.sending = true;
    state.pending = { clientId, text, replyTo, createdAt: Date.now(), acked: false };
    state.replyTo = null;
    els.composer.value = '';
    updateSendButton(); autoGrow(); renderReplyBanner(); updateComposerSpace();
    renderMessages({ forceBottom: true, smooth: true });
    try {
      const result = await humanPost('/api/messages', { text, clientId, ...(replyTo ? { replyTo } : {}) });
      const mine = state.pending && state.pending.clientId === clientId ? state.pending : null;
      state.pending = null;
      if (result?.message) receiveServerMessage(result.message, 'post');
      else if (!mine?.acked) void resync();
    } catch (error) {
      const mine = state.pending && state.pending.clientId === clientId ? state.pending : null;
      if (mine?.acked) { state.pending = null; renderMessages({ forceBottom: true }); }
      else {
        state.pending = null;
        if (!els.composer.value.trim()) {
          els.composer.value = text;
          if (replyTo) state.replyTo = replyTo;
        }
        renderReplyBanner();
        onComposerChanged();
        renderMessages({ forceBottom: true });
        toast(`没发出去：${error.message}。话还留在输入框里。`, 'error');
      }
    } finally {
      state.sending = false;
      updateSendButton();
      if (!els.composer.value.trim()) els.composer.focus({ preventScroll: true });
    }
  }
  async function toggleReaction(messageId, emoji) {
    if (!REACTIONS.includes(emoji)) return;
    const target = state.messages.find((m) => m.id === messageId);
    if (!target) return;
    const key = `${messageId}|${emoji}`;
    if (state.reacting.has(key)) return;
    state.reacting.add(key);
    try {
      const result = await humanPost(`/api/messages/${encodeURIComponent(messageId)}/reactions`, { emoji });
      const current = state.messages.find((m) => m.id === messageId);
      if (current && result?.reactions) {
        current.reactions = result.reactions;
        if (state.messages.filter((m) => m.id === messageId).length > 1) current.reactions = result.reactions;
        renderMessages({ forceBottom: false });
      }
    } catch (error) {
      toast(`表情没送到：${error.message}`, 'error');
    } finally {
      state.reacting.delete(key);
    }
  }
  function closePopover(restoreFocus = false) {
    if (!state.popover) return;
    const { el, anchor } = state.popover;
    state.popover = null;
    el.remove();
    if (anchor && anchor.isConnected) {
      anchor.setAttribute('aria-expanded', 'false');
      if (restoreFocus) anchor.focus({ preventScroll: true });
    }
  }
  function positionPopover() {
    if (!state.popover) return;
    const { anchor, el } = state.popover;
    if (!anchor.isConnected) { closePopover(false); return; }
    const a = anchor.getBoundingClientRect();
    const p = el.getBoundingClientRect();
    const margin = 8, gap = 8;
    const left = Math.min(Math.max(margin, a.left + a.width / 2 - p.width / 2), window.innerWidth - p.width - margin);
    let top = a.top - p.height - gap;
    if (top < margin) top = Math.min(window.innerHeight - p.height - margin, a.bottom + gap);
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  }
  function openReactionPopover(anchor, messageId) {
    const target = state.messages.find((m) => m.id === messageId);
    if (!target) return;
    closePopover(false);
    const el = document.createElement('div');
    el.className = 'reaction-popover';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', '给这条消息一个表情');
    el.innerHTML = REACTIONS.map((emoji) => {
      const picked = Array.isArray(target.reactions?.[emoji]) && target.reactions[emoji].includes('you');
      return `<button type="button" class="reaction-option${picked ? ' is-picked' : ''}" data-emoji="${esc(emoji)}" data-message-id="${esc(messageId)}" aria-label="用 ${esc(emoji)} 回应" aria-pressed="${picked}" title="${esc(emoji)}">${emoji}</button>`;
    }).join('');
    els.popoverRoot.replaceChildren(el);
    state.popover = { anchor, el, messageId };
    anchor.setAttribute('aria-expanded', 'true');
    positionPopover();
    const first = el.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }
  function jumpToMessage(messageId) {
    const target = els.messageList.querySelector(`[data-message-id="${messageId}"]`);
    if (!target) return;
    target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    target.classList.remove('is-highlight');
    void target.offsetWidth;
    target.classList.add('is-highlight');
    window.setTimeout(() => target.classList.remove('is-highlight'), 1800);
  }
  function toast(message, kind = 'info') {
    const item = document.createElement('div');
    item.className = `toast toast--${kind === 'error' ? 'error' : kind === 'warm' ? 'warm' : 'info'}`;
    item.textContent = message;
    els.toastRegion.append(item);
    while (els.toastRegion.children.length > 3) els.toastRegion.firstElementChild.remove();
    setTimeout(() => { item.classList.add('is-leaving'); setTimeout(() => item.remove(), 220); }, 3900);
  }

  /* ------------------------------------------------------------------ */
  /* Mobile roster sheet                                                 */
  /* ------------------------------------------------------------------ */
  function openMobileRoster() {
    state.lastFocusBeforeSheet = document.activeElement;
    els.mobileSheetBackdrop.hidden = false;
    els.mobileRosterSheet.hidden = false;
    els.mobileRosterBtn.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => els.mobileSheetClose.focus({ preventScroll: true }));
  }
  function closeMobileRoster(restore = true) {
    if (els.mobileRosterSheet.hidden) return;
    els.mobileSheetBackdrop.hidden = true;
    els.mobileRosterSheet.hidden = true;
    els.mobileRosterBtn.setAttribute('aria-expanded', 'false');
    if (restore && els.mobileRosterBtn.offsetParent !== null) els.mobileRosterBtn.focus({ preventScroll: true });
  }

  /* ------------------------------------------------------------------ */
  /* Events                                                              */
  /* ------------------------------------------------------------------ */
  function bindEvents() {
    els.composer.addEventListener('input', onComposerChanged);
    els.composer.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        if (!state.sending) els.composerForm.requestSubmit();
      }
    });
    els.composerForm.addEventListener('submit', (event) => { event.preventDefault(); void sendCurrentDraft(); });
    document.querySelectorAll('.mention-chip').forEach((chip) => chip.addEventListener('click', () => insertMention(chip.dataset.mention)));
    els.replyCancelBtn.addEventListener('click', cancelReply);

    els.messageList.addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      if (!button || !els.messageList.contains(button)) return;
      const action = button.dataset.action;
      if (action === 'retry-load') { void loadRoom(); return; }
      if (action === 'jump') { jumpToMessage(button.dataset.target); return; }
      if (action === 'reply') { setReply(button.dataset.id); return; }
      if (action === 'react') {
        if (state.popover?.anchor === button) closePopover(false);
        else openReactionPopover(button, button.dataset.id);
        return;
      }
      if (action === 'toggle-reaction') { closePopover(false); void toggleReaction(button.dataset.id, button.dataset.emoji); }
    });
    els.popoverRoot.addEventListener('click', (event) => {
      const option = event.target.closest('.reaction-option');
      if (!option || !state.popover) return;
      const { messageId } = state.popover;
      const emoji = option.dataset.emoji;
      closePopover(false);
      void toggleReaction(messageId, emoji);
    });
    els.newMessagesBtn.addEventListener('click', () => {
      state.unread = 0; updateNewMessagesButton(); scrollToBottom(!reduceMotion);
    });
    els.messageScroller.addEventListener('scroll', () => {
      if (state.unread > 0 && isNearBottom(100)) { state.unread = 0; updateNewMessagesButton(); }
      if (state.popover) closePopover(false);
    }, { passive: true });
    els.messageScroller.addEventListener('wheel', () => { if (state.popover) closePopover(false); }, { passive: true });

    document.addEventListener('pointerdown', (event) => {
      if (!state.popover) return;
      if (state.popover.el.contains(event.target) || state.popover.anchor.contains(event.target)) return;
      closePopover(false);
    }, true);
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (state.popover) { closePopover(true); return; }
      if (!els.mobileRosterSheet.hidden) { event.preventDefault(); closeMobileRoster(true); }
    });
    window.addEventListener('resize', () => {
      if (state.popover) positionPopover();
      updateComposerSpace();
      if (window.innerWidth > 820 && !els.mobileRosterSheet.hidden) closeMobileRoster(false);
    });
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(updateComposerSpace);
      observer.observe(els.composerZone);
      observer.observe(els.composerForm);
    }
    window.addEventListener('online', () => { if (state.loaded) { void resync(); if (!state.es) connectEvents(); } });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.loaded) void resync(); });

    els.mobileRosterBtn.addEventListener('click', openMobileRoster);
    els.mobileSheetClose.addEventListener('click', () => closeMobileRoster(true));
    els.mobileSheetBackdrop.addEventListener('click', () => closeMobileRoster(true));
  }

  function init() {
    cacheEls();
    if (!els.app) return;
    els.app.dataset.connection = 'connecting';
    state.members = ORDER.map((id) => ({ ...MEMBER_FALLBACK[id], presence: { state: 'offline', detail: '' } }));
    bindEvents();
    renderPresence();
    updateRecipientHint();
    updateSendButton();
    updateNewMessagesButton();
    updateComposerSpace();
    void loadRoom();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
