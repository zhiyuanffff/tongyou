/* 同游 · 协作间 — 只读旁观的本机协作台前端。
   纯原生 IIFE，无外部依赖。只发 GET 与 SSE，不写回任何东西。 */
(function () {
  'use strict';

  /* ============================================================
     常量
     ============================================================ */

  var STATE_URL = '/api/collab/state';
  var EVENTS_URL = '/api/collab/events';
  var POLL_INTERVAL = 30000;
  var EVENT_DEBOUNCE = 250;
  var FETCH_TIMEOUT = 12000;

  var VIEWS = ['handoffs', 'notes', 'files'];
  var FILTERS = ['all', 'code', 'deepseek', 'dafeiyu', 'qwen'];
  var FILTER_NAMES = { all: '全部', code: '只看代码', deepseek: 'DeepSeek', dafeiyu: '大肥鱼', qwen: '千问' };

  var PRESENCE_LABELS = { online: '在线', working: '正在想', away: '暂离', offline: '不在线', unknown: '状态未知' };
  var TYPE_LABELS = {
    welcome: '开场', note: '便条', question: '提问', answer: '答复', handoff: '递代码',
    proposal: '提议', review: '审阅', result: '结果'
  };
  var CONNECTION_TEXT = {
    live: 'LIVE 实时同看', connecting: '连线中…', reconnecting: '已断开 · 重连中',
    polling: '定时同步中', offline: '已离线'
  };
  var CONNECTION_TITLE = {
    live: '实时连接正常，有新内容会自动更新',
    connecting: '正在连接实时更新',
    reconnecting: '连接中断，正在自动重试',
    polling: '当前使用每 30 秒一次的定时同步',
    offline: '当前没有连接'
  };
  var VIEW_META = {
    handoffs: {
      kicker: '代码传书', title: '代码传书',
      desc: 'DeepSeek、大肥鱼和千问递出的每一封都在这里：摘要、代码和回执，原样摊开。'
    },
    notes: {
      kicker: '共享资料', title: '共享资料',
      desc: '同一份资料，谁读了都能补一笔。点开任意一份，看看全文和它走过的版本。'
    },
    files: {
      kicker: '共享文件', title: '共享文件',
      desc: '三位共用一套文件，改过什么、谁改的，都写在同一版里。点开即可读全文、拷走。'
    }
  };
  var FALLBACK_MEMBERS = [
    { id: 'deepseek', name: 'DeepSeek', role: '认真想，也认真接话', tone: 'amber', glyph: 'lantern' },
    { id: 'dafeiyu', name: '大肥鱼', role: '嘴馋，爱说短句', tone: 'blue', glyph: 'whale' },
    { id: 'qwen', name: '千问', role: '优雅靠谱的管家，也是小屋居民', tone: 'violet', glyph: 'fan' }
  ];
  var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  /* 静态、受信任的内联 SVG。动态数据永远只走 textContent。 */
  var AVATARS = {
    amber: [
      '<svg viewBox="0 0 48 48" aria-hidden="true">',
      '<circle cx="24" cy="24" r="24" fill="#f2d9a4"/>',
      '<path d="M24 4.8v5.2" stroke="#6d4a22" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>',
      '<rect x="18.2" y="9.3" width="11.6" height="4" rx="2" fill="#745024" opacity=".6"/>',
      '<path d="M15.3 22.2c0-7 4-11.2 8.7-11.2s8.7 4.2 8.7 11.2c0 6-3.8 10.5-8.7 12.3-4.9-1.8-8.7-6.3-8.7-12.3Z" fill="#c47a29"/>',
      '<path d="M19 22.4c0-4.5 2-6.9 5-6.9s5 2.4 5 6.9c0 3.7-2 6.4-5 8-3-1.6-5-4.3-5-8Z" fill="#ffe8ab"/>',
      '<path d="M24 17.5l1.55 4.2 3.75 1.45-3.75 1.35L24 28.9l-1.55-4.4-3.75-1.35 3.75-1.45L24 17.5Z" fill="#c57d2a"/>',
      '<rect x="19" y="34" width="10" height="3.2" rx="1.6" fill="#745024" opacity=".58"/>',
      '<path d="M24 37.2v4.4" stroke="#745024" stroke-width="1.7" stroke-linecap="round" opacity=".55"/>',
      '<circle cx="12.5" cy="13.2" r="1.1" fill="#fff8e4" opacity=".9"/><circle cx="37.1" cy="16" r=".9" fill="#fff8e4" opacity=".78"/>',
      '</svg>'
    ].join(''),
    blue: [
      '<svg viewBox="0 0 48 48" aria-hidden="true">',
      '<circle cx="24" cy="24" r="24" fill="#b8dfe8"/>',
      '<path d="M22.5 12.3c-.3-2.8.5-4.6 2.8-6.2M22.5 12.3c.3-2.6-.3-4.3-2.2-5.8" stroke="#347f96" stroke-width="1.55" stroke-linecap="round" fill="none"/>',
      '<circle cx="26.1" cy="4.7" r="1.25" fill="#448fa3"/><circle cx="18.7" cy="4.9" r="1.05" fill="#448fa3"/>',
      '<path d="M5.8 25.3c0-7.2 6.7-11 14-11 7.4 0 12.6 3.8 14.8 9l4.6-3.7c1.9-1.5 3.4-.7 3.1 1.5l-1.1 5.8c-.3 1.4-1.2 2.3-2.6 2.6l-3.7.7c-3.1 4.7-8.6 7-14.5 7-8 0-14.6-4.3-14.6-11.9Z" fill="#2b7c96"/>',
      '<path d="M9.3 29.8c4.4 4.2 12.3 5.4 20.1 2.4-2.7 3-5.8 4.1-9.8 4.1-4.6 0-8.8-2.1-10.3-6.5Z" fill="#8acbd8" opacity=".75"/>',
      '<path d="M14.8 34.2c3.4 1.8 7.5 2.4 11.7 1.6" stroke="#c2e6e8" stroke-width="1.15" stroke-linecap="round" fill="none" opacity=".6"/>',
      '<circle cx="15.5" cy="23.7" r="2" fill="#fffaf0"/><circle cx="15.9" cy="23.8" r=".94" fill="#184b5d"/>',
      '<path d="M10.1 28.4c2.6 2.2 5.6 2.5 8.2.8" stroke="#184f62" stroke-width="1.1" stroke-linecap="round" fill="none" opacity=".62"/>',
      '<path d="M37.4 20.8c2.1-.7 3.8-.3 5.2 1" stroke="#21677f" stroke-width="1.1" stroke-linecap="round" fill="none" opacity=".4"/>',
      '</svg>'
    ].join(''),
    violet: [
      '<svg viewBox="0 0 48 48" aria-hidden="true">',
      '<circle cx="24" cy="24" r="24" fill="#d9c9f2"/>',
      '<path d="M24 38.8 8.2 22.6c4.1-7 9.6-10.6 15.8-10.6s11.7 3.6 15.8 10.6L24 38.8Z" fill="#8b6bc4"/>',
      '<path d="M24 37.4 12.4 18c3.6-3.9 7.5-5.9 11.6-5.9S32 14.1 35.6 18L24 37.4Z" fill="#c3abe8" opacity=".9"/>',
      '<path d="M9.6 23.8c4-5.9 9-8.9 14.4-8.9s10.4 3 14.4 8.9" fill="none" stroke="#e7c67d" stroke-width="1.7" stroke-linecap="round"/>',
      '<path d="M24 37.8 15.7 20.1M24 37.8 19.7 17.3M24 37.8V15.1M24 37.8l4.3-20.5M24 37.8l8.3-17.7" stroke="#f9f4ff" stroke-width="1" stroke-linecap="round" opacity=".72"/>',
      '<circle cx="24" cy="38.6" r="2.2" fill="#e2bf6f"/>',
      '<path d="M24 40.6v3.2" stroke="#6d4a9c" stroke-width="1.4" stroke-linecap="round" opacity=".62"/>',
      '<circle cx="12.3" cy="13.8" r=".95" fill="#fff7dd" opacity=".95"/><circle cx="38.4" cy="16.2" r=".8" fill="#fff7dd" opacity=".8"/>',
      '</svg>'
    ].join('')
  };

  var ICONS = {
    spark: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.4c.5 4.1 3.2 6.8 7.4 7.4-4.2.6-6.9 3.3-7.4 7.6-.5-4.3-3.2-7-7.4-7.6 4.2-.6 6.9-3.3 7.4-7.4Z" fill="currentColor"/></svg>',
    routeArrow: '<svg class="route-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 10h12.5m0 0-4.4-4.4M16 10l-4.4 4.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    reply: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4.5 3.2 8.8l4.3 4.3M3.6 8.8h7.2c3.3 0 5.7 2.1 5.7 5.4v1.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    checkSingle: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.5 10.5 3.6 3.6 7.4-8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    checkDouble: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m2.8 10.6 3.2 3.2 6.2-6.8M8.2 13.8l1.4 1.3 7.2-8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    braces: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.2 6.2 3 10l4.2 3.8M12.8 6.2 17 10l-4.2 3.8" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    copy: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7" y="7" width="9.5" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v7A1.5 1.5 0 0 0 5.5 14H7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    check: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.2 10.6 3.6 3.6 8-8.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    alert: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 21 19.5H3L12 3.5Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 9.5v4.6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="16.7" r="1" fill="currentColor"/></svg>',
    refresh: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M16.3 8.2A6.7 6.7 0 1 0 16.7 12" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"/><path d="M16.8 4.2v4.2h-4.2" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    doc: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3h6l4 4v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 3v4h4M8 10.5h5M8 13.5h3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    arrowRight: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h11.5m0 0-4.3-4.3m4.3 4.3-4.3 4.3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    clock: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 6v4.3l2.8 1.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    history: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10a6 6 0 1 1 1.8 4.3M4 6.5V10h3.4" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 6.8V10l2.3 1.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    users: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="7.5" cy="7" r="2.7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M2.8 16.2c.4-2.8 2.2-4.3 4.7-4.3s4.3 1.5 4.7 4.3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M13 4.8a2.4 2.4 0 0 1 0 4.6M15 12.2c1.4.5 2.2 1.8 2.5 3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    lock: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4.5" y="8.8" width="11" height="8.2" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M7 8.8V6.6a3 3 0 0 1 6 0v2.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M10 12v2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    info: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.2" fill="none" stroke="currentColor" stroke-width="1.55"/><path d="M10 9v4.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="10" cy="6.4" r="1.05" fill="currentColor"/></svg>'
  };

  /* ============================================================
     运行状态
     ============================================================ */

  var state = {
    phase: 'loading',
    data: null,
    error: null,
    view: 'handoffs',
    filter: 'all',
    connection: 'connecting',
    syncError: false,
    esSupported: true,
    eventSource: null,
    lastEffectiveConnection: null,
    sig: { messages: '', notes: '', files: '', members: '', stats: '', room: '' },
    newBelow: 0,
    tailDirty: false,
    savedHandoffScroll: 0,
    drawerOpen: false,
    detail: null,
    detailSeq: 0,
    detailReturnFocus: null,
    lastTargetTimer: null
  };

  var els = {};
  var copyTexts = new Map();
  var reduceMotion = false;
  var mobileQuery = null;
  var fetchSeq = 0;
  var activeController = null;
  var debounceTimer = null;
  var drawerCloseTimer = null;
  var scrimHideTimer = null;

  /* ============================================================
     小工具
     ============================================================ */

  function $(id) { return document.getElementById(id); }
  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function str(v, fb) {
    if (typeof v === 'string') return v;
    if (typeof v === 'number' && isFinite(v)) return String(v);
    return fb === undefined ? '' : fb;
  }
  function num(v, fb) {
    var n = typeof v === 'number' ? v : Number(v);
    return isFinite(n) ? n : (fb === undefined ? 0 : fb);
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

  function h(tag, props) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'dataset') Object.keys(v).forEach(function (d) { node.dataset[d] = v[d]; });
        else if (v === true) node.setAttribute(k, '');
        else node.setAttribute(k, String(v));
      });
    }
    for (var i = 2; i < arguments.length; i++) appendChild(node, arguments[i]);
    return node;
  }

  function appendChild(parent, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) { child.forEach(function (c) { appendChild(parent, c); }); return; }
    if (child instanceof Node) { parent.appendChild(child); return; }
    parent.appendChild(document.createTextNode(String(child)));
  }

  function icon(name, extraClass) {
    var tpl = document.createElement('template');
    tpl.innerHTML = ICONS[name] || ICONS.info;
    var node = tpl.content.firstElementChild;
    if (extraClass) node.setAttribute('class', (node.getAttribute('class') ? node.getAttribute('class') + ' ' : '') + extraClass);
    return node;
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
    return node;
  }

  function uniqueStrings(arr) {
    var out = [];
    if (!Array.isArray(arr)) return out;
    arr.forEach(function (v) {
      if (typeof v !== 'string' && typeof v !== 'number') return;
      var t = String(v).trim();
      if (t && out.indexOf(t) === -1) out.push(t);
    });
    return out;
  }

  function isValidTs(ts) { return typeof ts === 'number' && isFinite(ts) && ts > 0 && !isNaN(new Date(ts).getTime()); }
  function timeParts(ts) {
    var d = new Date(ts);
    return { d: d, y: d.getFullYear(), m: d.getMonth(), day: d.getDate(), hh: d.getHours(), mm: d.getMinutes() };
  }
  function formatTime(ts) {
    if (!isValidTs(ts)) return '时间未知';
    var p = timeParts(ts);
    return pad(p.hh) + ':' + pad(p.mm);
  }
  function fullDateTime(ts) {
    if (!isValidTs(ts)) return '时间未知';
    var p = timeParts(ts);
    return p.y + '-' + pad(p.m + 1) + '-' + pad(p.day) + ' ' + pad(p.hh) + ':' + pad(p.mm);
  }
  function isoOrNull(ts) {
    if (!isValidTs(ts)) return null;
    try { return new Date(ts).toISOString(); } catch (e) { return null; }
  }
  function dayStart(t) {
    var d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }
  function dayKey(ts) {
    if (!isValidTs(ts)) return '';
    var p = timeParts(ts);
    return p.y + '-' + pad(p.m + 1) + '-' + pad(p.day);
  }
  function dayLabel(ts) {
    if (!isValidTs(ts)) return '';
    var p = timeParts(ts);
    var diff = Math.round((dayStart(Date.now()) - dayStart(ts)) / 86400000);
    var prefix = '';
    if (diff === 0) prefix = '今天 · ';
    else if (diff === 1) prefix = '昨天 · ';
    var yearPrefix = (p.y === new Date().getFullYear()) ? '' : p.y + '年';
    return prefix + yearPrefix + (p.m + 1) + '月' + p.day + '日 ' + WEEKDAYS[p.d.getDay()];
  }
  function compactStamp(ts) {
    if (!isValidTs(ts)) return '时间未知';
    var p = timeParts(ts);
    var diff = Math.round((dayStart(Date.now()) - dayStart(ts)) / 86400000);
    if (diff === 0) return '今天 ' + pad(p.hh) + ':' + pad(p.mm);
    if (diff === 1) return '昨天 ' + pad(p.hh) + ':' + pad(p.mm);
    if (p.y === new Date().getFullYear()) return (p.m + 1) + '月' + p.day + '日';
    return p.y + '年' + (p.m + 1) + '月' + p.day + '日';
  }
  function updatedText(ts) {
    if (!isValidTs(ts)) return '更新时间未知';
    return '更新 ' + compactStamp(ts);
  }

  function timeNode(ts, cls) {
    var node = h('time', { class: cls });
    if (isValidTs(ts)) {
      var iso = isoOrNull(ts);
      if (iso) node.setAttribute('datetime', iso);
      node.setAttribute('title', fullDateTime(ts));
      node.textContent = formatTime(ts);
    } else {
      node.textContent = '--:--';
    }
    return node;
  }

  function stampNode(ts, cls) {
    var node = h('time', { class: cls });
    if (isValidTs(ts)) {
      var iso = isoOrNull(ts);
      if (iso) node.setAttribute('datetime', iso);
      node.setAttribute('title', fullDateTime(ts));
    }
    node.textContent = compactStamp(ts);
    return node;
  }

  function versionLabel(v) {
    var n = Number(v);
    return 'v' + (isFinite(n) ? n : 1);
  }

  function formatSize(bytes) {
    var n = Number(bytes);
    if (!isFinite(n) || n < 0) return '大小未知';
    if (n < 1024) return n + ' B';
    if (n < 1048576) {
      var kb = n / 1024;
      return (kb < 10 ? kb.toFixed(1) : String(Math.round(kb))) + ' KB';
    }
    if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
    return (n / 1073741824).toFixed(1) + ' GB';
  }

  function displayLanguage(lang) {
    var t = str(lang, '').trim();
    return t || 'text';
  }

  function fileExtLabel(f) {
    var path = str(f.path, '');
    var base = path.split('/').pop() || str(f.title, '');
    var m = /\.([A-Za-z0-9]{1,5})$/.exec(base);
    if (m) return m[1].toUpperCase();
    var lang = str(f.language, '').toLowerCase();
    var map = {
      javascript: 'JS', js: 'JS', typescript: 'TS', json: 'JSON', markdown: 'MD', md: 'MD',
      python: 'PY', py: 'PY', html: 'HTML', css: 'CSS', shell: 'SH', bash: 'SH', sh: 'SH',
      sql: 'SQL', yaml: 'YML', yml: 'YML', xml: 'XML', text: 'TXT', plaintext: 'TXT'
    };
    return map[lang] || 'FILE';
  }

  function fileNameFromPath(path) {
    var parts = str(path, '').split('/');
    return parts[parts.length - 1] || '';
  }

  function excerpt(text, max) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    if (t.length <= max) return t;
    return t.slice(0, Math.max(1, max - 1)).trimEnd() + '…';
  }

  function filterName(filter) { return FILTER_NAMES[filter] || '当前筛选'; }

  /* ============================================================
     数据规整
     ============================================================ */

  function toneFor(id, hint) {
    if (id === 'deepseek') return 'amber';
    if (id === 'dafeiyu') return 'blue';
    if (id === 'qwen') return 'violet';
    if (hint === 'amber' || hint === 'blue' || hint === 'violet') return hint;
    return 'neutral';
  }

  function normalizeMember(m, i) {
    var id = str(m.id, '') || ('member-' + (i + 1));
    var fb = FALLBACK_MEMBERS.filter(function (x) { return x.id === id; })[0] || {};
    var pr = isObj(m.presence) ? m.presence : {};
    var pstate = ['online', 'working', 'away', 'offline'].indexOf(pr.state) !== -1 ? pr.state : 'unknown';
    return {
      id: id,
      name: str(m.name, '').trim() || fb.name || id,
      role: str(m.role, '').trim() || fb.role || '协作间的同桌',
      tone: toneFor(id, m.tone || fb.tone),
      glyph: str(m.glyph, '') || fb.glyph || '',
      presence: { state: pstate, detail: str(pr.detail, ''), lastSeen: num(pr.lastSeen, 0) }
    };
  }

  function normalizeMessage(m, i) {
    var seq = num(m.seq, i + 1);
    var id = str(m.id, '') || ('msg-' + seq + '-' + i);
    var code = null;
    if (isObj(m.code)) {
      code = {
        language: str(m.code.language, '').trim() || 'text',
        content: typeof m.code.content === 'string' ? m.code.content : str(m.code.content, '')
      };
    }
    return {
      id: id,
      seq: seq,
      from: str(m.from, 'system') || 'system',
      to: str(m.to, 'team') || 'team',
      type: str(m.type, 'note') || 'note',
      summary: str(m.summary, ''),
      code: code,
      replyTo: (typeof m.replyTo === 'string' && m.replyTo) ? m.replyTo : null,
      rootId: (typeof m.rootId === 'string' && m.rootId) ? m.rootId : null,
      depth: num(m.depth, 0),
      ts: num(m.ts, 0),
      acks: Array.isArray(m.acks) ? m.acks.filter(function (x) { return typeof x === 'string'; }) : []
    };
  }

  function normalizeNote(n, i) {
    var author = str(n.author, 'system') || 'system';
    var created = num(n.createdAt, 0);
    return {
      id: str(n.id, '') || ('note-' + (i || 0)),
      title: str(n.title, '').trim() || '未命名资料',
      author: author,
      version: num(n.version, 1),
      contributors: uniqueStrings(n.contributors),
      tags: uniqueStrings(n.tags),
      createdAt: created,
      updatedAt: num(n.updatedAt, created),
      preview: str(n.preview, '')
    };
  }

  function normalizeFile(f, i) {
    var path = str(f.path, '');
    var created = num(f.createdAt, 0);
    return {
      path: path,
      title: str(f.title, '').trim() || fileNameFromPath(path) || '未命名文件',
      language: str(f.language, '').trim() || 'text',
      author: str(f.author, 'system') || 'system',
      contributors: uniqueStrings(f.contributors),
      version: num(f.version, 1),
      size: Math.max(0, num(f.size, 0)),
      createdAt: created,
      updatedAt: num(f.updatedAt, created),
      _index: i || 0
    };
  }

  function normalizeState(raw) {
    var r = isObj(raw) ? raw : {};
    var members = [];
    var seen = {};
    (Array.isArray(r.members) ? r.members : []).forEach(function (m, i) {
      if (!isObj(m)) return;
      var id = str(m.id, '') || ('member-' + (i + 1));
      if (seen[id]) return;
      seen[id] = true;
      members.push(normalizeMember(m, i));
    });
    FALLBACK_MEMBERS.forEach(function (fb) {
      if (!seen[fb.id]) { seen[fb.id] = true; members.push(normalizeMember(fb, members.length)); }
    });

    var messages = (Array.isArray(r.messages) ? r.messages : []).filter(isObj).map(normalizeMessage);
    messages.sort(function (a, b) { return (a.seq - b.seq) || (a.ts - b.ts); });

    var notes = (Array.isArray(r.notes) ? r.notes : []).filter(isObj).map(normalizeNote);
    var files = (Array.isArray(r.files) ? r.files : []).filter(isObj).map(normalizeFile);

    var roomRaw = isObj(r.room) ? r.room : {};
    var statsRaw = isObj(r.stats) ? r.stats : {};
    var byRaw = isObj(statsRaw.byAgent) ? statsRaw.byAgent : {};
    var computed = { deepseek: 0, dafeiyu: 0, qwen: 0, code: 0 };
    messages.forEach(function (m) {
      if (m.code) computed.code += 1;
      if (m.from === 'deepseek') computed.deepseek += 1;
      if (m.from === 'dafeiyu') computed.dafeiyu += 1;
      if (m.from === 'qwen') computed.qwen += 1;
    });

    return {
      createdAt: num(r.createdAt, 0),
      serverTime: num(r.serverTime, 0),
      room: { name: str(roomRaw.name, '').trim() || '协作间', tagline: str(roomRaw.tagline, '') },
      members: members,
      stats: {
        messages: num(statsRaw.messages, messages.length),
        codePackets: num(statsRaw.codePackets, computed.code),
        notes: num(statsRaw.notes, notes.length),
        files: num(statsRaw.files, files.length),
        byAgent: {
          deepseek: num(byRaw.deepseek, computed.deepseek),
          dafeiyu: num(byRaw.dafeiyu, computed.dafeiyu),
          qwen: num(byRaw.qwen, computed.qwen)
        }
      },
      messages: messages,
      notes: notes,
      files: files
    };
  }

  function normalizeHistory(list) {
    return (Array.isArray(list) ? list : []).filter(isObj).map(function (it) {
      return { version: num(it.version, 0), author: str(it.author, 'system') || 'system', ts: num(it.ts, 0) };
    });
  }

  function normalizeNoteDetail(raw, fallbackMeta, key) {
    var merged = Object.assign({}, fallbackMeta || {}, isObj(raw) ? raw : {});
    merged.id = key;
    var meta = normalizeNote(merged, 0);
    var history = normalizeHistory(raw.history);
    return { meta: meta, content: str(raw.content, ''), history: history };
  }

  // 文件详情接口把正文放在响应顶层 content（note 则放在 note.content）。
  // raw.content 优先，顶层 content 兜底；版本小史兼容 file.history 与顶层 history。
  function normalizeFileDetail(raw, fallbackMeta, key, topContent, topHistory) {
    var merged = Object.assign({}, fallbackMeta || {}, isObj(raw) ? raw : {});
    merged.path = key;
    var meta = normalizeFile(merged, 0);
    var content = (typeof raw.content === 'string') ? raw.content : str(topContent, '');
    var history = normalizeHistory(Array.isArray(raw.history) ? raw.history : topHistory);
    return { meta: meta, content: content, history: history };
  }

  function computeSignatures(data) {
    return {
      messages: JSON.stringify(data.messages),
      notes: JSON.stringify(data.notes),
      files: JSON.stringify(data.files),
      members: JSON.stringify(data.members),
      stats: JSON.stringify(data.stats),
      room: JSON.stringify(data.room)
    };
  }

  /* ============================================================
     名称与头像
     ============================================================ */

  function nameOf(id) {
    if (id === 'system') return '协作间';
    if (state.data && Array.isArray(state.data.members)) {
      for (var i = 0; i < state.data.members.length; i++) {
        if (state.data.members[i].id === id && state.data.members[i].name) return state.data.members[i].name;
      }
    }
    if (id === 'deepseek') return 'DeepSeek';
    if (id === 'dafeiyu') return '大肥鱼';
    if (id === 'qwen') return '千问';
    if (id === 'team') return '三位同桌';
    return id ? String(id) : '同桌';
  }

  function recipientLabel(to) {
    if (to === 'team') return '三位同桌';
    if (to === 'system') return '协作间';
    return nameOf(to);
  }

  function typeLabel(type) {
    if (Object.prototype.hasOwnProperty.call(TYPE_LABELS, type)) return TYPE_LABELS[type];
    return type ? String(type) : '传书';
  }

  function typeClass(type) {
    return String(type || 'note').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  }

  function avatarNode(author, sizeClass) {
    var tone = toneFor(author);
    var span = h('span', { class: 'avatar ' + (sizeClass ? sizeClass + ' ' : '') + 'tone-' + tone, 'aria-hidden': 'true' });
    if (AVATARS[tone]) {
      span.innerHTML = AVATARS[tone];
    } else {
      span.classList.add('avatar--text', 'avatar--neutral');
      span.textContent = (nameOf(author) || '·').slice(0, 1);
    }
    return span;
  }

  function peopleList(meta) {
    return uniqueStrings([meta.author].concat(meta.contributors || []));
  }

  /* ============================================================
     顶栏 / 统计 / 标签页
     ============================================================ */

  function renderRoomNames() {
    var name = (state.data && state.data.room && state.data.room.name) ? state.data.room.name : '协作间';
    Array.prototype.forEach.call(document.querySelectorAll('[data-room-name]'), function (n) { n.textContent = name; });
    document.title = '同游 · ' + name;
    if (state.data && state.data.room && state.data.room.tagline) {
      els.benchTitle.setAttribute('title', state.data.room.tagline);
    } else {
      els.benchTitle.removeAttribute('title');
    }
  }

  function renderHeaderStats() {
    var data = state.data;
    if (!data) return;
    els.statMessages.textContent = String(data.stats.messages);
    els.statCode.textContent = String(data.stats.codePackets);
    els.statNotes.textContent = String(data.stats.notes);
    els.statFiles.textContent = String(data.stats.files);
    els.statByAgent.textContent = nameOf('deepseek') + ' ' + data.stats.byAgent.deepseek + ' · ' + nameOf('dafeiyu') + ' ' + data.stats.byAgent.dafeiyu + ' · ' + nameOf('qwen') + ' ' + data.stats.byAgent.qwen;
  }

  function renderTabs() {
    var data = state.data;
    if (!data) return;
    els.countHandoffs.textContent = String(data.messages.length);
    els.countNotes.textContent = String(data.notes.length);
    els.countFiles.textContent = String(data.files.length);
  }

  function renderViewHeader() {
    var meta = VIEW_META[state.view] || VIEW_META.handoffs;
    els.viewKicker.textContent = meta.kicker;
    els.benchTitle.textContent = meta.title;
    els.benchDesc.textContent = meta.desc;
    if (state.data && state.data.room && state.data.room.tagline) els.benchTitle.setAttribute('title', state.data.room.tagline);
  }

  function syncTabs() {
    Array.prototype.forEach.call(els.tabList.querySelectorAll('[role="tab"]'), function (btn) {
      var on = btn.dataset.view === state.view;
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.tabIndex = on ? 0 : -1;
    });
  }

  function resetCountsDom() {
    ['statMessages', 'statCode', 'statNotes', 'statFiles', 'countHandoffs', 'countNotes', 'countFiles'].forEach(function (id) {
      els[id].textContent = '–';
    });
    els.statByAgent.textContent = 'DeepSeek – · 大肥鱼 – · 千问 –';
    els.railNotesCount.textContent = '0';
    els.railFilesCount.textContent = '0';
  }

  /* ============================================================
     连接状态与三位同桌
     ============================================================ */

  function effectiveConnection() {
    if (state.syncError) return 'reconnecting';
    return state.connection;
  }

  function updateConnectionUI() {
    var eff = effectiveConnection();
    var label = CONNECTION_TEXT[eff] || CONNECTION_TEXT.connecting;
    els.collabApp.dataset.connection = eff;
    Array.prototype.forEach.call(document.querySelectorAll('[data-live-pill]'), function (p) {
      p.dataset.connection = eff;
      p.setAttribute('title', CONNECTION_TITLE[eff] || '');
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-live-text]'), function (n) {
      if (n.textContent !== label) n.textContent = label;
    });
    els.livePill.setAttribute('aria-label', label + '。' + (CONNECTION_TITLE[eff] || ''));
    var prev = state.lastEffectiveConnection;
    if (prev !== eff) {
      state.lastEffectiveConnection = eff;
      if (state.data) renderMembers();
      if (prev && state.phase === 'ready') {
        if (eff === 'reconnecting' && prev !== 'reconnecting') announce('实时连接已断开，正在自动重连。');
        else if (eff === 'live' && prev === 'reconnecting') announce('实时连接已恢复，内容正在同步。');
      }
    }
  }

  function effectivePresence(member) {
    var conn = effectiveConnection();
    if (state.phase === 'error') {
      return { state: 'unknown', detail: '连线恢复后，再告诉你他们的近况。', title: '当前没有读到近况' };
    }
    if (conn === 'reconnecting' || conn === 'offline') {
      return { state: 'unknown', detail: '连线恢复后，再告诉你他们的近况。', title: '连线中断，暂不显示在线状态' };
    }
    var p = member.presence || {};
    var st = Object.prototype.hasOwnProperty.call(PRESENCE_LABELS, p.state) && p.state !== 'unknown' ? p.state : 'unknown';
    if (st === 'unknown') {
      return { state: 'unknown', detail: p.detail || '还没有收到近况。', title: '当前状态未知' };
    }
    var detail = p.detail || '';
    if (!detail && (st === 'offline' || st === 'away') && isValidTs(p.lastSeen)) detail = '上次出现 ' + compactStamp(p.lastSeen);
    var label = PRESENCE_LABELS[st];
    var title = member.name + ' · ' + label;
    if (isValidTs(p.lastSeen)) title += ' · 最近出现 ' + fullDateTime(p.lastSeen);
    return { state: st, label: label, detail: detail, title: title };
  }

  function renderMembers() {
    if (!els.memberCards) return;
    clear(els.memberCards);
    var members = state.data ? state.data.members : [];
    els.crewCount.textContent = members.length ? (pad(members.length) + ' 位') : '— 位';
    if (!members.length) {
      els.memberCards.appendChild(h('li', { class: 'rail-placeholder', text: state.phase === 'loading' ? '正在认识三位同桌…' : '还没读到三位同桌的名牌。' }));
      return;
    }
    members.forEach(function (m) {
      var tone = toneFor(m.id, m.tone);
      var li = h('li', { class: 'member-card tone-' + tone, 'data-member-id': m.id, 'data-tone': tone });
      var av = h('span', { class: 'member-avatar', 'aria-hidden': 'true' });
      if (AVATARS[tone]) av.innerHTML = AVATARS[tone];
      else av.textContent = (m.name || '·').slice(0, 1);
      var info = h('div', { class: 'member-info' },
        h('span', { class: 'member-name', text: m.name }),
        h('p', { class: 'member-role', text: m.role })
      );
      var eff = effectivePresence(m);
      var presence = h('div', { class: 'member-presence', 'data-state': eff.state, title: eff.title || '' },
        h('span', { class: 'presence-state' },
          h('span', { class: 'presence-dot', 'aria-hidden': 'true' }),
          h('span', { class: 'presence-label', text: eff.label || PRESENCE_LABELS[eff.state] || '状态未知' })
        ),
        eff.detail ? h('span', { class: 'presence-detail', text: eff.detail, title: eff.detail }) : null
      );
      li.appendChild(av);
      li.appendChild(info);
      li.appendChild(presence);
      els.memberCards.appendChild(li);
    });
  }

  /* ============================================================
     代码传书时间线
     ============================================================ */

  function matchesFilter(m, filter) {
    if (filter === 'all') return true;
    if (filter === 'code') return !!m.code;
    if (filter === 'deepseek') return m.from === 'deepseek';
    if (filter === 'dafeiyu') return m.from === 'dafeiyu';
    if (filter === 'qwen') return m.from === 'qwen';
    return true;
  }

  function updateFilterCounts(all) {
    var counts = { all: all.length, code: 0, deepseek: 0, dafeiyu: 0, qwen: 0 };
    all.forEach(function (m) {
      if (m.code) counts.code += 1;
      if (m.from === 'deepseek') counts.deepseek += 1;
      if (m.from === 'dafeiyu') counts.dafeiyu += 1;
      if (m.from === 'qwen') counts.qwen += 1;
    });
    Array.prototype.forEach.call(els.filterBar.querySelectorAll('[data-filter-count]'), function (n) {
      var k = n.dataset.filterCount;
      if (Object.prototype.hasOwnProperty.call(counts, k)) n.textContent = String(counts[k]);
    });
    Array.prototype.forEach.call(els.filterBar.querySelectorAll('[data-filter]'), function (btn) {
      var f = btn.dataset.filter;
      btn.setAttribute('aria-pressed', f === state.filter ? 'true' : 'false');
    });
  }

  function updateFilterStatus(total, visible) {
    var wrap = clear(els.filterStatus);
    if (!total) { wrap.textContent = '还没有传书，桌上很安静。'; return; }
    if (state.filter === 'all') {
      wrap.appendChild(document.createTextNode('共 '));
      wrap.appendChild(h('strong', { text: String(total) }));
      wrap.appendChild(document.createTextNode(' 封 · 按时间从早到晚'));
      return;
    }
    var hidden = total - visible;
    wrap.appendChild(document.createTextNode('「' + filterName(state.filter) + '」显示 '));
    wrap.appendChild(h('strong', { text: String(visible) }));
    wrap.appendChild(document.createTextNode(' 封'));
    if (hidden > 0) {
      wrap.appendChild(document.createTextNode(' · 另外 '));
      wrap.appendChild(h('strong', { text: String(hidden) }));
      wrap.appendChild(document.createTextNode(' 封仍留在桌上'));
    } else {
      wrap.appendChild(document.createTextNode(' · 全部 '));
      wrap.appendChild(h('strong', { text: String(total) }));
      wrap.appendChild(document.createTextNode(' 封都在这里'));
    }
  }

  function buildDayDivider(ts) {
    var li = h('li', { class: 'day-divider', role: 'separator', 'aria-label': dayLabel(ts) });
    li.appendChild(h('span', null, h('i', { 'aria-hidden': 'true' }), dayLabel(ts)));
    return li;
  }

  function copyButton(label, key) {
    var btn = h('button', {
      class: 'copy-btn', type: 'button', 'data-action': 'copy', 'data-copy-key': key,
      'data-copy-label': label, title: label
    });
    var ic = h('span', { class: 'copy-icon', 'aria-hidden': 'true' });
    ic.appendChild(icon('copy'));
    btn.appendChild(ic);
    btn.appendChild(h('span', { class: 'copy-label', text: label }));
    return btn;
  }

  function buildCodePacket(code, copyKey, options) {
    var opts = options || {};
    var label = opts.label || '代码包裹';
    var copyLabel = opts.copyLabel || '复制代码';
    var raw = typeof code.content === 'string' ? code.content : '';
    var normalized = raw.replace(/\r\n?/g, '\n');
    var display = normalized;
    if (display.charAt(display.length - 1) === '\n') display = display.slice(0, -1);
    var lines = display.split('\n');
    var lang = displayLanguage(code.language);
    copyTexts.set(copyKey, raw);

    var fig = h('figure', { class: 'code-packet' });
    var bar = h('div', { class: 'code-bar' },
      h('span', { class: 'code-dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
      h('span', { class: 'code-label', text: label }),
      h('span', { class: 'code-lang', text: lang, title: '语言：' + lang }),
      copyButton(copyLabel, copyKey)
    );
    var pre = h('pre', { class: 'code-area', tabindex: '0', 'aria-label': lang + ' 代码，可聚焦后用方向键横向查看' });
    var digits = clamp(String(lines.length).length, 2, 5);
    var codeEl = h('code', { class: 'code-lines digits-' + digits });
    lines.forEach(function (line) {
      codeEl.appendChild(h('span', { class: 'code-line', text: line }));
    });
    pre.appendChild(codeEl);
    fig.appendChild(bar);
    fig.appendChild(pre);
    return fig;
  }

  /* 把摘要与资料正文里的少量 Markdown 记号还原成可读排版。
     这里只创建文本节点与固定标签，不使用 innerHTML，原文里的任何标记都只会是文字。
     支持：成对的 **粗体**、单反引号 `行内代码`、独立成段的 ``` 代码围栏。
     没闭合的记号原样保留，避免吞掉作者写下的字。 */
  function appendStrongRuns(parent, text) {
    var re = /\*\*([^*\n]+?)\*\*/g;
    var last = 0;
    var m;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      parent.appendChild(h('strong', { text: m[1] }));
      last = re.lastIndex;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  }

  function appendInlineProse(parent, text) {
    if (!text) return;
    var buf = '';
    var i = 0;
    var len = text.length;
    while (i < len) {
      var ch = text.charAt(i);
      if (ch === '`' && text.charAt(i + 1) !== '`') {
        var end = text.indexOf('`', i + 1);
        if (end > i + 1 && text.slice(i + 1, end).indexOf('\n') === -1 && text.charAt(end + 1) !== '`') {
          if (buf) { appendStrongRuns(parent, buf); buf = ''; }
          parent.appendChild(h('code', { class: 'inline-code', text: text.slice(i + 1, end) }));
          i = end + 1;
          continue;
        }
      }
      buf += ch;
      i += 1;
    }
    if (buf) appendStrongRuns(parent, buf);
  }

  function appendProse(parent, value) {
    var text = str(value, '').replace(/\r\n?/g, '\n');
    if (!text) return;
    var fence = /```([^\n`]*)\n([\s\S]*?)```/g;
    var last = 0;
    var seenFence = false;
    var m;
    while ((m = fence.exec(text)) !== null) {
      var before = text.slice(last, m.index);
      if (seenFence) before = before.replace(/^\n/, '');
      before = before.replace(/\n$/, '');
      appendInlineProse(parent, before);
      var lang = m[1].trim().split(/\s+/)[0] || '';
      var codeText = m[2].replace(/\n$/, '');
      var pre = h('pre', {
        class: 'prose-fence', tabindex: '0',
        'aria-label': (lang ? displayLanguage(lang) : '代码') + '片段，可横向滚动查看',
        title: lang ? '语言：' + displayLanguage(lang) : '文字里的代码片段'
      }, h('code', { text: codeText }));
      parent.appendChild(pre);
      seenFence = true;
      last = fence.lastIndex;
    }
    var tail = text.slice(last);
    if (seenFence) tail = tail.replace(/^\n/, '');
    appendInlineProse(parent, tail);
  }

  function buildDeskNote(m) {
    var li = h('li', {
      class: 'desk-note', tabindex: '-1', 'data-msg-id': m.id, 'data-seq': String(m.seq),
      'aria-label': '协作间说明：' + typeLabel(m.type) + '，第 ' + m.seq + ' 条'
    });
    var mark = h('span', { class: 'desk-note-mark', 'aria-hidden': 'true' });
    mark.appendChild(icon('spark'));
    var body = h('div', { class: 'desk-note-body' });
    var top = h('div', { class: 'desk-note-top' },
      h('span', { class: 'desk-note-tag', text: typeLabel(m.type) }),
      h('span', { class: 'desk-note-seq', text: '#' + m.seq }),
      timeNode(m.ts, 'desk-note-time')
    );
    body.appendChild(top);
    if (m.summary) {
      var deskText = h('div', { class: 'desk-note-text' });
      appendProse(deskText, m.summary);
      body.appendChild(deskText);
    } else if (!m.code) {
      body.appendChild(h('p', { class: 'desk-note-text', text: '（协作间留了一张便签。）' }));
    }
    if (m.code) body.appendChild(buildCodePacket(m.code, 'msg:' + m.id));
    li.appendChild(mark);
    li.appendChild(body);
    return li;
  }

  function buildLetter(m, all) {
    var tone = toneFor(m.from);
    var senderName = nameOf(m.from);
    var toName = recipientLabel(m.to);
    var typeText = typeLabel(m.type);
    var li = h('li', {
      class: 'letter tone-' + tone, 'data-tone': tone, 'data-msg-id': m.id,
      'data-seq': String(m.seq), tabindex: '-1'
    });
    li.setAttribute('aria-label', senderName + ' 发给 ' + toName + '，' + typeText + '，第 ' + m.seq + ' 封，' + fullDateTime(m.ts) + (m.code ? '，含代码包裹' : ''));

    var gutter = h('div', { class: 'letter-gutter', 'aria-hidden': 'true' }, avatarNode(m.from), h('span', { class: 'gutter-line' }));
    var card = h('article', { class: 'letter-card' });

    var route = h('div', { class: 'letter-route' },
      h('span', { class: 'sender', text: senderName }),
      icon('routeArrow'),
      h('span', { class: 'recipient', text: toName })
    );
    var meta = h('div', { class: 'letter-meta' }, h('span', { class: 'seq', text: '#' + m.seq }), timeNode(m.ts, 'letter-time'));
    card.appendChild(h('header', { class: 'letter-head' }, route, meta));

    var tags = h('div', { class: 'letter-tags' }, h('span', { class: 'type-badge type-' + typeClass(m.type), text: typeText }));
    if (m.code) tags.appendChild(h('span', { class: 'packet-tag' }, icon('braces'), '代码包裹'));
    card.appendChild(tags);

    if (m.replyTo) {
      var parent = null;
      for (var i = 0; i < all.length; i++) { if (all[i].id === m.replyTo) { parent = all[i]; break; } }
      if (parent) {
        var parentExcerpt = excerpt(parent.summary, 28) || (parent.code ? '〔代码包裹〕' : '（无摘要）');
        var replyBtn = h('button', {
          class: 'reply-ref', type: 'button', 'data-action': 'jump-message', 'data-target': parent.id,
          title: '定位到被回复的那封传书'
        }, icon('reply'), h('span', { text: '回复 #' + parent.seq + ' · ' + parentExcerpt }));
        card.appendChild(replyBtn);
      } else {
        card.appendChild(h('span', { class: 'reply-ref reply-ref--static', title: '被回复的原信暂时不在桌上' }, icon('reply'), '回复的原信暂未找到'));
      }
    }

    if (m.summary) {
      var summary = h('div', { class: 'letter-summary' });
      appendProse(summary, m.summary);
      card.appendChild(summary);
    }
    else if (!m.code) card.appendChild(h('p', { class: 'letter-summary', text: '（这封信没有写正文。）' }));

    if (m.code) card.appendChild(buildCodePacket(m.code, 'msg:' + m.id));

    var acked = Array.isArray(m.acks) && m.acks.indexOf(m.to) !== -1;
    var receipt = h('span', {
      class: 'receipt ' + (acked ? 'receipt--read' : 'receipt--delivered'),
      title: acked ? '对方已读 · 这封信的收信回执已经回到桌上' : '已送达 · 对方还没有确认已读'
    }, icon(acked ? 'checkDouble' : 'checkSingle'), acked ? '对方已读' : '已送达');
    card.appendChild(h('footer', { class: 'letter-foot' }, receipt));

    li.appendChild(gutter);
    li.appendChild(card);
    return li;
  }

  function renderTimeline() {
    var data = state.data;
    if (!data) return;
    var list = els.messageList;
    var prevAreas = {};
    Array.prototype.forEach.call(list.querySelectorAll('.letter'), function (li) {
      var area = li.querySelector('.code-area');
      if (area && li.dataset.msgId) prevAreas[li.dataset.msgId] = area.scrollLeft;
    });
    copyTexts.forEach(function (v, k) { if (k.indexOf('msg:') === 0) copyTexts.delete(k); });
    clear(list);

    var all = data.messages;
    var visible = all.filter(function (m) { return matchesFilter(m, state.filter); });
    updateFilterCounts(all);
    updateFilterStatus(all.length, visible.length);

    if (!all.length) {
      list.appendChild(h('li', { class: 'timeline-empty' }, buildTimelineEmptyState(null, all, data)));
      return;
    }
    if (!visible.length) {
      list.appendChild(h('li', { class: 'timeline-empty' }, buildTimelineEmptyState(state.filter, all, data)));
      return;
    }

    var lastDay = '';
    visible.forEach(function (m) {
      var dk = dayKey(m.ts);
      if (dk && dk !== lastDay) {
        list.appendChild(buildDayDivider(m.ts));
        lastDay = dk;
      }
      if (m.from === 'system' || m.type === 'welcome') list.appendChild(buildDeskNote(m));
      else list.appendChild(buildLetter(m, all));
    });

    Array.prototype.forEach.call(list.querySelectorAll('.letter'), function (li) {
      var old = prevAreas[li.dataset.msgId];
      if (old) {
        var area = li.querySelector('.code-area');
        if (area) area.scrollLeft = old;
      }
    });
  }

  function buildEmptyState(opts) {
    var root = h('div', { class: 'empty-state' + (opts.small ? ' empty-state--sm' : '') });
    if (opts.art) {
      var art = h('div', { class: 'empty-art', 'aria-hidden': 'true' });
      var a = h('span', { class: 'empty-avatar empty-avatar--back' });
      a.innerHTML = AVATARS.amber;
      var b = h('span', { class: 'empty-avatar empty-avatar--mid' });
      b.innerHTML = AVATARS.blue;
      var c = h('span', { class: 'empty-avatar empty-avatar--front' });
      c.innerHTML = AVATARS.violet;
      art.appendChild(a);
      art.appendChild(b);
      art.appendChild(h('span', { class: 'empty-bridge', text: '{ } 传书' }));
      art.appendChild(c);
      root.appendChild(art);
    }
    root.appendChild(h('p', { class: 'empty-title' + (opts.small ? ' empty-title--sm' : ''), text: opts.title }));
    if (opts.text) root.appendChild(h('p', { class: 'empty-text', text: opts.text }));
    if (opts.steps && opts.steps.length) {
      var steps = h('div', { class: 'empty-steps', 'aria-label': '一封传书会走过的几步' });
      opts.steps.forEach(function (s, i) {
        steps.appendChild(h('span', { class: 'empty-step' }, h('b', { text: String(i + 1), 'aria-hidden': 'true' }), s));
      });
      root.appendChild(steps);
    }
    if (opts.actions && opts.actions.length) {
      var acts = h('div', { class: 'empty-actions' });
      opts.actions.forEach(function (a) {
        var cls = 'btn btn-' + (a.kind || 'ghost') + (a.small ? ' btn-small' : '');
        var node;
        if (a.href) {
          node = h('a', { class: cls, href: a.href }, a.icon ? icon(a.icon) : null, a.label);
        } else {
          node = h('button', { class: cls, type: 'button', 'data-action': a.action || 'goto-view' }, a.icon ? icon(a.icon) : null, a.label);
          if (a.view) node.dataset.view = a.view;
        }
        acts.appendChild(node);
      });
      root.appendChild(acts);
    }
    if (opts.hint) root.appendChild(h('p', { class: 'empty-hint', text: opts.hint }));
    return root;
  }

  function buildTimelineEmptyState(filter, all, data) {
    var total = all.length;
    if (!total) {
      // all 只是消息数组，资料/文件的数量要从整桌数据里取。
      var notes = data && Array.isArray(data.notes) ? data.notes : [];
      var files = data && Array.isArray(data.files) ? data.files : [];
      var hasNotes = notes.length > 0;
      var hasFiles = files.length > 0;
      var hasOther = hasNotes || hasFiles;
      var actions = [];
      if (hasNotes) actions.push({ label: '去看 ' + notes.length + ' 份共享资料', action: 'goto-view', view: 'notes', kind: 'primary', small: true, icon: 'doc' });
      if (hasFiles) actions.push({ label: '看 ' + files.length + ' 份共享文件', action: 'goto-view', view: 'files', kind: 'ghost', small: true });
      actions.push({ label: '刷新看看', action: 'refresh', kind: hasOther ? 'ghost' : 'primary', small: true, icon: 'refresh' });
      return buildEmptyState({
        art: true,
        title: hasOther ? '还没有传书，桌上先有了资料。' : '工作台已经摆好，第一封传书还在路上。',
        text: hasOther
          ? '三位同桌先动手整理了共享内容，还没递出第一封代码传书。第一封信出现时，这里会自己亮起来。'
          : 'DeepSeek、大肥鱼和千问还没递出第一封信。等想法落成文字、包成 JSON、递给对方——摘要、代码和回执都会原样出现在这里。',
        steps: ['写下想法', '包成 JSON 传书', '递到对方桌上', '带回一份回执'],
        actions: actions,
        hint: '实时同看：有新传书会自动出现，不用刷新页面。'
      });
    }
    var reason = '只是都不符合当前筛选。';
    if (filter === 'code') reason = '只是都还没有附带代码包裹。';
    else if (filter === 'deepseek') reason = '只是都不是 DeepSeek 写来的。';
    else if (filter === 'dafeiyu') reason = '只是都不是大肥鱼写来的。';
    else if (filter === 'qwen') reason = '只是都不是千问写来的。';
    return buildEmptyState({
      small: true,
      title: '「' + filterName(filter) + '」暂时没有结果。',
      text: '桌上其实有 ' + total + ' 封传书，' + reason + '它们一封都没少，切回「全部」就能看到。',
      actions: [{ label: '显示全部 ' + total + ' 封', action: 'clear-filter', kind: 'primary', small: true, icon: 'braces' }],
      hint: '筛选只是暂时收起不符合条件的信，不会丢掉任何一封。'
    });
  }

  /* ============================================================
     共享资料视图 / 共享文件视图 / 右栏
     ============================================================ */

  function renderNotesLead(notes) {
    clear(els.notesLead);
    els.notesLead.hidden = notes.length === 0;
    if (!notes.length) return;
    els.notesLead.appendChild(h('p', { class: 'lead-text' },
      '共 ', h('strong', { text: String(notes.length) }),
      ' 份资料 · 同写同改，只留最新的一版；点开可看正文与版本小史。'
    ));
    els.notesLead.appendChild(h('span', { class: 'lead-note' }, icon('clock'), '最近更新在前'));
  }

  function renderFilesLead(files) {
    clear(els.filesLead);
    els.filesLead.hidden = files.length === 0;
    if (!files.length) return;
    els.filesLead.appendChild(h('p', { class: 'lead-text' },
      '共 ', h('strong', { text: String(files.length) }),
      ' 份文件 · 路径、语言、版本与大小都摊开；点开即可读全文、复制带走。'
    ));
    els.filesLead.appendChild(h('span', { class: 'lead-note' }, icon('clock'), '最近更新在前'));
  }

  function sortedNotes() {
    return state.data.notes.slice().sort(function (a, b) { return (b.updatedAt - a.updatedAt) || (b.version - a.version); });
  }
  function sortedFiles() {
    return state.data.files.slice().sort(function (a, b) { return (b.updatedAt - a.updatedAt) || (b.version - a.version); });
  }

  function buildNoteCard(n) {
    var tone = toneFor(n.author);
    var card = h('button', {
      class: 'note-card', type: 'button', 'data-action': 'open-note', 'data-kind': 'note',
      'data-id': n.id, 'aria-haspopup': 'dialog'
    });
    card.setAttribute('aria-label', '打开共享资料：' + n.title + '，' + versionLabel(n.version) + '，作者 ' + nameOf(n.author));

    card.appendChild(h('span', { class: 'note-top' },
      h('span', { class: 'note-kind' }, icon('doc'), '共享资料'),
      h('span', { class: 'version-pill', text: versionLabel(n.version), title: '当前版本 ' + versionLabel(n.version) })
    ));
    card.appendChild(h('span', { class: 'note-title', text: n.title }));
    if (n.preview) card.appendChild(h('span', { class: 'note-preview', text: n.preview }));
    else card.appendChild(h('span', { class: 'note-preview note-preview--empty', text: '还没有摘要预览，点开读全文。' }));

    if (n.tags.length) {
      var tagRow = h('span', { class: 'note-tags' });
      n.tags.slice(0, 5).forEach(function (t) {
        tagRow.appendChild(h('span', { class: 'tag-pill', text: '#' + t, title: t }));
      });
      if (n.tags.length > 5) tagRow.appendChild(h('span', { class: 'tag-pill tag-pill--more', text: '+' + (n.tags.length - 5), title: n.tags.slice(5).join('、') }));
      card.appendChild(tagRow);
    }

    var updated = stampNode(n.updatedAt, 'updated');
    updated.textContent = updatedText(n.updatedAt);
    var footRow = h('span', { class: 'note-foot-row' },
      h('span', { class: 'byline' }, avatarNode(n.author, 'avatar--xs'), h('span', { class: 'byline-name author-' + tone, text: nameOf(n.author) })),
      updated
    );
    var people = peopleList(n);
    var stack = h('span', { class: 'avatar-stack', 'aria-hidden': 'true' });
    people.slice(0, 4).forEach(function (p) { stack.appendChild(avatarNode(p, 'avatar--xxs')); });
    var contribText = people.length > 1
      ? people.length + ' 人同写 · ' + people.map(nameOf).join('、')
      : '独立写下 · ' + nameOf(people[0] || n.author);
    var contributors = h('span', { class: 'contributors', title: '同写的人：' + people.map(nameOf).join('、') }, stack, h('span', { class: 'contributors-text', text: contribText }));
    card.appendChild(h('span', { class: 'note-foot' }, footRow, contributors));
    return card;
  }

  function buildFileRow(f) {
    var tone = toneFor(f.author);
    var row = h('button', {
      class: 'file-row', type: 'button', 'data-action': 'open-file', 'data-kind': 'file',
      'data-path': f.path, 'aria-haspopup': 'dialog'
    });
    row.setAttribute('aria-label', '打开共享文件：' + f.title + '，路径 ' + f.path + '，' + versionLabel(f.version));

    var badge = h('span', { class: 'file-badge', 'aria-hidden': 'true' }, h('span', { class: 'file-ext', text: fileExtLabel(f) }));
    var main = h('span', { class: 'file-main' });
    main.appendChild(h('span', { class: 'file-title-row' },
      h('span', { class: 'file-title', text: f.title }),
      h('span', { class: 'version-pill', text: versionLabel(f.version), title: '当前版本 ' + versionLabel(f.version) })
    ));
    main.appendChild(h('span', { class: 'file-path', text: f.path || '（没有路径信息）' }));

    var meta = h('span', { class: 'file-meta' });
    meta.appendChild(h('span', { class: 'lang-chip', text: displayLanguage(f.language), title: '语言' }));
    meta.appendChild(h('span', { class: 'byline' }, avatarNode(f.author, 'avatar--xxs'), h('span', { class: 'byline-name author-' + tone, text: nameOf(f.author) })));
    var coPeople = uniqueStrings([f.author].concat(f.contributors));
    var coText = coPeople.length > 1 ? '同写 ' + coPeople.map(nameOf).join('、') : '独自放上桌';
    meta.appendChild(h('span', { class: 'file-contrib', text: coText, title: '作者与同写：' + coPeople.map(nameOf).join('、') }));
    meta.appendChild(h('span', { class: 'file-size', text: formatSize(f.size), title: '文件大小' }));
    var updated = stampNode(f.updatedAt, 'file-updated');
    updated.textContent = updatedText(f.updatedAt);
    meta.appendChild(updated);
    main.appendChild(meta);

    var chevron = h('span', { class: 'file-chevron', 'aria-hidden': 'true' }, icon('arrowRight'));
    row.appendChild(badge);
    row.appendChild(main);
    row.appendChild(chevron);
    return row;
  }

  function renderNotesView() {
    if (!state.data) return;
    var notes = sortedNotes();
    clear(els.notesGrid);
    renderNotesLead(notes);
    if (!notes.length) {
      var acts = [];
      if (state.data.messages.length) acts.push({ label: '先读代码传书', action: 'goto-view', view: 'handoffs', kind: 'primary', small: true, icon: 'braces' });
      if (state.data.files.length) acts.push({ label: '看 ' + state.data.files.length + ' 份共享文件', action: 'goto-view', view: 'files', kind: 'ghost', small: true });
      acts.push({ label: '刷新看看', action: 'refresh', kind: 'ghost', small: true, icon: 'refresh' });
      els.notesGrid.appendChild(buildEmptyState({
        title: '还没有共享资料。',
        text: 'DeepSeek、大肥鱼和千问还没在桌上写下第一份共享资料。等想法落成文字，它会带着作者、版本和标签出现在这里，右栏也会同步摆上最近更新的几份。',
        actions: acts,
        hint: '同一张桌：资料只有一份，谁更新都写回同一版本。'
      }));
      return;
    }
    notes.forEach(function (n) { els.notesGrid.appendChild(buildNoteCard(n)); });
  }

  function renderFilesView() {
    if (!state.data) return;
    var files = sortedFiles();
    clear(els.filesList);
    renderFilesLead(files);
    if (!files.length) {
      var acts = [];
      if (state.data.messages.length) acts.push({ label: '先读代码传书', action: 'goto-view', view: 'handoffs', kind: 'primary', small: true, icon: 'braces' });
      if (state.data.notes.length) acts.push({ label: '看 ' + state.data.notes.length + ' 份共享资料', action: 'goto-view', view: 'notes', kind: 'ghost', small: true });
      acts.push({ label: '刷新看看', action: 'refresh', kind: 'ghost', small: true, icon: 'refresh' });
      els.filesList.appendChild(buildEmptyState({
        title: '还没有共享文件。',
        text: '三位还没把文件放上桌。第一份文件出现时，这里会列出它的路径、语言、大小、版本，还有把它放上来和一起改过的人。',
        actions: acts,
        hint: '共享文件：谁打开都是同一版，改过什么都能回看。'
      }));
      return;
    }
    files.forEach(function (f) { els.filesList.appendChild(buildFileRow(f)); });
  }

  function railPlaceholder(container, text, isError) {
    clear(container);
    var p = h('p', { class: 'rail-placeholder' + (isError ? ' rail-placeholder--error' : ''), text: text });
    if (isError) {
      var btn = h('button', { class: 'rail-retry-link', type: 'button', 'data-action': 'retry-state', text: '重试' });
      p.appendChild(btn);
    }
    container.appendChild(p);
  }

  function renderRailNotes() {
    if (!state.data) return;
    var notes = sortedNotes();
    els.railNotesCount.textContent = String(notes.length);
    clear(els.railNotes);
    if (!notes.length) {
      railPlaceholder(els.railNotes, '还没有共享资料。第一份写下来，就会摆在这里。');
      return;
    }
    notes.slice(0, 2).forEach(function (n) {
      var btn = h('button', {
        class: 'rail-item rail-item--note', type: 'button', 'data-action': 'open-note', 'data-kind': 'note',
        'data-id': n.id, 'aria-haspopup': 'dialog', title: n.title + ' · ' + updatedText(n.updatedAt)
      });
      btn.setAttribute('aria-label', '打开共享资料：' + n.title + '，' + versionLabel(n.version) + '，' + updatedText(n.updatedAt));
      var ic = h('span', { class: 'rail-item-icon', 'aria-hidden': 'true' }, icon('doc'));
      var body = h('span', { class: 'rail-item-body' },
        h('span', { class: 'rail-item-title', text: n.title }),
        h('span', { class: 'rail-item-meta' },
          h('span', { class: 'version-pill', text: versionLabel(n.version) }),
          h('span', { class: 'mini-author author-' + toneFor(n.author), text: nameOf(n.author) }),
          h('span', { text: updatedText(n.updatedAt) })
        )
      );
      var go = h('span', { class: 'rail-item-go', 'aria-hidden': 'true' }, icon('arrowRight'));
      btn.appendChild(ic);
      btn.appendChild(body);
      btn.appendChild(go);
      els.railNotes.appendChild(btn);
    });
  }

  function renderRailFiles() {
    if (!state.data) return;
    var files = sortedFiles();
    els.railFilesCount.textContent = String(files.length);
    clear(els.railFiles);
    if (!files.length) {
      railPlaceholder(els.railFiles, '还没有共享文件。第一份放上来，就会摆在这里。');
      return;
    }
    files.slice(0, 2).forEach(function (f) {
      var btn = h('button', {
        class: 'rail-item rail-item--file', type: 'button', 'data-action': 'open-file', 'data-kind': 'file',
        'data-path': f.path, 'aria-haspopup': 'dialog', title: f.path + ' · ' + updatedText(f.updatedAt)
      });
      btn.setAttribute('aria-label', '打开共享文件：' + f.title + '，' + versionLabel(f.version) + '，' + formatSize(f.size) + '，' + updatedText(f.updatedAt));
      var ic = h('span', { class: 'rail-item-icon', 'aria-hidden': 'true', text: fileExtLabel(f) });
      var body = h('span', { class: 'rail-item-body' },
        h('span', { class: 'rail-item-title', text: f.title }),
        h('span', { class: 'rail-item-meta' },
          h('span', { class: 'version-pill', text: versionLabel(f.version) }),
          h('span', { class: 'mini-author author-' + toneFor(f.author), text: nameOf(f.author) }),
          h('span', { text: formatSize(f.size) }),
          h('span', { text: updatedText(f.updatedAt) })
        )
      );
      var go = h('span', { class: 'rail-item-go', 'aria-hidden': 'true' }, icon('arrowRight'));
      btn.appendChild(ic);
      btn.appendChild(body);
      btn.appendChild(go);
      els.railFiles.appendChild(btn);
    });
  }

  /* ============================================================
     面板 / 视图切换 / 滚动
     ============================================================ */

  function isMobileLayout() { return !!(mobileQuery && mobileQuery.matches); }

  function showActivePanel() {
    var ready = state.phase === 'ready' && !!state.data;
    els.benchStatus.hidden = ready;
    els.panelHandoffs.hidden = !(ready && state.view === 'handoffs');
    els.panelNotes.hidden = !(ready && state.view === 'notes');
    els.panelFiles.hidden = !(ready && state.view === 'files');
    els.filterBar.hidden = state.view !== 'handoffs';
  }

  function hideAllPanels() {
    els.panelHandoffs.hidden = true;
    els.panelNotes.hidden = true;
    els.panelFiles.hidden = true;
    els.newBelowBtn.hidden = true;
  }

  function updateNewBelowUI() {
    if (state.newBelow > 0 && state.view === 'handoffs' && state.phase === 'ready') {
      els.newBelowText.textContent = '有 ' + state.newBelow + ' 封新传书 · 回到底部';
      els.newBelowBtn.hidden = false;
    } else {
      els.newBelowBtn.hidden = true;
    }
  }

  function isNearTimelineTail() {
    if (!state.data) return true;
    if (!isMobileLayout()) {
      var s = els.benchBody;
      if (!s.clientHeight) return true;
      return (s.scrollHeight - s.scrollTop - s.clientHeight) <= 110;
    }
    var r = els.messageList.getBoundingClientRect();
    return r.bottom > window.innerHeight * 0.5 && r.bottom <= window.innerHeight + 2;
  }

  function scrollToBottom(smooth) {
    var behavior = (smooth && !reduceMotion) ? 'smooth' : 'auto';
    if (!isMobileLayout()) {
      try { els.benchBody.scrollTo({ top: els.benchBody.scrollHeight, behavior: behavior }); }
      catch (e) { els.benchBody.scrollTop = els.benchBody.scrollHeight; }
    } else {
      var r = els.messageList.getBoundingClientRect();
      var y = window.scrollY + r.bottom - window.innerHeight + 28;
      try { window.scrollTo({ top: Math.max(0, y), behavior: behavior }); }
      catch (e) { window.scrollTo(0, Math.max(0, y)); }
    }
  }

  function scrollToBenchTop(smooth) {
    if (!isMobileLayout()) { els.benchBody.scrollTop = 0; return; }
    var top = els.benchBody.getBoundingClientRect().top;
    var y = window.scrollY + top - 68;
    try { window.scrollTo({ top: Math.max(0, y), behavior: smooth && !reduceMotion ? 'smooth' : 'auto' }); }
    catch (e) { window.scrollTo(0, Math.max(0, y)); }
  }

  function setView(view, opts) {
    if (VIEWS.indexOf(view) === -1) view = 'handoffs';
    var options = opts || {};
    var changed = state.view !== view;
    if (changed) {
      if (state.view === 'handoffs' && !isMobileLayout()) state.savedHandoffScroll = els.benchBody.scrollTop;
      if (state.view === 'handoffs' && state.newBelow > 0) state.tailDirty = true;
      state.view = view;
      els.collabApp.dataset.view = view;
      state.newBelow = 0;
      updateNewBelowUI();
      if (state.phase === 'ready' && state.data) showActivePanel();
    }
    syncTabs();
    renderViewHeader();
    if (!changed && !options.forceScroll) return;
    if (state.phase !== 'ready' || !state.data) return;

    if (view === 'handoffs') {
      if (state.tailDirty) {
        state.tailDirty = false;
        state.newBelow = 0;
        updateNewBelowUI();
        requestAnimationFrame(function () { if (state.view === 'handoffs') scrollToBottom(false); });
      } else if (isMobileLayout()) {
        if (options.scrollTop) scrollToBenchTop(true);
      } else {
        els.benchBody.scrollTop = options.scrollTop ? 0 : Math.max(0, state.savedHandoffScroll || 0);
      }
    } else if (isMobileLayout()) {
      if (options.scrollTop) scrollToBenchTop(true);
    } else {
      els.benchBody.scrollTop = 0;
    }
  }

  function goToView(view) {
    if (VIEWS.indexOf(view) === -1) return;
    if (state.view === view) {
      if (state.phase !== 'ready') return;
      if (view === 'handoffs') {
        if (state.tailDirty) {
          state.tailDirty = false;
          state.newBelow = 0;
          updateNewBelowUI();
          scrollToBottom(false);
        } else scrollToBenchTop(true);
      } else scrollToBenchTop(true);
      return;
    }
    setView(view, { scrollTop: true, forceScroll: true });
  }

  function setFilter(filter) {
    if (FILTERS.indexOf(filter) === -1 || state.filter === filter) return;
    state.filter = filter;
    els.collabApp.dataset.filter = filter;
    if (state.data) {
      renderTimeline();
      state.newBelow = 0;
      state.tailDirty = false;
      updateNewBelowUI();
      if (!isMobileLayout()) els.benchBody.scrollTop = 0;
      announce('当前筛选：' + filterName(filter) + '。显示 ' + state.data.messages.filter(function (m) { return matchesFilter(m, state.filter); }).length + ' 封，全部 ' + state.data.messages.length + ' 封都还在桌上。');
    }
  }

  function onUserScroll() {
    if (state.view !== 'handoffs' || state.newBelow <= 0 || state.phase !== 'ready') return;
    if (isNearTimelineTail()) {
      state.newBelow = 0;
      updateNewBelowUI();
    }
  }

  function jumpToMessage(id) {
    if (!state.data) return;
    var target = null;
    for (var i = 0; i < state.data.messages.length; i++) { if (state.data.messages[i].id === id) { target = state.data.messages[i]; break; } }
    if (!target) { toast('那封被回复的原信暂时找不到了。'); return; }
    if (state.view !== 'handoffs') setView('handoffs', { forceScroll: false });
    if (!matchesFilter(target, state.filter)) setFilter('all');
    var node = null;
    Array.prototype.forEach.call(els.messageList.querySelectorAll('[data-msg-id]'), function (n) {
      if (!node && n.dataset.msgId === id) node = n;
    });
    if (!node) { toast('没能定位到 #' + target.seq + '，试试刷新一下。'); return; }
    Array.prototype.forEach.call(els.messageList.querySelectorAll('.is-target'), function (n) { n.classList.remove('is-target'); });
    if (state.lastTargetTimer) { clearTimeout(state.lastTargetTimer); state.lastTargetTimer = null; }
    // 跳到原信时让信头落在可视区上方留白处。长信若按 center 对齐，开头会被滚动容器裁掉，
    // 只剩半截正文，读不出是谁、在回复什么。移动端同时避开吸顶的实时状态栏。
    var behavior = reduceMotion ? 'auto' : 'smooth';
    var alignTarget = function () {
      if (!node.isConnected) return;
      if (isMobileLayout()) {
        var bar = $('mobileBar');
        var barOffset = (bar ? bar.getBoundingClientRect().height : 0) + 14;
        var pageY = Math.max(0, window.scrollY + node.getBoundingClientRect().top - barOffset);
        try { window.scrollTo({ top: pageY, behavior: behavior }); }
        catch (e) { window.scrollTo(0, pageY); }
      } else {
        var bodyTop = els.benchBody.getBoundingClientRect().top;
        var offset = els.benchBody.scrollTop + (node.getBoundingClientRect().top - bodyTop) - 16;
        offset = Math.max(0, offset);
        try { els.benchBody.scrollTo({ top: offset, behavior: behavior }); }
        catch (e) { els.benchBody.scrollTop = offset; }
      }
    };
    if (isMobileLayout()) requestAnimationFrame(function () { requestAnimationFrame(alignTarget); });
    else alignTarget();
    node.classList.add('is-target');
    try { node.focus({ preventScroll: true }); } catch (e) { node.focus(); }
    state.lastTargetTimer = setTimeout(function () { node.classList.remove('is-target'); state.lastTargetTimer = null; }, 2600);
    announce('已定位到第 ' + target.seq + ' 封传书。');
  }

  /* ============================================================
     复制
     ============================================================ */

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* 继续尝试回退方案 */ }
    var ta = null;
    var prevFocus = document.activeElement;
    try {
      ta = document.createElement('textarea');
      ta.className = 'copy-helper';
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.setAttribute('aria-hidden', 'true');
      document.body.appendChild(ta);
      ta.focus({ preventScroll: true });
      ta.select();
      if (typeof ta.setSelectionRange === 'function') ta.setSelectionRange(0, text.length);
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      return ok;
    } catch (e3) {
      return false;
    } finally {
      if (ta && ta.parentNode) ta.parentNode.removeChild(ta);
      if (prevFocus && prevFocus.isConnected && typeof prevFocus.focus === 'function') {
        try { prevFocus.focus({ preventScroll: true }); } catch (e4) { /* 忽略 */ }
      }
    }
  }

  function flashCopyButton(btn, ok) {
    var ic = btn.querySelector('.copy-icon');
    var lab = btn.querySelector('.copy-label');
    if (btn._copyTimer) clearTimeout(btn._copyTimer);
    btn.classList.toggle('is-copied', ok);
    btn.classList.toggle('is-failed', !ok);
    if (ic) { clear(ic); ic.appendChild(icon(ok ? 'check' : 'alert')); }
    if (lab) lab.textContent = ok ? '已复制' : '请手动复制';
    btn.title = ok ? '已复制到剪贴板' : '自动复制失败，请选中文字手动复制';
    btn._copyTimer = setTimeout(function () {
      if (!btn.isConnected) return;
      btn.classList.remove('is-copied', 'is-failed');
      if (ic) { clear(ic); ic.appendChild(icon('copy')); }
      if (lab) lab.textContent = btn.dataset.copyLabel || '复制';
      btn.title = btn.dataset.copyLabel || '复制';
    }, 1900);
  }

  async function handleCopy(btn) {
    var key = btn.dataset.copyKey;
    if (!key || !copyTexts.has(key)) { toast('这段内容暂时不在了，刷新后再试试。'); return; }
    var isDetail = key === 'detail';
    var ok = await copyText(copyTexts.get(key));
    flashCopyButton(btn, ok);
    if (ok) { toast(isDetail ? '文件全文已复制。' : '代码已复制。'); announce(isDetail ? '文件全文已复制到剪贴板。' : '代码已复制到剪贴板。'); }
    else { toast('没能自动复制，请选中文字手动复制。'); announce('自动复制没有成功，请手动选中文字复制。'); }
  }

  /* ============================================================
     详情抽屉
     ============================================================ */

  function findMeta(kind, key) {
    if (!state.data) return null;
    var i;
    if (kind === 'note') {
      for (i = 0; i < state.data.notes.length; i++) if (state.data.notes[i].id === key) return state.data.notes[i];
      return null;
    }
    for (i = 0; i < state.data.files.length; i++) if (state.data.files[i].path === key) return state.data.files[i];
    return null;
  }

  function detailMetaSig(meta) {
    if (!meta) return '';
    return JSON.stringify({
      title: meta.title, author: meta.author, contributors: meta.contributors || [], tags: meta.tags || [],
      language: meta.language || '', size: meta.size, preview: meta.preview || ''
    });
  }

  function openDetail(kind, key, invoker) {
    var meta = findMeta(kind, key);
    if (!meta) { toast('这份内容刚刚不在桌上了，稍后再看看。'); return; }
    state.detailReturnFocus = invoker || document.activeElement;
    var token = ++state.detailSeq;
    state.detail = {
      kind: kind, key: key, meta: meta, token: token, status: 'loading', data: null,
      error: null, removed: false, refreshing: false, refreshError: null, controller: null,
      originVersion: meta.version, originUpdatedAt: meta.updatedAt
    };
    els.detailDialog.dataset.kind = kind;
    els.detailScroll.scrollTop = 0;
    renderDetailHead();
    renderDetailBody();
    if (!els.detailDialog.open) {
      if (typeof els.detailDialog.showModal === 'function') {
        try { els.detailDialog.showModal(); }
        catch (e) { els.detailDialog.setAttribute('open', ''); els.detailDialog.classList.add('is-fallback'); }
      } else {
        els.detailDialog.setAttribute('open', '');
        els.detailDialog.classList.add('is-fallback');
      }
    }
    document.documentElement.classList.add('is-modal-open');
    fetchDetail(state.detail);
  }

  function closeDetail() {
    if (!state.detail && !els.detailDialog.open) return;
    var entry = state.detail;
    state.detailSeq += 1;
    if (entry && entry.controller) { try { entry.controller.abort(); } catch (e) { /* 忽略 */ } }
    state.detail = null;
    copyTexts.delete('detail');
    if (els.detailDialog.open) {
      if (typeof els.detailDialog.close === 'function') { try { els.detailDialog.close(); } catch (e) { els.detailDialog.removeAttribute('open'); } }
      else els.detailDialog.removeAttribute('open');
    }
    els.detailDialog.classList.remove('is-fallback');
    document.documentElement.classList.remove('is-modal-open');
    var ret = state.detailReturnFocus;
    state.detailReturnFocus = null;
    if (ret && ret.isConnected && typeof ret.focus === 'function') {
      try { ret.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
    } else {
      var activeTab = els.tabList.querySelector('[aria-selected="true"]');
      if (activeTab) try { activeTab.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
    }
  }

  function detailUrl(entry) {
    if (entry.kind === 'note') return '/api/collab/notes/' + encodeURIComponent(entry.key);
    return '/api/collab/files/' + String(entry.key).split('/').map(encodeURIComponent).join('/');
  }

  async function fetchDetail(entry) {
    var token = entry.token;
    var controller = new AbortController();
    entry.controller = controller;
    var timedOut = false;
    var timer = setTimeout(function () { timedOut = true; controller.abort(); }, FETCH_TIMEOUT);
    try {
      var res = await fetch(detailUrl(entry), {
        method: 'GET', cache: 'no-store', credentials: 'same-origin',
        headers: { 'Accept': 'application/json' }, signal: controller.signal
      });
      if (state.detail !== entry || entry.token !== token) return;
      if (res.status === 404) {
        entry.status = 'missing'; entry.error = null; entry.data = null; entry.refreshing = false; entry.refreshError = null;
        renderDetail();
        return;
      }
      if (!res.ok) {
        var httpErr = new Error('HTTP ' + res.status);
        httpErr.status = res.status;
        throw httpErr;
      }
      var json = null;
      try { json = await res.json(); } catch (pe) { json = null; }
      if (state.detail !== entry || entry.token !== token) return;
      if (!isObj(json) || json.ok !== true) {
        var badErr = new Error('bad detail payload'); badErr.badPayload = true; throw badErr;
      }
      var data;
      if (entry.kind === 'note') {
        var rawNote = isObj(json.note) ? json.note : null;
        if (!rawNote) { var ne = new Error('missing note'); ne.badPayload = true; throw ne; }
        data = normalizeNoteDetail(rawNote, entry.meta, entry.key);
      } else {
        var rawFile = isObj(json.file) ? json.file : null;
        if (!rawFile) { var fe = new Error('missing file'); fe.badPayload = true; throw fe; }
        data = normalizeFileDetail(rawFile, entry.meta, entry.key, json.content, json.history);
      }
      if (state.detail !== entry || entry.token !== token) return;
      entry.data = data;
      entry.meta = data.meta;
      entry.originVersion = data.meta.version;
      entry.originUpdatedAt = data.meta.updatedAt;
      entry.status = 'ready';
      entry.error = null;
      entry.refreshing = false;
      entry.refreshError = null;
      renderDetail();
    } catch (err) {
      if (state.detail !== entry || entry.token !== token) return;
      if (err && err.name === 'AbortError' && !timedOut) return;
      var message;
      if (err && err.name === 'AbortError') message = '等了一会儿没有回应，本机协作间可能正在忙。';
      else if (err && err.status === 404) message = '这份内容不在桌上了（404）。';
      else if (err && err.status) message = '读取没有成功（HTTP ' + err.status + '），稍后再试一次。';
      else if (err && err.badPayload) message = '收到的正文格式看不明白，可能协作间正在更新。';
      else message = '没有读到正文，可能是连接暂时断开了。';
      entry.refreshing = false;
      if (entry.status === 'ready' && entry.data) {
        entry.refreshError = message;
      } else {
        entry.status = 'error';
        entry.error = message;
        entry.refreshError = null;
      }
      renderDetail();
    } finally {
      clearTimeout(timer);
      if (entry.controller === controller) entry.controller = null;
    }
  }

  function retryDetail() {
    var d = state.detail;
    if (!d) return;
    if (d.controller) { try { d.controller.abort(); } catch (e) { /* 忽略 */ } d.controller = null; }
    var meta = findMeta(d.kind, d.key);
    if (meta) { d.meta = meta; d.removed = false; }
    d.token = ++state.detailSeq;
    d.error = null;
    d.refreshError = null;
    if (d.status === 'ready' && d.data) {
      d.refreshing = true;
    } else {
      d.status = 'loading';
      d.refreshing = false;
    }
    renderDetail();
    fetchDetail(d);
  }

  function syncDetailFromState() {
    var d = state.detail;
    if (!d || !state.data) return;
    var meta = findMeta(d.kind, d.key);
    if (!meta) {
      if (!d.removed) {
        d.removed = true;
        if (d.status === 'ready' && d.data) renderDetailBody();
        renderDetailHead();
      }
      return;
    }
    var wasRemoved = d.removed;
    d.removed = false;
    var changed = (meta.version !== d.originVersion) || (meta.updatedAt !== d.originUpdatedAt);
    var fieldsChanged = detailMetaSig(meta) !== detailMetaSig(d.meta);
    d.meta = meta;
    if (changed) {
      d.originVersion = meta.version;
      d.originUpdatedAt = meta.updatedAt;
      if (d.controller) { try { d.controller.abort(); } catch (e) { /* 忽略 */ } d.controller = null; }
      d.token = ++state.detailSeq;
      d.error = null;
      d.refreshError = null;
      if (d.status === 'ready' && d.data) {
        d.refreshing = true;
        d.data.meta = meta;
        renderDetail();
        fetchDetail(d);
      } else {
        d.status = 'loading';
        d.refreshing = false;
        renderDetail();
        fetchDetail(d);
      }
    } else if (fieldsChanged || wasRemoved) {
      if (d.status === 'ready' && d.data) d.data.meta = meta;
      renderDetail();
    } else {
      renderDetailHead();
    }
  }

  function renderDetailHead() {
    var d = state.detail;
    if (!d) return;
    var m = d.meta;
    els.detailDialog.dataset.kind = d.kind;
    els.detailKicker.textContent = d.kind === 'note' ? '共享资料 · NOTE' : '共享文件 · FILE';
    els.detailTitle.textContent = m.title || (d.kind === 'note' ? '未命名资料' : '未命名文件');
    if (d.kind === 'file') {
      els.detailPath.hidden = false;
      els.detailPath.textContent = m.path || '（没有路径信息）';
    } else {
      els.detailPath.hidden = true;
      els.detailPath.textContent = '';
    }
    var meta = clear(els.detailMeta);
    meta.appendChild(h('span', { class: 'detail-chip detail-chip--version', text: versionLabel(m.version), title: '当前版本 ' + versionLabel(m.version) }));
    var tone = toneFor(m.author);
    var authorChip = h('span', { class: 'detail-chip detail-chip--' + tone, title: '作者：' + nameOf(m.author) }, avatarNode(m.author, 'avatar--xxs'), '作者 ' + nameOf(m.author));
    meta.appendChild(authorChip);
    if (d.kind === 'file') {
      meta.appendChild(h('span', { class: 'detail-chip detail-chip--mono', text: displayLanguage(m.language), title: '语言' }));
      meta.appendChild(h('span', { class: 'detail-chip detail-chip--mono', text: formatSize(m.size), title: '文件大小' }));
    } else {
      meta.appendChild(h('span', { class: 'detail-chip', text: '正文与版本记录', title: '共享资料' }));
    }
    var upd = h('span', { class: 'detail-chip', title: isValidTs(m.updatedAt) ? '更新于 ' + fullDateTime(m.updatedAt) : '更新时间未知' }, icon('clock'), updatedText(m.updatedAt));
    meta.appendChild(upd);
  }

  function buildDetailNotice(iconName, text, showRetry, extraClass) {
    var n = h('div', { class: 'detail-notice' + (extraClass ? ' ' + extraClass : '') });
    if (extraClass === 'detail-notice--loading') n.setAttribute('role', 'status');
    n.appendChild(icon(iconName));
    n.appendChild(h('span', { class: 'detail-notice-text', text: text }));
    if (showRetry) n.appendChild(h('button', { class: 'detail-notice-btn', type: 'button', 'data-action': 'detail-retry', text: '重试' }));
    return n;
  }

  function buildDetailSkeleton() {
    var box = h('div', { class: 'detail-loading', role: 'status', 'aria-label': '正在读取正文与版本小史' });
    box.appendChild(h('span', { class: 'skeleton-line sk-title skeleton-line--w46' }));
    ['100', '100', '92', '80', '64', '46'].forEach(function (w) { box.appendChild(h('span', { class: 'skeleton-line skeleton-line--w' + w })); });
    box.appendChild(h('p', { class: 'detail-loading-note', text: '正在取回正文与版本小史…' }));
    return box;
  }

  function buildDetailError(o) {
    var box = h('div', { class: 'detail-error', role: 'alert' });
    var ic = h('span', { class: 'detail-error-icon', 'aria-hidden': 'true' }, icon('alert'));
    box.appendChild(ic);
    box.appendChild(h('p', { class: 'detail-error-title', text: o.title }));
    box.appendChild(h('p', { class: 'detail-error-text', text: o.text }));
    if (o.retry) box.appendChild(h('button', { class: 'btn btn-primary btn-small', type: 'button', 'data-action': 'detail-retry' }, icon('refresh'), '再试一次'));
    return box;
  }

  function buildHistory(meta, history) {
    var rows = history.slice().sort(function (a, b) { return (b.version - a.version) || (b.ts - a.ts); });
    var list = h('div', { class: 'history-list' });
    if (!rows.length) {
      list.appendChild(h('p', { class: 'history-empty', text: '还没有留下版本记录。每一次更新，都会在这里添上一行。' }));
      return list;
    }
    var marked = false;
    rows.forEach(function (it) {
      var isCurrent = !marked && it.version === meta.version;
      if (isCurrent) marked = true;
      var main = h('span', { class: 'history-main' }, h('span', { class: 'history-name', text: nameOf(it.author) }));
      if (isCurrent) main.appendChild(h('span', { class: 'history-current-tag', text: '当前版本' }));
      list.appendChild(h('div', { class: 'history-item' + (isCurrent ? ' is-current' : '') },
        h('span', { class: 'history-ver', text: versionLabel(it.version) }),
        main,
        h('span', { class: 'history-time', text: fullDateTime(it.ts), title: isValidTs(it.ts) ? '版本记录时间' : '时间未知' })
      ));
    });
    return list;
  }

  function appendPeopleBlock(frag, meta) {
    var people = peopleList(meta);
    var block = h('section', { class: 'detail-block', 'aria-label': '同写的人' });
    block.appendChild(h('h3', { class: 'detail-subhead' }, icon('users'), h('span', { text: '同写的人' }), h('small', { text: people.length + ' 位' })));
    var list = h('div', { class: 'people-list' });
    if (!people.length) {
      list.appendChild(h('span', { class: 'history-empty', text: '还没有署名。' }));
    } else {
      people.forEach(function (pid, i) {
        var chip = h('span', { class: 'person-chip', title: nameOf(pid) + (i === 0 ? ' · 作者' : ' · 同写') },
          avatarNode(pid, ''), h('span', { class: 'person-name', text: nameOf(pid) }));
        if (i === 0) chip.appendChild(h('span', { class: 'person-flag', text: '作者' }));
        list.appendChild(chip);
      });
    }
    block.appendChild(list);
    frag.appendChild(block);
  }

  function appendHistoryBlock(frag, meta, history) {
    var block = h('section', { class: 'detail-block', 'aria-label': '版本小史' });
    block.appendChild(h('h3', { class: 'detail-subhead' }, icon('history'), h('span', { text: '版本小史' }), h('small', { text: history.length ? '共 ' + history.length + ' 条记录' : '暂无记录' })));
    block.appendChild(buildHistory(meta, history));
    frag.appendChild(block);
  }

  function renderDetailBody() {
    var d = state.detail;
    if (!d) return;
    clear(els.detailContent);
    var frag = document.createDocumentFragment();

    if (d.removed && d.status !== 'missing') frag.appendChild(buildDetailNotice('info', '这份内容刚刚从最新桌况里消失了，下面是它离开前的最后一版。', false));
    if (d.refreshError) frag.appendChild(buildDetailNotice('alert', '最新一版暂时没取回来，下面仍是上一版内容。' + d.refreshError, true));
    else if (d.refreshing) frag.appendChild(buildDetailNotice('refresh', '桌上刚有更新，正在取回最新一版…', false, 'detail-notice--loading'));

    if (d.status === 'loading') {
      frag.appendChild(buildDetailSkeleton());
      els.detailContent.appendChild(frag);
      return;
    }
    if (d.status === 'error') {
      frag.appendChild(buildDetailError({ title: '正文没取回来。', text: d.error || '可能是连接暂时断开了，再试一次看看。', retry: true }));
      els.detailContent.appendChild(frag);
      return;
    }
    if (d.status === 'missing') {
      frag.appendChild(buildDetailError({ title: '这份内容已经不在桌上了。', text: '它可能刚被移走或改了名字。最新桌况已经同步，你可以关掉这里再看别的。', retry: false }));
      els.detailContent.appendChild(frag);
      return;
    }
    if (!d.data) {
      frag.appendChild(buildDetailError({ title: '正文没取回来。', text: '这次没有拿到内容，请再试一次。', retry: true }));
      els.detailContent.appendChild(frag);
      return;
    }

    var data = d.data;
    var meta = d.meta;
    if (d.kind === 'note') {
      if (meta.tags.length) {
        var tags = h('div', { class: 'detail-tags' });
        meta.tags.forEach(function (t) { tags.appendChild(h('span', { class: 'tag-pill', text: '#' + t, title: t })); });
        frag.appendChild(tags);
      }
      frag.appendChild(h('p', { class: 'detail-block-label' }, h('span', { text: '资料正文' })));
      var noteDoc = h('div', { class: 'note-doc' + (data.content ? '' : ' note-doc--empty') });
      if (data.content) appendProse(noteDoc, data.content);
      else noteDoc.textContent = '这份资料还没有写下正文。';
      frag.appendChild(noteDoc);
    } else {
      frag.appendChild(h('p', { class: 'detail-block-label' }, h('span', { text: '文件全文' })));
      var wrap = h('div', { class: 'detail-code-wrap' });
      wrap.appendChild(buildCodePacket({ language: meta.language, content: data.content }, 'detail', { label: '文件全文', copyLabel: '复制全文' }));
      frag.appendChild(wrap);
    }

    appendPeopleBlock(frag, meta);
    appendHistoryBlock(frag, meta, data.history || []);

    var foot = h('p', { class: 'detail-foot-note' }, icon('lock'), h('span', { text: '内容来自这台电脑上的协作间。这里只读旁观，不会改动它。' }));
    frag.appendChild(foot);
    els.detailContent.appendChild(frag);
  }

  function renderDetail() {
    if (!state.detail) return;
    renderDetailHead();
    renderDetailBody();
  }

  /* ============================================================
     加载 / 错误 / 重试
     ============================================================ */

  function announce(message) {
    if (!els.announcer) return;
    els.announcer.textContent = message;
  }

  function toast(message) {
    if (!els.toastRegion) return;
    clear(els.toastRegion);
    var node = h('div', { class: 'toast', role: 'status' }, icon('spark'), h('span', { text: message }));
    els.toastRegion.appendChild(node);
    setTimeout(function () {
      node.classList.add('is-leaving');
      setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 230);
    }, 2300);
  }

  function buildLoadingCard() {
    var orbit = h('span', { class: 'loading-orbit', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
    return h('div', { class: 'state-card loading-card' },
      orbit,
      h('p', { class: 'state-title', text: '正在把桌上的东西摆出来…' }),
      h('p', { class: 'state-sub', text: '连接本机协作间，读一读三位留下的传书、资料与文件。' })
    );
  }

  function describeLoadError(err, timedOut) {
    if (timedOut) return '等了一会儿没有回应，本机协作间可能正在重启。';
    if (err && err.badPayload) return '收到的桌况数据看不明白，可能协作间正在更新。';
    if (err && err.status === 404) return '协作间还在布置中，接口暂时没有回应（404）。';
    if (err && err.status) return '本机服务这会儿没给出完整回应（HTTP ' + err.status + '）。';
    if (err && (err.name === 'TypeError' || err instanceof TypeError)) return '连不上本机协作间，确认服务还开着，再试一次。';
    return '这次没有取回完整的桌况。';
  }

  function renderLoadingState() {
    state.phase = 'loading';
    state.error = null;
    els.collabApp.dataset.phase = 'loading';
    els.collabApp.dataset.ready = 'false';
    hideAllPanels();
    els.benchStatus.hidden = false;
    clear(els.benchStatus);
    els.benchStatus.appendChild(buildLoadingCard());
    resetCountsDom();
    clear(els.memberCards);
    els.crewCount.textContent = '— 位';
    els.memberCards.appendChild(h('li', { class: 'rail-placeholder', text: '正在认识三位同桌…' }));
    railPlaceholder(els.railNotes, '正在读取…');
    railPlaceholder(els.railFiles, '正在读取…');
    ['railNotesLink', 'railFilesLink'].forEach(function (id) { els[id].disabled = true; });
    clear(els.toastRegion);
  }

  function renderInitialError(message) {
    state.phase = 'error';
    state.error = message;
    els.collabApp.dataset.phase = 'error';
    els.collabApp.dataset.ready = 'false';
    hideAllPanels();
    els.benchStatus.hidden = false;
    clear(els.benchStatus);
    var card = h('div', { class: 'state-card state-card--error', role: 'alert' });
    card.appendChild(h('span', { class: 'state-icon', 'aria-hidden': 'true' }, icon('alert')));
    card.appendChild(h('p', { class: 'state-title', text: '这张桌子暂时没摆出来。' }));
    card.appendChild(h('p', { class: 'state-sub', text: message + ' 页面不会假装它还连着；你可以再试一次，或先回客厅坐坐。' }));
    card.appendChild(h('div', { class: 'state-actions' },
      h('button', { class: 'btn btn-primary', type: 'button', 'data-action': 'retry-state' }, icon('refresh'), '再试一次'),
      h('a', { class: 'btn btn-ghost', href: '/' }, '先回客厅')
    ));
    els.benchStatus.appendChild(card);
    resetCountsDom();
    clear(els.memberCards);
    els.crewCount.textContent = '— 位';
    els.memberCards.appendChild(h('li', { class: 'rail-placeholder', text: '还没读到三位同桌的名牌。' }));
    railPlaceholder(els.railNotes, '暂时没读到共享资料。', true);
    railPlaceholder(els.railFiles, '暂时没读到共享文件。', true);
    ['railNotesLink', 'railFilesLink'].forEach(function (id) { els[id].disabled = true; });
  }

  function setSpinning(on) {
    if (!els.refreshBtn) return;
    els.refreshBtn.classList.toggle('is-spinning', !!on);
    els.refreshBtn.setAttribute('aria-busy', on ? 'true' : 'false');
  }

  function manualRefresh() {
    loadState({ reason: 'manual', manual: true, showLoading: state.phase === 'error' });
  }

  /* ============================================================
     拉取 state 并应用（实时、静默、保留阅读位置）
     ============================================================ */

  async function loadState(opts) {
    var options = opts || {};
    var seq = ++fetchSeq;
    var controller = new AbortController();
    activeController = controller;
    var timedOut = false;
    var timer = setTimeout(function () { timedOut = true; controller.abort(); }, FETCH_TIMEOUT);
    if (options.manual) setSpinning(true);
    if (options.showLoading) renderLoadingState();

    try {
      var res = await fetch(STATE_URL, {
        method: 'GET', cache: 'no-store', credentials: 'same-origin',
        headers: { 'Accept': 'application/json' }, signal: controller.signal
      });
      if (seq !== fetchSeq) return false;
      if (!res.ok) {
        var httpErr = new Error('HTTP ' + res.status);
        httpErr.status = res.status;
        throw httpErr;
      }
      var raw = null;
      try { raw = await res.json(); } catch (parseErr) { raw = null; }
      if (seq !== fetchSeq) return false;
      if (!isObj(raw) || raw.ok !== true) {
        var bad = new Error('bad state payload');
        bad.badPayload = true;
        throw bad;
      }
      state.syncError = false;
      applyState(raw, options);
      if (options.manual) toast('桌上的内容已刷新。');
      return true;
    } catch (err) {
      if (seq !== fetchSeq) return false;
      if (err && err.name === 'AbortError' && !timedOut) return false;
      state.syncError = true;
      var message = describeLoadError(err, timedOut);
      var wasReady = state.phase === 'ready' && !!state.data;
      if (!wasReady) {
        renderInitialError(message);
      } else if (options.manual) {
        toast('暂时没刷到新内容，稍后会再试。');
      } else {
        announce('刚刚没有同步到新内容，正在重试。');
      }
      updateConnectionUI();
      return false;
    } finally {
      clearTimeout(timer);
      if (seq === fetchSeq) {
        activeController = null;
        setSpinning(false);
      }
    }
  }

  function applyState(raw, opts) {
    var data = normalizeState(raw);
    var wasReady = state.phase === 'ready' && !!state.data;
    var prevData = wasReady ? state.data : null;
    var added = [];
    if (wasReady) {
      var prevIds = new Set(prevData.messages.map(function (m) { return m.id; }));
      added = data.messages.filter(function (m) { return !prevIds.has(m.id); });
    }
    var nearTailBefore = (wasReady && state.view === 'handoffs') ? isNearTimelineTail() : false;
    var prevScrollTop = (wasReady && !isMobileLayout()) ? els.benchBody.scrollTop : 0;

    var sig = computeSignatures(data);
    var messagesChanged = !wasReady || state.sig.messages !== sig.messages;
    var notesChanged = !wasReady || state.sig.notes !== sig.notes;
    var filesChanged = !wasReady || state.sig.files !== sig.files;
    var membersChanged = !wasReady || state.sig.members !== sig.members;
    var statsChanged = !wasReady || state.sig.stats !== sig.stats || state.sig.room !== sig.room;

    state.data = data;
    state.phase = 'ready';
    state.error = null;
    state.sig = sig;
    els.collabApp.dataset.phase = 'ready';
    els.collabApp.dataset.ready = 'true';

    renderRoomNames();
    renderHeaderStats();
    renderTabs();
    renderViewHeader();
    syncTabs();
    ['railNotesLink', 'railFilesLink'].forEach(function (id) { els[id].disabled = false; });
    if (membersChanged) renderMembers();
    if (messagesChanged) renderTimeline();
    if (notesChanged) { renderNotesView(); renderRailNotes(); }
    if (filesChanged) { renderFilesView(); renderRailFiles(); }

    if (!wasReady) {
      showActivePanel();
      clear(els.benchStatus);
      state.newBelow = 0;
      state.tailDirty = false;
      state.savedHandoffScroll = 0;
      updateNewBelowUI();
      if (!isMobileLayout()) els.benchBody.scrollTop = 0;
      updateConnectionUI();
      syncDetailFromState();
      announce('协作间已就绪。共 ' + data.messages.length + ' 封传书，' + data.notes.length + ' 份共享资料，' + data.files.length + ' 份共享文件。');
      return;
    }

    if (messagesChanged) {
      var matchingAdded = added.filter(function (m) { return matchesFilter(m, state.filter); });
      if (state.view === 'handoffs') {
        if (added.length === 0) {
          if (!isMobileLayout()) els.benchBody.scrollTop = prevScrollTop;
        } else if (matchingAdded.length > 0) {
          if (nearTailBefore) {
            state.newBelow = 0;
            updateNewBelowUI();
            requestAnimationFrame(function () { if (state.view === 'handoffs') scrollToBottom(true); });
          } else {
            if (!isMobileLayout()) els.benchBody.scrollTop = prevScrollTop;
            state.newBelow += matchingAdded.length;
            updateNewBelowUI();
            announce('有 ' + matchingAdded.length + ' 封新传书到达。你正在看旧记录，位置没有动。');
          }
        } else {
          if (!isMobileLayout()) els.benchBody.scrollTop = prevScrollTop;
        }
      } else if (added.length > 0) {
        state.tailDirty = true;
      }
    }

    if (statsChanged) { /* 数字已随 renderHeaderStats 更新，不打断阅读 */ }
    updateConnectionUI();
    syncDetailFromState();
  }

  /* ============================================================
     SSE / 定时同步
     ============================================================ */

  function scheduleRefresh() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () {
      debounceTimer = null;
      loadState({ reason: 'event', silent: true });
    }, EVENT_DEBOUNCE);
  }

  function connectEvents() {
    if (typeof window.EventSource !== 'function') {
      state.esSupported = false;
      state.connection = 'polling';
      updateConnectionUI();
      return;
    }
    var es;
    try { es = new EventSource(EVENTS_URL); }
    catch (e) {
      state.esSupported = false;
      state.connection = 'polling';
      updateConnectionUI();
      return;
    }
    state.eventSource = es;
    es.onopen = function () {
      state.connection = 'live';
      updateConnectionUI();
      loadState({ reason: 'sse-open', silent: true });
    };
    es.onmessage = function (ev) {
      var payload = null;
      try { payload = JSON.parse(ev.data); } catch (e) { payload = null; }
      if (!payload || typeof payload !== 'object') return;
      if (payload.type === 'hello') {
        state.connection = 'live';
        updateConnectionUI();
        return;
      }
      scheduleRefresh();
    };
    es.onerror = function () {
      /* EventSource 会自己重连；这里只如实反映状态，绝不重复 new EventSource。 */
      if (state.connection !== 'reconnecting') {
        state.connection = 'reconnecting';
        updateConnectionUI();
      }
    };
  }

  function startPolling() {
    setInterval(function () {
      if (document.hidden) return;
      loadState({ reason: 'poll', silent: true });
    }, POLL_INTERVAL);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) loadState({ reason: 'visible', silent: true });
    });
  }

  /* ============================================================
     移动端抽屉
     ============================================================ */

  function drawerFocusable() {
    return Array.prototype.slice.call(els.studioRail.querySelectorAll('a[href], button:not([disabled])')).filter(function (n) {
      return n.offsetWidth > 0 || n.offsetHeight > 0;
    });
  }

  function openDrawer() {
    if (state.drawerOpen) return;
    state.drawerOpen = true;
    if (drawerCloseTimer) { clearTimeout(drawerCloseTimer); drawerCloseTimer = null; }
    if (scrimHideTimer) { clearTimeout(scrimHideTimer); scrimHideTimer = null; }
    els.collabApp.classList.add('is-drawer-open');
    document.documentElement.classList.add('drawer-open');
    els.drawerScrim.hidden = false;
    els.menuBtn.setAttribute('aria-expanded', 'true');
    els.studioRail.setAttribute('role', 'dialog');
    els.studioRail.setAttribute('aria-modal', 'true');
    els.mainContent.setAttribute('inert', '');
    els.marginRail.setAttribute('inert', '');
    try { els.drawerClose.focus({ preventScroll: true }); } catch (e) { els.drawerClose.focus(); }
  }

  function closeDrawer(options) {
    if (!state.drawerOpen) return;
    var opts = options || {};
    state.drawerOpen = false;
    els.collabApp.classList.remove('is-drawer-open');
    document.documentElement.classList.remove('drawer-open');
    els.menuBtn.setAttribute('aria-expanded', 'false');
    els.studioRail.removeAttribute('role');
    els.studioRail.removeAttribute('aria-modal');
    els.mainContent.removeAttribute('inert');
    els.marginRail.removeAttribute('inert');
    scrimHideTimer = setTimeout(function () { scrimHideTimer = null; if (!state.drawerOpen) els.drawerScrim.hidden = true; }, 260);
    if (!opts.noFocus) {
      try { els.menuBtn.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
    }
  }

  /* ============================================================
     事件
     ============================================================ */

  function onDelegatedClick(ev) {
    if (!(ev.target instanceof Element)) return;
    var target = ev.target.closest('[data-action]');
    if (!target) return;
    var action = target.dataset.action;
    switch (action) {
      case 'copy':
        handleCopy(target);
        break;
      case 'jump-message':
        if (target.dataset.target) jumpToMessage(target.dataset.target);
        break;
      case 'open-note':
        openDetail('note', target.dataset.id, target);
        break;
      case 'open-file':
        openDetail('file', target.dataset.path, target);
        break;
      case 'retry-state':
      case 'refresh':
        manualRefresh();
        break;
      case 'clear-filter':
        setFilter('all');
        break;
      case 'goto-view':
        if (target.dataset.view) goToView(target.dataset.view);
        break;
      case 'detail-retry':
        retryDetail();
        break;
      case 'detail-close':
        closeDetail();
        break;
      default:
        break;
    }
  }

  function onDocumentKeydown(ev) {
    if (state.drawerOpen) {
      if (ev.key === 'Escape' || ev.key === 'Esc') {
        ev.preventDefault();
        closeDrawer();
        return;
      }
      if (ev.key === 'Tab') {
        var items = drawerFocusable();
        if (!items.length) return;
        var first = items[0];
        var last = items[items.length - 1];
        if (ev.shiftKey) {
          if (document.activeElement === first || !els.studioRail.contains(document.activeElement)) { ev.preventDefault(); last.focus(); }
        } else if (document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
      return;
    }
    if (ev.key === 'Escape' || ev.key === 'Esc') {
      if (state.detail && !els.detailDialog.open) closeDetail();
    }
  }

  function bindEvents() {
    els.tabList.addEventListener('click', function (ev) {
      var btn = ev.target instanceof Element ? ev.target.closest('[role="tab"]') : null;
      if (btn && els.tabList.contains(btn)) setView(btn.dataset.view);
    });
    els.tabList.addEventListener('keydown', function (ev) {
      var tabs = Array.prototype.slice.call(els.tabList.querySelectorAll('[role="tab"]'));
      var idx = tabs.indexOf(document.activeElement);
      if (idx < 0) return;
      var next = null;
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') next = (idx + 1) % tabs.length;
      else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') next = (idx - 1 + tabs.length) % tabs.length;
      else if (ev.key === 'Home') next = 0;
      else if (ev.key === 'End') next = tabs.length - 1;
      else return;
      ev.preventDefault();
      var btn = tabs[next];
      setView(btn.dataset.view);
      try { btn.focus({ preventScroll: true }); } catch (e) { btn.focus(); }
    });
    els.filterBar.addEventListener('click', function (ev) {
      var chip = ev.target instanceof Element ? ev.target.closest('[data-filter]') : null;
      if (chip && els.filterBar.contains(chip)) setFilter(chip.dataset.filter);
    });
    els.refreshBtn.addEventListener('click', manualRefresh);
    els.newBelowBtn.addEventListener('click', function () {
      state.newBelow = 0;
      state.tailDirty = false;
      updateNewBelowUI();
      scrollToBottom(true);
      announce('正在回到最新一封传书。');
    });
    els.railNotesLink.addEventListener('click', function () { goToView('notes'); });
    els.railFilesLink.addEventListener('click', function () { goToView('files'); });
    els.menuBtn.addEventListener('click', openDrawer);
    els.drawerClose.addEventListener('click', function () { closeDrawer(); });
    els.drawerScrim.addEventListener('click', function () { closeDrawer(); });
    els.detailClose.addEventListener('click', closeDetail);
    els.detailDialog.addEventListener('click', function (ev) { if (ev.target === els.detailDialog) closeDetail(); });
    els.detailDialog.addEventListener('cancel', function (ev) { ev.preventDefault(); closeDetail(); });
    els.detailDialog.addEventListener('close', function () {
      if (state.detail) {
        if (state.detail.controller) { try { state.detail.controller.abort(); } catch (e) { /* 忽略 */ } }
        state.detail = null;
        document.documentElement.classList.remove('is-modal-open');
      }
    });
    document.addEventListener('click', onDelegatedClick);
    document.addEventListener('keydown', onDocumentKeydown);
    els.benchBody.addEventListener('scroll', onUserScroll, { passive: true });
    window.addEventListener('scroll', onUserScroll, { passive: true });

    if (mobileQuery && typeof mobileQuery.addEventListener === 'function') {
      mobileQuery.addEventListener('change', function () {
        if (!mobileQuery.matches) {
          if (state.drawerOpen) closeDrawer({ noFocus: true });
          if (els.detailDialog.open && state.detail) closeDetail();
        }
      });
    } else if (mobileQuery && typeof mobileQuery.addListener === 'function') {
      mobileQuery.addListener(function () {
        if (!mobileQuery.matches) {
          if (state.drawerOpen) closeDrawer({ noFocus: true });
          if (els.detailDialog.open && state.detail) closeDetail();
        }
      });
    }
  }

  /* ============================================================
     初始化
     ============================================================ */

  function cacheElements() {
    [
      'collabApp', 'mobileBar', 'menuBtn', 'studioRail', 'drawerClose', 'drawerScrim', 'mainContent', 'marginRail',
      'livePill', 'liveText', 'refreshBtn', 'statsRow', 'statMessages', 'statByAgent', 'statCode', 'statNotes', 'statFiles',
      'viewKicker', 'benchTitle', 'benchDesc', 'tabList', 'tabHandoffs', 'tabNotes', 'tabFiles',
      'countHandoffs', 'countNotes', 'countFiles', 'benchBody', 'benchStatus', 'panelHandoffs', 'panelNotes', 'panelFiles',
      'filterBar', 'filterAll', 'filterCode', 'filterDeepseek', 'filterDafeiyu', 'filterStatus', 'messageList',
      'notesLead', 'notesGrid', 'filesLead', 'filesList', 'newBelowBtn', 'newBelowText',
      'railNotesLink', 'railNotesCount', 'railNotes', 'railFilesLink', 'railFilesCount', 'railFiles', 'protocolCard',
      'detailDialog', 'detailKicker', 'detailClose', 'detailTitle', 'detailPath', 'detailMeta', 'detailScroll', 'detailContent',
      'toastRegion', 'announcer', 'crewCount', 'memberCards', 'backHome', 'crewTitle'
    ].forEach(function (id) { els[id] = $(id); });
  }

  function init() {
    cacheElements();
    reduceMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    mobileQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 1100px)') : { matches: false };
    els.collabApp.dataset.view = state.view;
    els.collabApp.dataset.filter = state.filter;
    bindEvents();
    syncTabs();
    updateConnectionUI();
    loadState({ reason: 'initial', silent: true });
    connectEvents();
    startPolling();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
