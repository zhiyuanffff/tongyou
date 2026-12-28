#!/usr/bin/env node
/**
 * 同游 · 一间只属于这台电脑的共享小屋
 * Zero-dependency Node server: persistent room, live SSE, and authenticated
 * inbox/outbox endpoints for the three resident agents.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createCollabService } from './collab/service.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.resolve(process.env.TONGYOU_DATA_DIR || path.join(ROOT, 'data'));
const PORT = Number(process.env.TONGYOU_PORT || 4788);
const HOST = '127.0.0.1';
const HEARTBEAT_TTL_MS = 90_000;
const MAX_AI_REPLIES_PER_THREAD = 6;
const MAX_AGENT_DEPTH = 3;
const MAX_MESSAGE_CHARS = 8000;
const ALLOWED_REACTIONS = ['❤️', '😂', '👍', '🤔', '🎉', '🐟'];
const AGENT_IDS = ['deepseek', 'dafeiyu', 'qwen'];
const ROOM = {
  id: 'our-little-room',
  name: '我们的小屋',
  tagline: '四个人，一间会记住话的小屋。',
};
const MEMBER_DEFS = {
  you: { id: 'you', name: '你', kind: 'human', role: '这间屋子的主人', tone: 'coral', glyph: 'you' },
  deepseek: { id: 'deepseek', name: 'DeepSeek', kind: 'agent', role: '认真想，也认真接话', tone: 'amber', glyph: 'lantern' },
  dafeiyu: { id: 'dafeiyu', name: '大肥鱼', kind: 'agent', role: '嘴馋，爱说短句', tone: 'blue', glyph: 'whale' },
  qwen: { id: 'qwen', name: '千问', kind: 'agent', role: '优雅靠谱的管家，也是小屋居民', tone: 'violet', glyph: 'fan' },
};
const MEMBER_ORDER = ['deepseek', 'dafeiyu', 'qwen', 'you'];
const MEMBERS_PUBLIC = MEMBER_ORDER.map((id) => MEMBER_DEFS[id]);

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'logs'), { recursive: true });
const STATE_PATH = path.join(DATA_DIR, 'room.json');
const TOKENS_PATH = path.join(DATA_DIR, 'bridge-tokens.json');
const PID_PATH = path.join(DATA_DIR, 'server.pid');
const LOG_DIR = path.join(DATA_DIR, 'logs');
const COLLAB_WORKSPACE_DIR = path.resolve(process.env.TONGYOU_COLLAB_WORKSPACE || path.join(ROOT, 'workspace', 'collab'));

/* ------------------------------------------------------------------ */
/* Errors, small helpers                                               */
/* ------------------------------------------------------------------ */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const nowIso = () => new Date().toISOString();
const clampString = (s, max) => (typeof s === 'string' ? s.slice(0, max) : '');
function writeLog(line) {
  try {
    fs.appendFileSync(path.join(LOG_DIR, 'server.log'), `[${nowIso()}] ${line}\n`, 'utf8');
  } catch { /* logging must never break the room */ }
}
function newId(prefix = 'msg') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
}
const collab = createCollabService({ dataDir: DATA_DIR, workspaceDir: COLLAB_WORKSPACE_DIR, port: PORT, log: writeLog });

