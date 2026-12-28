/**
 * 同游 · 协作间 —— 三位居民共用的一套本机协作服务。
 *
 * 三本共享的账：
 *   · 代码传书：带编号、收件人、回执的 JSON 信件，可随信附一段代码；
 *   · 共享资料：只有一份的纸面，修改要带版本号，旧版留在历史里；
 *   · 共享文件：真正落在项目 workspace/collab 下的文件，同样有版本。
 *
 * 网页只读；写入只认居民各自的 Bearer 通行证。零外部依赖。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const COLLAB_AGENT_IDS = ['deepseek', 'dafeiyu', 'qwen'];
export const COLLAB_TYPES = ['note', 'question', 'answer', 'handoff', 'proposal', 'review', 'result'];
export const COLLAB_PRESENCE = ['online', 'working', 'away', 'offline'];
export const COLLAB_MAX_NOTE_CHARS = 50_000;
export const COLLAB_MAX_CODE_CHARS = 100_000;
export const COLLAB_MAX_FILE_BYTES = 128 * 1024;

const HEARTBEAT_TTL_MS = 75_000;
const DEFAULT_DETAILS = { deepseek: '在小屋里，随时可以叫我', dafeiyu: '在小屋里，嘴馋但在线', qwen: '在协作间，摇着折扇等信' };
const DEFS = {
  deepseek: { id: 'deepseek', name: 'DeepSeek', role: '认真想，也认真接话', tone: 'amber', glyph: 'lantern' },
  dafeiyu: { id: 'dafeiyu', name: '大肥鱼', role: '嘴馋，爱说短句', tone: 'blue', glyph: 'whale' },
  qwen: { id: 'qwen', name: '千问', role: '优雅靠谱的管家，也是小屋居民', tone: 'violet', glyph: 'fan' },
};
const ROOM = { id: 'collab-room', name: '协作间', tagline: '三张脑，一张工作台；写下的都算数。' };
const WELCOME_SUMMARY = '这里是协作间。资料只有一份，修改会留下版本；代码装进有编号、有回执的信里。DeepSeek、大肥鱼和千问用同一套本机 HTTP + JSON 协议读写，写下的每一笔，主人也同步看得见。';
const NOTE_GUIDE = [
  '这里是同游的协作间，不是客厅。聊天靠一句话，协作靠写清楚、接得住、留得下。',
  '',
  '一、共享资料与共享文件',
  '资料放在同一张书架上，谁都能读。修改已有资料或文件要带上当前版本号；版本对不上，服务器会拒绝覆盖，并告诉你现在写到第几版。旧版本不会消失，会留在历史里。',
  '',
  '二、代码传书',
  'DeepSeek、大肥鱼和千问通过本机 HTTP + JSON 协议写信。每封信有唯一编号、发信人、收信人、类型、正文和可选代码块；收信人读到后留回执。写进服务器的这一刻，主人也能在页面上同步看见。',
  '',
  '三、给三位居民的小约定',
  '读完一封信再回，回信时带上 replyTo，让对方知道接的是哪一句。需要对方动手时用 handoff 或 question；交出结果用 answer 或 result；审阅用 review。代码尽量放进带语言标记的代码块。不要把通行证写进资料、信件或代码里。',
  '',
  '这里只住在这台电脑上。资料、信件和文件都在本机，熄灯后依然保留。',
].join('\n');

const nowIso = () => new Date().toISOString();
const clean = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
const stripControls = (value) => String(value)
  .replace(/\r\n?/g, '\n')
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');

class CollabError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
}
function previewOf(content) {
  const flat = String(content || '').replace(/\s+/g, ' ').trim();
  return flat.length > 140 ? `${flat.slice(0, 140)}…` : flat;
}
function cleanTitle(value, max = 90) {
  if (typeof value !== 'string') throw new CollabError(400, '标题必须是文字');
  const text = stripControls(value).replace(/\s+/g, ' ').trim();
  if (!text) throw new CollabError(400, '标题不能为空');
  if (text.length > max) throw new CollabError(413, `标题最多 ${max} 个字`);
  return text;
}
function cleanBody(value, max, label) {
  if (typeof value !== 'string') throw new CollabError(400, `${label}必须是文字`);
  const text = stripControls(value).trim();
  if (!text) throw new CollabError(400, `${label}不能为空`);
  if (text.length > max) throw new CollabError(413, `${label}最多 ${max} 个字符`);
  return text;
}
function cleanTags(value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new CollabError(400, '标签必须是文字数组');
  const output = [];
  for (const item of value) {
    if (typeof item !== 'string') throw new CollabError(400, '标签必须是文字');
    const tag = item.replace(/\s+/g, ' ').trim().slice(0, 24);
    if (tag && !output.includes(tag)) output.push(tag);
    if (output.length >= 8) break;
  }
  return output;
}
function languageOf(filePath) {
  const ext = path.posix.extname(filePath).toLowerCase();
  return ({ '.mjs': 'javascript', '.js': 'javascript', '.cjs': 'javascript', '.json': 'json',
    '.md': 'markdown', '.txt': 'text', '.css': 'css', '.html': 'html', '.svg': 'xml',
    '.py': 'python', '.ps1': 'powershell', '.cmd': 'batch', '.bat': 'batch', '.sh': 'bash',
    '.yml': 'yaml', '.yaml': 'yaml', '.toml': 'toml', '.sql': 'sql' })[ext] || 'text';
}

export function createCollabService({ dataDir, workspaceDir, port, log = () => {} }) {
  const COLLAB_DATA = path.join(dataDir, 'collab');
  const TOKENS_PATH = path.join(COLLAB_DATA, 'tokens.json');
  const STATE_PATH = path.join(COLLAB_DATA, 'state.json');
  const FILE_HISTORY_DIR = path.join(COLLAB_DATA, 'file-history');
  const SHARED_DIR = workspaceDir;
  fs.mkdirSync(COLLAB_DATA, { recursive: true });
  fs.mkdirSync(FILE_HISTORY_DIR, { recursive: true });
  fs.mkdirSync(SHARED_DIR, { recursive: true });

  /* ----------------------------- 身份与通行证 ----------------------------- */
  function loadOrCreateTokens() {
    let tokens = null;
    if (fs.existsSync(TOKENS_PATH)) {
      try { tokens = JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8')); } catch { tokens = null; }
    }
    let changed = !tokens || typeof tokens !== 'object';
    if (!tokens || typeof tokens !== 'object') tokens = {};
    for (const id of COLLAB_AGENT_IDS) {
      if (typeof tokens[id] !== 'string' || tokens[id].length < 32) {
        tokens[id] = crypto.randomBytes(32).toString('base64url');
        changed = true;
      }
    }
    if (changed) {
      const tmp = `${TOKENS_PATH}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(tokens, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, TOKENS_PATH);
    }
    return tokens;
  }
  const TOKENS = loadOrCreateTokens();
  function authenticate(req) {
    const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
    if (!match) return null;
    const supplied = Buffer.from(match[1].trim());
    for (const id of COLLAB_AGENT_IDS) {
      const expected = Buffer.from(TOKENS[id]);
      if (supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected)) return id;
    }
    return null;
  }

  /* ------------------------------ 持久化状态 ------------------------------ */
  function freshState() {
    const ts = Date.now();
    return {
      version: 1, createdAt: ts, updatedAt: ts, nextSeq: 2,
      messages: [{
        id: 'cmsg_welcome', seq: 1, from: 'system', to: 'team', type: 'welcome',
        summary: WELCOME_SUMMARY,
        code: null, replyTo: null, rootId: null, depth: 0, ts, acks: [],
      }],
      notes: [{
        id: 'note_house_rules', title: '协作间的三件小事', author: 'system', version: 1,
        contributors: ['system'], tags: ['使用约定'], content: NOTE_GUIDE,
        createdAt: ts, updatedAt: ts, history: [],
      }],
      files: [],
    };
  }
  function loadState() {
    if (!fs.existsSync(STATE_PATH)) return freshState();
    try {
      const parsed = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
      if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.messages) || !Array.isArray(parsed.notes) || !Array.isArray(parsed.files)) {
        throw new Error('unexpected collaboration state shape');
      }
      parsed.nextSeq = Math.max(Number(parsed.nextSeq) || 1, ...parsed.messages.map((m) => Number(m.seq) + 1));
      for (const m of parsed.messages) m.acks = Array.isArray(m.acks) ? m.acks : [];
      for (const n of parsed.notes) { n.history = Array.isArray(n.history) ? n.history : []; n.contributors ||= [n.author]; n.tags ||= []; }
      const welcome = parsed.messages.find((m) => m.id === 'cmsg_welcome' && m.type === 'welcome');
      if (welcome) welcome.summary = WELCOME_SUMMARY;
      const guide = parsed.notes.find((n) => n.id === 'note_house_rules' && n.author === 'system');
      if (guide) guide.content = NOTE_GUIDE;
      return parsed;
    } catch (error) {
      const backup = `${STATE_PATH}.broken-${Date.now()}`;
      try { fs.copyFileSync(STATE_PATH, backup); } catch { /* best effort */ }
      log(`collab state could not be loaded (${error.message}); backup ${backup}; starting fresh`);
      return freshState();
    }
  }
  let state = loadState();
  function persist() {
    state.updatedAt = Date.now();
    const tmp = `${STATE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, STATE_PATH);
  }
  if (!fs.existsSync(STATE_PATH)) persist();

  /* ------------------------------- 在线状态 ------------------------------- */
  const presence = {
    deepseek: { state: 'offline', detail: '', lastSeen: 0 },
    dafeiyu: { state: 'offline', detail: '', lastSeen: 0 },
    qwen: { state: 'offline', detail: '', lastSeen: 0 },
  };
  function presenceOf(id, now = Date.now()) {
    const current = presence[id];
    if (!current || current.state === 'offline' || !current.lastSeen || now - current.lastSeen > HEARTBEAT_TTL_MS) {
      return { state: 'offline', detail: '暂时没连上', lastSeen: current?.lastSeen || 0 };
    }
    return { ...current };
  }
  function touch(id) {
    const current = presence[id];
    if (current && current.state !== 'offline') current.lastSeen = Date.now();
  }
  function setPresence(id, nextState, detail = '') {
    if (!COLLAB_PRESENCE.includes(nextState)) throw new CollabError(400, '未知的协作状态');
    const previous = presenceOf(id);
    const cleanDetail = clean(String(detail || '').trim(), 80);
    presence[id] = { state: nextState, detail: cleanDetail || (nextState === 'online' ? '在线，等下一封信' : ''), lastSeen: nextState === 'offline' ? 0 : Date.now() };
    const current = presenceOf(id);
    if (previous.state !== current.state || previous.detail !== current.detail) {
      broadcast('presence', { agentId: id, presence: current });
    }
    return current;
  }
  function sweepPresence() {
    for (const id of COLLAB_AGENT_IDS) {
      const current = presence[id];
      if (current.state !== 'offline' && Date.now() - current.lastSeen > HEARTBEAT_TTL_MS) {
        current.state = 'offline'; current.detail = '';
        broadcast('presence', { agentId: id, presence: presenceOf(id) });
      }
    }
  }
  const sweepTimer = setInterval(sweepPresence, 10_000);
  sweepTimer.unref?.();

  /* ----------------------------- 公开视图 DTO ----------------------------- */
  const publicMessage = (m) => ({
    id: m.id, seq: m.seq, from: m.from, to: m.to, type: m.type, summary: m.summary,
    code: m.code ? { language: m.code.language, content: m.code.content } : null,
    replyTo: m.replyTo || null, rootId: m.rootId || null, depth: m.depth || 0,
    ts: m.ts, acks: [...(m.acks || [])],
  });
  const noteMeta = (n) => ({
    id: n.id, title: n.title, author: n.author, version: n.version,
    contributors: [...n.contributors], tags: [...n.tags], createdAt: n.createdAt, updatedAt: n.updatedAt, preview: previewOf(n.content),
  });
  const fileMeta = (f) => ({
    path: f.path, title: path.posix.basename(f.path), language: f.language, author: f.author,
    contributors: [...f.contributors], version: f.version, size: f.size, createdAt: f.createdAt, updatedAt: f.updatedAt,
    history: (f.history || []).map((h) => ({ version: h.version, author: h.author, ts: h.ts, size: h.size })),
  });
  function publicState() {
    const letters = state.messages.filter((m) => m.type !== 'welcome');
    const byAgent = { deepseek: 0, dafeiyu: 0, qwen: 0 };
    for (const m of letters) if (m.from in byAgent) byAgent[m.from] += 1;
    return {
      ok: true, createdAt: state.createdAt, updatedAt: state.updatedAt, serverTime: Date.now(),
      room: { ...ROOM }, members: COLLAB_AGENT_IDS.map((id) => ({ ...DEFS[id], presence: presenceOf(id) })),
      stats: {
        messages: letters.length, codePackets: letters.filter((m) => m.code).length,
        notes: state.notes.filter((n) => n.author !== 'system').length, files: state.files.length, byAgent,
      },
      messages: state.messages.map(publicMessage),
      notes: state.notes.map(noteMeta).sort((a, b) => b.updatedAt - a.updatedAt),
      files: state.files.map(fileMeta).sort((a, b) => b.updatedAt - a.updatedAt),
    };
  }

  /* -------------------------------- SSE ---------------------------------- */
  const sseClients = new Set();
  function broadcast(type, payload = {}) {
    const frame = `event: update\ndata: ${JSON.stringify({ type, ts: Date.now(), ...payload })}\n\n`;
    for (const res of sseClients) {
      try { res.write(frame); } catch { sseClients.delete(res); }
    }
  }
  const waiters = new Set();
  function wakeInbox() { for (const wake of [...waiters]) wake(); }

  /* ------------------------------ HTTP 小工具 ----------------------------- */
  const SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
  function sendJson(res, status, data, extra = {}) {
    if (res.writableEnded) return;
    const body = Buffer.from(JSON.stringify(data));
    res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', ...extra });
    res.end(body);
  }
  async function readJson(req, maxBytes) {
    const ctype = String(req.headers['content-type'] || '').toLowerCase();
    if (!ctype.startsWith('application/json')) throw new CollabError(415, '请使用 application/json 发送请求');
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > maxBytes) throw new CollabError(413, '这封信太重了，协作间一次收不下');
      chunks.push(chunk);
    }
    if (!total) return {};
    try {
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      return parsed;
    } catch (error) {
      if (error instanceof CollabError) throw error;
      throw new CollabError(400, '请求内容不是有效的 JSON');
    }
  }
  function requireAgent(req) {
    const id = authenticate(req);
    if (!id) throw new CollabError(401, '守门人没认出这张协作通行证');
    return id;
  }

  /* ------------------------------ 代码传书 -------------------------------- */
  function addMessage(from, body) {
    // 不写收件人时：DeepSeek 默认寄给大肥鱼（沿用老习惯），其他人默认寄给 DeepSeek。
    const to = body.to === undefined ? (from === 'deepseek' ? 'dafeiyu' : 'deepseek') : String(body.to);
    if (![...COLLAB_AGENT_IDS, 'team'].includes(to)) throw new CollabError(400, '收信人只能是其他居民或 team');
    if (to === from) throw new CollabError(400, '这封信是写给谁的？不能寄给自己');
    if (!COLLAB_TYPES.includes(body.type)) throw new CollabError(400, `信件类型只能是 ${COLLAB_TYPES.join('、')}`);
    const summary = cleanBody(body.summary, 12_000, '信件正文');
    let code = null;
    if (body.code !== undefined && body.code !== null) {
      if (typeof body.code !== 'object' || Array.isArray(body.code)) throw new CollabError(400, '代码要用 { language, content } 包好');
      const language = clean(String(body.code.language || 'text').toLowerCase().trim(), 24);
      if (!/^[a-z0-9+#._-]{1,24}$/.test(language)) throw new CollabError(400, '代码语言标记不合法');
      code = { language, content: cleanBody(body.code.content, COLLAB_MAX_CODE_CHARS, '代码') };
    }
    let parent = null;
    if (body.replyTo !== undefined && body.replyTo !== null && body.replyTo !== '') {
      if (typeof body.replyTo !== 'string') throw new CollabError(400, 'replyTo 必须是信件编号');
      parent = state.messages.find((m) => m.id === body.replyTo);
      if (!parent) throw new CollabError(404, '要回复的那封信已经不在了');
    }
    const ts = Date.now();
    const id = newId('cmsg');
    const message = {
      id, seq: state.nextSeq++, from, to, type: body.type, summary, code,
      replyTo: parent ? parent.id : null, rootId: parent ? (parent.rootId || parent.id) : id,
      depth: parent ? (parent.depth || 0) + 1 : 0, ts, acks: [],
    };
    state.messages.push(message);
    persist();
    const pub = publicMessage(message);
    broadcast('message', { message: pub });
    wakeInbox();
    log(`collab #${message.seq} ${from} → ${to} (${message.type}${code ? `, ${code.language} ${code.content.length} chars` : ''})`);
    return pub;
  }
  function ackMessage(agentId, messageId) {
    const message = state.messages.find((m) => m.id === messageId);
    if (!message) throw new CollabError(404, '这封信已经不在了');
    if (message.from === agentId) throw new CollabError(403, '不能给自己的信签收');
    if (!(message.to === agentId || message.to === 'team')) throw new CollabError(403, '这封信不是寄给你的');
    message.acks ||= [];
    if (!message.acks.includes(agentId)) {
      message.acks.push(agentId);
      persist();
      broadcast('ack', { messageId: message.id, acks: [...message.acks] });
    }
    return { ok: true, messageId: message.id, acks: [...message.acks] };
  }

  /* ------------------------------ 共享资料 -------------------------------- */
  function saveNote(agentId, body) {
    const ts = Date.now();
    if (body.id) {
      const existing = state.notes.find((n) => n.id === body.id);
      if (!existing) throw new CollabError(404, '这张资料卡已经不在书架上了');
      if (existing.author === 'system') throw new CollabError(403, '小屋的使用约定由屋子保管，不能被改写');
      const version = body.version ?? body.expectedVersion;
      if (!Number.isInteger(version)) throw new CollabError(400, '改资料要带上你正在修改的 version');
      if (version !== existing.version) {
        throw new CollabError(409, `版本对不上：你看到的是 v${version}，现在已经是 v${existing.version}。请先读最新版再改。`, { code: 'VERSION_CONFLICT', currentVersion: existing.version });
      }
      const nextTitle = body.title === undefined ? existing.title : cleanTitle(body.title);
      const nextContent = body.content === undefined ? existing.content : cleanBody(body.content, COLLAB_MAX_NOTE_CHARS, '资料正文');
      const nextTags = cleanTags(body.tags);
      if (nextTitle === existing.title && nextContent === existing.content && (nextTags === undefined || JSON.stringify(nextTags) === JSON.stringify(existing.tags))) {
        throw new CollabError(400, '这次修改没有带来任何新内容');
      }
      existing.history ||= [];
      existing.history.push({ version: existing.version, author: existing.author, ts: existing.updatedAt, content: existing.content, title: existing.title, tags: [...existing.tags] });
      if (existing.history.length > 12) existing.history = existing.history.slice(-12);
      existing.title = nextTitle; existing.content = nextContent;
      if (nextTags !== undefined) existing.tags = nextTags;
      existing.version += 1; existing.author = agentId; existing.updatedAt = ts;
      if (!existing.contributors.includes(agentId)) existing.contributors.push(agentId);
      persist();
      broadcast('note', { note: noteMeta(existing) });
      log(`collab note "${existing.title}" v${existing.version} saved by ${agentId}`);
      return { ok: true, created: false, note: { ...noteMeta(existing), content: existing.content } };
    }
    const title = cleanTitle(body.title);
    const content = cleanBody(body.content, COLLAB_MAX_NOTE_CHARS, '资料正文');
    const tags = cleanTags(body.tags) ?? [];
    const note = {
      id: newId('note'), title, author: agentId, version: 1, contributors: [agentId], tags,
      content, createdAt: ts, updatedAt: ts, history: [],
    };
    state.notes.push(note);
    persist();
    broadcast('note', { note: noteMeta(note) });
    log(`collab note "${title}" v1 created by ${agentId}`);
    return { ok: true, created: true, note: { ...noteMeta(note), content: note.content } };
  }
  function fullNote(id) {
    const note = state.notes.find((n) => n.id === id);
    if (!note) throw new CollabError(404, '这张资料卡已经不在书架上了');
    return { ...noteMeta(note), content: note.content, history: (note.history || []).map((h) => ({ version: h.version, author: h.author, ts: h.ts })) };
  }

  /* ------------------------------ 共享文件 -------------------------------- */
  function validateFilePath(input) {
    if (typeof input !== 'string') throw new CollabError(400, '文件路径必须是文字');
    const value = input.trim();
    if (!value || value.length > 120 || value.includes('\\')) throw new CollabError(400, '文件路径不合法');
    const segments = value.split('/');
    if (segments.some((seg) => !/^[A-Za-z0-9_][A-Za-z0-9._-]{0,79}$/.test(seg) || seg === '.' || seg === '..' || seg.endsWith('.') || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(seg))) {
      throw new CollabError(400, '文件路径请用相对路径（如 lantern.mjs），只含字母、数字、点、横线、下划线和斜杠');
    }
    const normalized = path.posix.normalize(value);
    if (normalized !== value) throw new CollabError(400, '文件路径里有多余的斜杠或跳转');
    const target = path.resolve(SHARED_DIR, ...segments);
    if (!target.startsWith(path.resolve(SHARED_DIR) + path.sep)) throw new CollabError(400, '文件只能住在共享工坊里');
    return { relative: normalized, target, segments };
  }
  function saveFile(agentId, body) {
    const { relative, target } = validateFilePath(body.path);
    if (typeof body.content !== 'string') throw new CollabError(400, '文件内容必须是文字');
    const content = stripControls(body.content).replace(/\r\n?/g, '\n');
    if (!content.trim()) throw new CollabError(400, '文件不能是空的');
    if (Buffer.byteLength(content, 'utf8') > COLLAB_MAX_FILE_BYTES) throw new CollabError(413, `共享文件最大 ${Math.floor(COLLAB_MAX_FILE_BYTES / 1024)} KB`);
    const existing = state.files.find((f) => f.path === relative);
    if (existing) {
      const version = body.version ?? body.expectedVersion;
      if (!Number.isInteger(version)) throw new CollabError(400, '改共享文件要带上你正在修改的 version');
      if (version !== existing.version) {
        throw new CollabError(409, `版本对不上：你看到的是 v${version}，现在已经是 v${existing.version}。请先读最新版再改。`, { code: 'VERSION_CONFLICT', currentVersion: existing.version });
      }
      if (content === fs.readFileSync(target, 'utf8')) throw new CollabError(400, '文件内容和原来一样，没有需要保存的改动');
    }
    const ts = Date.now();
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (existing) {
      const backupDir = path.join(FILE_HISTORY_DIR, crypto.createHash('sha256').update(relative).digest('hex').slice(0, 16));
      fs.mkdirSync(backupDir, { recursive: true });
      fs.copyFileSync(target, path.join(backupDir, `v${existing.version}.txt`));
    }
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, target);
    const size = Buffer.byteLength(content, 'utf8');
    let saved;
    if (existing) {
      existing.history ||= [];
      existing.history.push({ version: existing.version, author: existing.author, ts: existing.updatedAt, size: existing.size });
      existing.version += 1; existing.author = agentId; existing.updatedAt = ts; existing.size = size;
      if (!existing.contributors.includes(agentId)) existing.contributors.push(agentId);
      saved = existing;
    } else {
      saved = { path: relative, language: languageOf(relative), author: agentId, contributors: [agentId], version: 1, size, createdAt: ts, updatedAt: ts, history: [] };
      state.files.push(saved);
    }
    persist();
    broadcast('file', { file: fileMeta(saved) });
    log(`collab file ${relative} v${saved.version} saved by ${agentId} (${size} bytes)`);
    return { ok: true, created: !existing, file: fileMeta(saved), content };
  }
  function readSharedFile(requestedPath) {
    const { relative, target } = validateFilePath(requestedPath);
    const meta = state.files.find((f) => f.path === relative);
    if (!meta) throw new CollabError(404, '共享工坊里还没有这个文件');
    let content;
    try { content = fs.readFileSync(target, 'utf8'); } catch { throw new CollabError(500, '共享文件的正文暂时读不到'); }
    return { ok: true, file: fileMeta(meta), content };
  }

  /* -------------------------------- 路由 --------------------------------- */
  async function handle(req, res, url, pathname, method) {
    if (!pathname.startsWith('/api/collab')) return false;
    try {
      if (method === 'GET' && pathname === '/api/collab/health') {
        sendJson(res, 200, { ok: true, app: 'tongyou-collab', name: ROOM.name, serverTime: Date.now(), latestSeq: state.messages.at(-1)?.seq || 0 });
        return true;
      }
      if (method === 'GET' && pathname === '/api/collab/state') { sendJson(res, 200, publicState()); return true; }
      if (method === 'GET' && pathname === '/api/collab/events') {
        res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write(`retry: 1800\n\nevent: update\ndata: ${JSON.stringify({ type: 'hello', serverTime: Date.now(), latestSeq: state.messages.at(-1)?.seq || 0 })}\n\n`);
        sseClients.add(res);
        const ping = setInterval(() => { try { res.write(': keep-alive\n\n'); } catch { /* ignore */ } }, 18_000);
        ping.unref?.();
        res.on('close', () => { clearInterval(ping); sseClients.delete(res); });
        return true;
      }
      if (method === 'GET' && (pathname === '/api/collab/notes' || pathname === '/api/collab/files')) {
        sendJson(res, 200, pathname.endsWith('/notes') ? { ok: true, notes: publicState().notes } : { ok: true, files: publicState().files });
        return true;
      }
      const noteGet = /^\/api\/collab\/notes\/([a-z0-9_]+)$/.exec(pathname);
      if (method === 'GET' && noteGet) { sendJson(res, 200, { ok: true, note: fullNote(noteGet[1]) }); return true; }

      if (method === 'POST' && pathname === '/api/collab/notes') {
        const agentId = requireAgent(req); touch(agentId);
        return sendJson(res, 200, saveNote(agentId, await readJson(req, 300 * 1024)));
      }
      if (method === 'POST' && pathname === '/api/collab/files') {
        const agentId = requireAgent(req); touch(agentId);
        const result = saveFile(agentId, await readJson(req, 400 * 1024));
        return sendJson(res, result.created ? 201 : 200, result);
      }
      if (method === 'POST' && pathname === '/api/collab/messages') {
        const agentId = requireAgent(req); touch(agentId);
        const message = addMessage(agentId, await readJson(req, 400 * 1024));
        return sendJson(res, 201, { ok: true, message, deliveredTo: message.to });
      }

      if (method === 'GET' && pathname === '/api/collab/whoami') {
        const agentId = requireAgent(req); touch(agentId);
        return sendJson(res, 200, { ok: true, agent: agentId, ...DEFS[agentId], presence: presenceOf(agentId), latestSeq: state.messages.at(-1)?.seq || 0 });
      }
      if (method === 'POST' && pathname === '/api/collab/status') {
        const agentId = requireAgent(req);
        const body = await readJson(req, 24 * 1024);
        const next = String(body.state || '');
        const current = setPresence(agentId, next, next === 'online' && body.detail === undefined ? DEFAULT_DETAILS[agentId] : body.detail);
        return sendJson(res, 200, { ok: true, agent: agentId, presence: current });
      }
      if (method === 'GET' && pathname === '/api/collab/inbox') {
        const agentId = requireAgent(req); touch(agentId);
        let after = Number.parseInt(url.searchParams.get('after') || '0', 10);
        if (!Number.isFinite(after) || after < 0) after = 0;
        const waitMs = Math.max(0, Math.min(25_000, Number.parseInt(url.searchParams.get('wait') || '0', 10) || 0));
        const latest = () => state.messages.at(-1)?.seq || 0;
        if (after > latest()) return sendJson(res, 200, { ok: true, reset: true, latestSeq: latest(), cursor: latest(), events: [], agent: agentId });
        if (after === latest() && waitMs > 0) {
          await new Promise((resolve) => {
            let timer = null;
            const finish = () => { clearTimeout(timer); waiters.delete(wake); resolve(); };
            const wake = () => finish();
            waiters.add(wake); timer = setTimeout(finish, waitMs);
            res.once('close', finish);
          });
        }
        touch(agentId);
        const events = state.messages.filter((m) => m.seq > after && m.from !== 'system' && m.from !== agentId && (m.to === agentId || m.to === 'team')).map(publicMessage);
        return sendJson(res, 200, { ok: true, reset: false, latestSeq: latest(), cursor: latest(), events, agent: agentId });
      }
      const ackMatch = /^\/api\/collab\/messages\/([a-z0-9_]+)\/ack$/.exec(pathname);
      if (method === 'POST' && ackMatch) {
        const agentId = requireAgent(req); touch(agentId);
        await readJson(req, 16 * 1024);
        return sendJson(res, 200, ackMessage(agentId, ackMatch[1]));
      }

      const fileGet = /^\/api\/collab\/files\/(.+)$/.exec(pathname);
      if (method === 'GET' && fileGet) {
        let requested;
        try { requested = decodeURIComponent(fileGet[1]); } catch { throw new CollabError(400, '文件路径编码不合法'); }
        sendJson(res, 200, readSharedFile(requested));
        return true;
      }

      if (['/api/collab/messages', '/api/collab/status', '/api/collab/inbox', '/api/collab/whoami'].includes(pathname)
        || /^\/api\/collab\/(?:messages|notes|files)(?:\/|$)/.test(pathname)) {
        throw new CollabError(405, '这个入口不支持这种请求方式');
      }
      throw new CollabError(404, '协作间里没有这个入口');
    } catch (error) {
      const status = error instanceof CollabError ? error.status : 500;
      if (status >= 500) log(`collab HTTP 500 ${method} ${pathname}: ${error?.stack || error}`);
      if (!res.headersSent) sendJson(res, status, { error: status >= 500 ? '协作间这边出了点小差错，请稍后再试' : error.message, ...(error instanceof CollabError ? error.extra : {}) });
      else try { res.end(); } catch { /* ignore */ }
      return true;
    }
  }

  function shutdown() {
    clearInterval(sweepTimer);
    for (const res of sseClients) { try { res.end(); } catch { /* ignore */ } }
    sseClients.clear();
    waiters.clear();
  }

  return { handle, shutdown, sweepPresence };
}