/* ------------------------------------------------------------------ */
/* Bridge tokens (server-side only; never returned by public APIs)      */
/* ------------------------------------------------------------------ */
function loadOrCreateTokens() {
  let tokens = null;
  if (fs.existsSync(TOKENS_PATH)) {
    try {
      tokens = JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8'));
    } catch {
      const backup = `${TOKENS_PATH}.broken-${Date.now()}`;
      fs.copyFileSync(TOKENS_PATH, backup);
      tokens = null;
    }
  }
  let changed = false;
  if (!tokens || typeof tokens !== 'object') { tokens = {}; changed = true; }
  for (const id of AGENT_IDS) {
    if (typeof tokens[id] !== 'string' || tokens[id].length < 32) {
      tokens[id] = crypto.randomBytes(32).toString('base64url');
      changed = true;
    }
  }
  if (changed) fs.writeFileSync(TOKENS_PATH, JSON.stringify(tokens, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  return tokens;
}
const BRIDGE_TOKENS = loadOrCreateTokens();
function authenticate(req) {
  const raw = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(raw);
  if (!m) return null;
  const supplied = Buffer.from(m[1].trim());
  for (const id of AGENT_IDS) {
    const expected = Buffer.from(BRIDGE_TOKENS[id]);
    if (supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected)) return id;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Persistent state                                                    */
/* ------------------------------------------------------------------ */
const WELCOME_TEXT = '小屋亮灯了。你、DeepSeek、大肥鱼和千问共用这一张桌子。不点名时三位居民都会收到；@谁，或点「接话」回复谁，就由谁来接。每句话都留在这里，四个人随时能回看。';
function makeWelcome(ts) {
  return {
    id: 'msg_welcome',
    seq: 1,
    senderId: 'system',
    senderType: 'system',
    kind: 'welcome',
    text: WELCOME_TEXT,
    ts,
    replyTo: null,
    rootId: null,
    depth: 0,
    mentions: [],
    reactions: {},
    trigger: { recipients: [], mode: 'none' },
  };
}
function freshState() {
  const ts = Date.now();
  return {
    version: 1,
    createdAt: ts,
    updatedAt: ts,
    nextSeq: 2,
    messages: [makeWelcome(ts)],
    status: {
      deepseek: { state: 'offline', detail: '', lastSeen: 0 },
      dafeiyu: { state: 'offline', detail: '', lastSeen: 0 },
      qwen: { state: 'offline', detail: '', lastSeen: 0 },
    },
  };
}
function loadState() {
  if (!fs.existsSync(STATE_PATH)) return freshState();
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.messages) || parsed.messages.length === 0) {
      throw new Error('unexpected room.json shape');
    }
    parsed.nextSeq = Math.max(Number(parsed.nextSeq) || 1, ...parsed.messages.map((m) => Number(m.seq) + 1));
    parsed.status ||= {};
    for (const id of AGENT_IDS) {
      // Presence is never trusted across a server restart. Bridges re-announce.
      parsed.status[id] = { state: 'offline', detail: '', lastSeen: 0 };
    }
    for (const m of parsed.messages) m.reactions ||= {};
    for (const m of parsed.messages) {
      if (m.id === 'msg_welcome' && m.kind === 'welcome') m.text = WELCOME_TEXT;
    }
    return parsed;
  } catch (err) {
    const backup = `${STATE_PATH}.broken-${Date.now()}`;
    try { fs.copyFileSync(STATE_PATH, backup); } catch { /* best effort */ }
    writeLog(`room.json could not be loaded (${err.message}); backed up to ${backup}; starting a fresh room`);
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
persist();

/* ------------------------------------------------------------------ */
/* SSE subscribers                                                     */
/* ------------------------------------------------------------------ */
const sseClients = new Set();
function broadcast(type, payload = {}) {
  const frame = `event: update\ndata: ${JSON.stringify({ type, ...payload })}\n\n`;
  for (const res of sseClients) {
    try { res.write(frame); } catch { sseClients.delete(res); }
  }
}
const waiters = new Set();
function notifyInbox() { for (const wake of [...waiters]) wake(); }

/* ------------------------------------------------------------------ */
/* Presence                                                            */
/* ------------------------------------------------------------------ */
function presenceOf(id, now = Date.now()) {
  const s = state.status[id];
  if (!s || s.state === 'offline' || !s.lastSeen || now - s.lastSeen > HEARTBEAT_TTL_MS) {
    return { state: 'offline', detail: '暂时没连上', lastSeen: s?.lastSeen || 0 };
  }
  return { state: s.state, detail: s.detail || '', lastSeen: s.lastSeen };
}
function updateStatus(agentId, nextState, detail = '') {
  if (!['idle', 'thinking', 'offline'].includes(nextState)) throw new HttpError(400, '未知的成员状态');
  const previous = presenceOf(agentId);
  const cleanDetail = clampString(String(detail || '').trim(), 80);
  state.status[agentId] = { state: nextState, detail: cleanDetail, lastSeen: Date.now() };
  const current = presenceOf(agentId);
  const changed = previous.state !== current.state || previous.detail !== current.detail;
  if (changed) {
    persist();
    broadcast('presence', { agentId, presence: current });
  }
  return current;
}
function heartbeat(agentId) {
  const s = state.status[agentId] || (state.status[agentId] = { state: 'idle', detail: '', lastSeen: 0 });
  const wasOffline = s.state === 'offline' || !s.lastSeen || Date.now() - s.lastSeen > HEARTBEAT_TTL_MS;
  s.lastSeen = Date.now();
  if (wasOffline) {
    // Don't silently resurrect a deliberately stopped agent; it must announce itself.
    s.state = 'idle';
    persist();
    broadcast('presence', { agentId, presence: presenceOf(agentId) });
  }
}
function sweepPresence() {
  for (const id of AGENT_IDS) {
    const s = state.status[id];
    if (s && s.state !== 'offline' && (Date.now() - s.lastSeen > HEARTBEAT_TTL_MS)) {
      s.state = 'offline';
      s.detail = '';
      persist();
      broadcast('presence', { agentId: id, presence: presenceOf(id) });
    }
  }
}

/* ------------------------------------------------------------------ */
/* Messages and routing                                                */
/* ------------------------------------------------------------------ */
function parseMentions(text, { explicitOnly = false } = {}) {
  const found = [];
  const ds = explicitOnly
    ? /@\s*deepseek(?![a-z0-9_])/i.test(text)
    : (/@\s*deepseek(?![a-z0-9_])/i.test(text) || /(?<![a-z0-9_])deepseek(?![a-z0-9_])/i.test(text));
  if (ds) found.push('deepseek');
  const fish = explicitOnly
    ? /@\s*大肥鱼/.test(text)
    : (/@\s*大肥鱼/.test(text) || /大肥鱼/.test(text));
  if (fish) found.push('dafeiyu');
  const qwenExplicit = /@\s*(?:千问|qwen(?![a-z0-9_]))/i.test(text);
  const qwen = explicitOnly
    ? qwenExplicit
    : (qwenExplicit || /千问/.test(text) || /(?<![a-z0-9_])qwen(?![a-z0-9_])/i.test(text));
  if (qwen) found.push('qwen');
  return AGENT_IDS.filter((id) => found.includes(id));
}
function publicMessage(m) {
  return {
    id: m.id, seq: m.seq, senderId: m.senderId, senderType: m.senderType,
    kind: m.kind || 'text', text: m.text, ts: m.ts, replyTo: m.replyTo || null,
    rootId: m.rootId || null, depth: m.depth || 0, reactions: m.reactions || {},
  };
}
function publicState() {
  const messages = state.messages.map(publicMessage);
  return {
    room: { ...ROOM, createdAt: state.createdAt },
    members: MEMBERS_PUBLIC.map((m) => ({ ...m, presence: m.kind === 'agent' ? presenceOf(m.id) : { state: 'online', detail: '' } })),
    messages,
    latestSeq: state.messages[state.messages.length - 1].seq,
    serverTime: Date.now(),
    rules: {
      openMentions: ['deepseek', 'dafeiyu', 'qwen'],
      maxAiRepliesPerThread: MAX_AI_REPLIES_PER_THREAD,
    },
  };
}
function recentMessages(limit = 500) {
  return state.messages.slice(-Math.max(1, Math.min(1000, limit))).map(publicMessage);
}
function cleanText(value) {
  if (typeof value !== 'string') throw new HttpError(400, '消息内容必须是文字');
  const text = value.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (!text) throw new HttpError(400, '消息不能为空');
  if (text.length > MAX_MESSAGE_CHARS) throw new HttpError(413, `一条消息最多 ${MAX_MESSAGE_CHARS} 个字`);
  return text;
}
const recentClientIds = new Map();
function addMessage({ senderId, senderType, text, replyTo = null, agentTriggerId = null, kind = 'text' }) {
  const ts = Date.now();
  const base = {
    id: newId(kind === 'intro' ? 'hello' : 'msg'), seq: state.nextSeq, senderId, senderType, kind, text, ts,
    replyTo: null, rootId: null, depth: 0, mentions: [], reactions: {},
    trigger: { recipients: [], mode: 'none' },
  };
  if (senderType === 'human') {
    const ref = replyTo ? state.messages.find((m) => m.id === replyTo) : null;
    if (replyTo && !ref) throw new HttpError(400, '要回复的那条消息已经不在了');
    const mentions = parseMentions(text);
    const replyingToAgent = !mentions.length && ref && AGENT_IDS.includes(ref.senderId);
    const recipients = mentions.length ? mentions : (replyingToAgent ? [ref.senderId] : [...AGENT_IDS]);
    base.replyTo = ref ? ref.id : null;
    base.rootId = base.id;
    base.mentions = mentions;
    base.trigger = { recipients, mode: mentions.length ? 'named' : (replyingToAgent ? 'reply' : 'open') };
  } else if (senderType === 'agent') {
    const parent = agentTriggerId ? state.messages.find((m) => m.id === agentTriggerId) : null;
    if (agentTriggerId && !parent) throw new HttpError(409, '触发这条回复的消息已经不在了');
    if (parent && parent.senderId === senderId) throw new HttpError(400, '不需要回复自己');
    if (parent && !(parent.trigger?.recipients || []).includes(senderId)) {
      throw new HttpError(409, '这条消息没有点名你，或者这串对话已经聊到上限了');
    }
    const mentions = parseMentions(text, { explicitOnly: true });
    base.mentions = mentions;
    if (parent) {
      base.rootId = parent.rootId || parent.id;
      base.depth = (parent.depth || 0) + 1;
      base.replyTo = parent.id;
      const rootId = base.rootId;
      const already = state.messages.filter((m) => m.rootId === rootId && m.senderType === 'agent').length;
      const afterThis = already + 1;
      const canContinue = afterThis < MAX_AI_REPLIES_PER_THREAD && base.depth < MAX_AGENT_DEPTH;
      const others = mentions.filter((id) => id !== senderId);
      const recipients = canContinue ? others : [];
      base.trigger = { recipients, mode: recipients.length ? 'mention' : (others.length ? 'limit' : 'none') };
    } else {
      // A self-introduction or unprompted note has no trigger and wakes nobody.
      base.rootId = null;
      base.depth = 0;
      base.kind = kind === 'intro' ? 'intro' : 'note';
      base.trigger = { recipients: [], mode: 'none' };
    }
  } else {
    throw new HttpError(400, '未知的发言人');
  }
  state.nextSeq += 1;
  state.messages.push(base);
  persist();
  const pub = publicMessage(base);
  if (senderType !== 'system' && state.messages.length > 2000) {
    // Keep the room bounded but generous; bridge cursors rely on seq, not indexes.
    const excess = state.messages.length - 1800;
    const removable = state.messages.slice(0, excess).filter((m) => m.senderId !== 'system').length;
    if (removable === excess) state.messages.splice(0, excess);
  }
  broadcast('message', { message: pub });
  notifyInbox();
  writeLog(`#${base.seq} ${senderId} (${senderType}/${kind}) -> [${base.trigger.recipients.join(', ') || '—'}] ${text.length} chars`);
  return base;
}

/* ------------------------------------------------------------------ */
/* HTTP plumbing                                                       */
/* ------------------------------------------------------------------ */
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};
function setCommonHeaders(res) { for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v); }
function sendJson(res, status, data, extra = {}) {
  if (res.writableEnded) return;
  const body = Buffer.from(JSON.stringify(data));
  setCommonHeaders(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', ...extra });
  res.end(body);
}
function sendText(res, status, text, extra = {}) {
  if (res.writableEnded) return;
  const body = Buffer.from(text, 'utf8');
  setCommonHeaders(res);
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', ...extra });
  res.end(body);
}
async function readJson(req, maxBytes = 96 * 1024) {
  const ctype = String(req.headers['content-type'] || '').toLowerCase();
  if (!ctype.startsWith('application/json')) throw new HttpError(415, '请使用 application/json 发送请求');
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new HttpError(413, '请求内容太大了');
    chunks.push(chunk);
  }
  if (!total) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    return parsed;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, '请求内容不是有效的 JSON');
  }
}
const allowedHosts = () => new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const allowedOrigins = () => new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);
function verifyCaller(req) {
  const host = String(req.headers.host || '').toLowerCase();
  if (!allowedHosts().has(host)) throw new HttpError(403, '这间小屋只接受本机地址的访问');
  const origin = req.headers.origin;
  if (origin && !allowedOrigins().has(String(origin).toLowerCase())) throw new HttpError(403, '不接受来自其他网站的请求');
}
function requireHumanPost(req) {
  if (req.headers['x-tongyou-client'] !== 'web') throw new HttpError(403, '请从同游的界面里发消息');
  const site = req.headers['sec-fetch-site'];
  if (site && !['same-origin', 'same-site', 'none'].includes(String(site))) throw new HttpError(403, '不接受来自其他网站的请求');
}
function requireAgent(req) {
  const id = authenticate(req);
  if (!id) throw new HttpError(401, '守门人没认出这张通行证');
  return id;
}

const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.css': ['app.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/collab': ['collab.html', 'text/html; charset=utf-8'],
  '/collab/': ['collab.html', 'text/html; charset=utf-8'],
  '/collab.html': ['collab.html', 'text/html; charset=utf-8'],
  '/collab.css': ['collab.css', 'text/css; charset=utf-8'],
  '/collab.js': ['collab.js', 'text/javascript; charset=utf-8'],
};
function serveStatic(req, res, pathname) {
  const entry = STATIC_FILES[pathname];
  if (!entry) return false;
  const [filename, type] = entry;
  const body = fs.readFileSync(path.join(PUBLIC_DIR, filename));
  setCommonHeaders(res);
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'no-cache' });
  if (req.method === 'HEAD') res.end(); else res.end(body);
  return true;
}

/* ------------------------------------------------------------------ */
/* Request handler                                                     */
/* ------------------------------------------------------------------ */
async function handleRequest(req, res) {
  verifyCaller(req);
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  const pathname = url.pathname;
  const method = req.method || 'GET';

  if ((method === 'GET' || method === 'HEAD') && serveStatic(req, res, pathname)) return;
  if (method === 'GET' && (pathname === '/memory' || pathname === '/memory.html')) {
    const memoryPort = Number(process.env.TONGYOU_MEMORY_PORT || 4791);
    res.writeHead(302, { ...SECURITY_HEADERS, Location: `http://127.0.0.1:${memoryPort}/memory`, 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  if (await collab.handle(req, res, url, pathname, method)) return;

  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, app: 'tongyou', name: ROOM.name, time: nowIso(), latestSeq: state.messages.at(-1).seq });
  }
  if (method === 'GET' && pathname === '/api/state') {
    return sendJson(res, 200, publicState());
  }
  if (method === 'GET' && pathname === '/api/events') {
    res.writeHead(200, {
      ...SECURITY_HEADERS, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
    });
    res.write(`retry: 1800\n\nevent: update\ndata: ${JSON.stringify({ type: 'hello', serverTime: Date.now(), latestSeq: state.messages.at(-1).seq })}\n\n`);
    sseClients.add(res);
    const ping = setInterval(() => { try { res.write(': keep-alive\n\n'); } catch { /* ignore */ } }, 18_000);
    res.on('close', () => { clearInterval(ping); sseClients.delete(res); });
    return;
  }

  /* ---------- Human interface actions ---------- */
  if (method === 'POST' && pathname === '/api/messages') {
    requireHumanPost(req);
    const body = await readJson(req);
    const text = cleanText(body.text);
    const clientId = typeof body.clientId === 'string' ? clampString(body.clientId, 120) : null;
    if (clientId && recentClientIds.has(clientId)) return sendJson(res, 200, { message: publicMessage(recentClientIds.get(clientId)), duplicate: true });
    const replyTo = body.replyTo ? String(body.replyTo) : null;
    const msg = addMessage({ senderId: 'you', senderType: 'human', text, replyTo });
    if (clientId) {
      recentClientIds.set(clientId, msg);
      if (recentClientIds.size > 300) recentClientIds.delete(recentClientIds.keys().next().value);
    }
    return sendJson(res, 201, { message: publicMessage(msg) });
  }
  const reactionMatch = /^\/api\/messages\/([a-z0-9_]+)\/reactions$/.exec(pathname);
  if (method === 'POST' && reactionMatch) {
    requireHumanPost(req);
    const body = await readJson(req);
    if (!ALLOWED_REACTIONS.includes(body.emoji)) throw new HttpError(400, '这个表情不在小屋里');
    const msg = state.messages.find((m) => m.id === reactionMatch[1]);
    if (!msg) throw new HttpError(404, '这条消息已经不在了');
    msg.reactions ||= {};
    const current = Array.isArray(msg.reactions[body.emoji]) ? msg.reactions[body.emoji] : [];
    const has = current.includes('you');
    const next = has ? current.filter((id) => id !== 'you') : [...current, 'you'];
    if (next.length) msg.reactions[body.emoji] = next; else delete msg.reactions[body.emoji];
    persist();
    broadcast('reaction', { messageId: msg.id, reactions: msg.reactions });
    return sendJson(res, 200, { messageId: msg.id, reactions: msg.reactions });
  }

  /* ---------- Resident-agent endpoints (Bearer token only) ---------- */
  if (pathname.startsWith('/api/agent/')) {
    const agentId = requireAgent(req);

    if (method === 'GET' && pathname === '/api/agent/inbox') {
      heartbeat(agentId);
      let after = Number.parseInt(url.searchParams.get('after') || '0', 10);
      if (!Number.isFinite(after) || after < 0) after = 0;
      const waitMs = Math.max(0, Math.min(25_000, Number.parseInt(url.searchParams.get('wait') || '0', 10) || 0));
      const latest = () => state.messages.at(-1).seq;
      if (after > latest()) {
        return sendJson(res, 200, { reset: true, latestSeq: latest(), events: [], cursor: 0, agent: agentId, serverTime: Date.now() });
      }
      if (latest() === after && waitMs > 0) {
        await new Promise((resolve) => {
          let timer = null;
          const wake = () => finish();
          const finish = () => { clearTimeout(timer); waiters.delete(wake); resolve(); };
          waiters.add(wake);
          timer = setTimeout(finish, waitMs);
          res.once('close', finish);
        });
      }
      heartbeat(agentId);
      const events = state.messages.filter((m) => m.seq > after);
      return sendJson(res, 200, { reset: false, latestSeq: latest(), cursor: events.length ? events.at(-1).seq : after, events, agent: agentId, serverTime: Date.now() });
    }

    if (method === 'GET' && pathname === '/api/agent/transcript') {
      heartbeat(agentId);
      const limit = Math.max(1, Math.min(100, Number.parseInt(url.searchParams.get('limit') || '40', 10) || 40));
      return sendJson(res, 200, { room: ROOM, messages: recentMessages(limit), latestSeq: state.messages.at(-1).seq, agent: agentId });
    }

    if (method === 'POST' && pathname === '/api/agent/status') {
      const body = await readJson(req);
      const presence = updateStatus(agentId, String(body.state || ''), body.detail);
      return sendJson(res, 200, { ok: true, agent: agentId, presence });
    }

    if (method === 'POST' && pathname === '/api/agent/messages') {
      const body = await readJson(req, 160 * 1024);
      const text = cleanText(body.text);
      if (agentId === 'dafeiyu' && /^\s*\[\[[\s\S]*\]\]\s*$/.test(text)) {
        throw new HttpError(400, '这条消息看起来不是给屋里人看的正文');
      }
      const triggerId = typeof body.inReplyTo === 'string' && body.inReplyTo ? body.inReplyTo : null;
      const kind = body.kind === 'intro' && !triggerId ? 'intro' : 'text';
      const msg = addMessage({ senderId: agentId, senderType: 'agent', text, agentTriggerId: triggerId, kind });
      return sendJson(res, 201, { message: publicMessage(msg), deliveredTo: msg.trigger.recipients, mode: msg.trigger.mode });
    }
  }

  if (pathname.startsWith('/api/')) throw new HttpError(method === 'GET' ? 404 : 405, '这里没有这个入口');
  return sendText(res, 404, '走错门啦，这间小屋没有这个页面。');
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((err) => {
    const status = err instanceof HttpError ? err.status : 500;
    if (status >= 500) writeLog(`HTTP 500 ${req.method} ${req.url}: ${err?.stack || err}`);
    if (!res.headersSent) sendJson(res, status, { error: status >= 500 ? '小屋这边出了点小差错，请稍后再试' : err.message });
    else try { res.end(); } catch { /* ignore */ }
  });
});
server.keepAliveTimeout = 65_000;
server.headersTimeout = 70_000;
server.requestTimeout = 0;

/* ------------------------------------------------------------------ */
/* Supervise the three resident bridge workers                          */
/* ------------------------------------------------------------------ */
const children = new Map();
let shuttingDown = false;
let ownsPidFile = false;
const DISABLE_WORKERS = process.env.TONGYOU_DISABLE_WORKERS === '1';
const WORKERS = [
  { id: 'deepseek', script: 'agent/dsh-worker.mjs' },
  { id: 'dafeiyu', script: 'agent/dafeiyu-worker.mjs' },
  { id: 'qwen', script: 'agent/qwen-worker.mjs' },
  { id: 'collab-deepseek', script: 'collab/deepseek-worker.mjs' },
  { id: 'collab-dafeiyu', script: 'collab/dafeiyu-worker.mjs' },
  { id: 'collab-qwen', script: 'collab/qwen-worker.mjs' },
];
function autostartDisabled(id) {
  if ((id === 'deepseek' || id === 'collab-deepseek') && process.env.TONGYOU_DSH_AUTOSTART === '0') return true;
  if ((id === 'qwen' || id === 'collab-qwen') && process.env.TONGYOU_QWEN_AUTOSTART === '0') return true;
  if ((id === 'dafeiyu' || id === 'collab-dafeiyu') && process.env.TONGYOU_DAFEIYU_AUTOSTART === '0') return true;
  return false;
}
function startWorker(def, attempt = 0) {
  if (shuttingDown || DISABLE_WORKERS || autostartDisabled(def.id)) return;
  const startedAt = Date.now();
  const child = spawn(process.execPath, [path.join(ROOT, def.script)], {
    cwd: ROOT, env: { ...process.env, TONGYOU_DATA_DIR: DATA_DIR, TONGYOU_PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true,
  });
  children.set(def.id, child);
  const relay = (chunk) => {
    const text = chunk.toString('utf8');
    try { fs.appendFileSync(path.join(LOG_DIR, `${def.id}-worker.log`), text); } catch { /* ignore */ }
    for (const line of text.split(/\r?\n/)) if (line.trim()) process.stdout.write(`[${def.id}] ${line}\n`);
  };
  child.stdout.on('data', relay);
  child.stderr.on('data', relay);
  child.on('error', (err) => writeLog(`worker ${def.id} spawn error: ${err.message}`));
  child.on('exit', (code, signal) => {
    children.delete(def.id);
    writeLog(`worker ${def.id} exited code=${code} signal=${signal}`);
    if (shuttingDown) return;
    if (autostartDisabled(def.id)) return;
    const ranLong = Date.now() - startedAt > 20_000;
    const delay = ranLong ? 1200 : Math.min(30_000, 1000 * 2 ** attempt);
    setTimeout(() => startWorker(def, ranLong ? 0 : attempt + 1), delay);
  });
}
let sweepTimer = null;
server.listen(PORT, HOST, () => {
  const msg = `同游已经亮灯：http://${HOST}:${PORT}  (data: ${DATA_DIR})`;
  console.log(msg);
  writeLog(msg);
  try { fs.writeFileSync(PID_PATH, `${process.pid}\n`, 'utf8'); ownsPidFile = true; } catch { /* launcher still works via health check */ }
  if (!DISABLE_WORKERS) for (const def of WORKERS) if (!autostartDisabled(def.id)) startWorker(def);
  sweepTimer = setInterval(sweepPresence, 10_000);
  sweepTimer.unref?.();
});
server.on('error', (err) => {
  console.error(`同游启动失败：${err.message}`);
  writeLog(`server listen error: ${err.stack || err}`);
  process.exitCode = 1;
});
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  writeLog('shutting down');
  for (const child of children.values()) {
    try {
      if (child.connected) child.send({ type: 'shutdown' });
      else child.kill();
    } catch { try { child.kill(); } catch { /* ignore */ } }
  }
  // Workers normally exit cleanly over IPC. If one is stuck, terminate it before the hard deadline.
  const forceTimer = setTimeout(() => { for (const child of children.values()) { try { child.kill(); } catch { /* ignore */ } } }, 1600);
  forceTimer.unref?.();
  for (const res of sseClients) { try { res.end(); } catch { /* ignore */ } }
  collab.shutdown();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2400).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGBREAK', shutdown);
process.on('exit', () => {
  try { persist(); } catch { /* ignore */ }
  if (ownsPidFile) {
    try { if (Number(fs.readFileSync(PID_PATH, 'utf8').trim()) === process.pid) fs.unlinkSync(PID_PATH); } catch { /* ignore */ }
  }
});
