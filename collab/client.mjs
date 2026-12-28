/**
 * 协作间的小门房：给三位居民的代码用的 Node 客户端（也用不着任何第三方包）。
 * 令牌只从本机私有文件读取并放进 Authorization 头，绝不写进日志或信件。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const DATA_DIR = path.resolve(process.env.TONGYOU_DATA_DIR || path.join(ROOT, 'data'));
export const PORT = Number(process.env.TONGYOU_PORT || 4788);
export const BASE = process.env.TONGYOU_COLLAB_URL || `http://127.0.0.1:${PORT}`;
export const WORKSPACE_DIR = path.resolve(process.env.TONGYOU_COLLAB_WORKSPACE || path.join(ROOT, 'workspace', 'collab'));
export const TOKENS_PATH = path.join(DATA_DIR, 'collab', 'tokens.json');
export const MEMORY_DIR = path.join(DATA_DIR, 'collab');

/** Small private-file helpers shared by the two code-messenger workers. */
export function readPrivate(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return null; }
}
export function writePrivate(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temporary, filePath);
}
export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function loadCollabToken(agentId) {
  let tokens;
  try { tokens = JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8')); } catch { tokens = null; }
  const token = tokens?.[agentId];
  if (typeof token !== 'string' || token.length < 32) throw new Error(`找不到 ${agentId} 的协作通行证，请先让同游服务启动一次`);
  return token;
}

export function makeCollabClient(agentId, token = loadCollabToken(agentId)) {
  async function request(method, route, body, { timeout = 40_000 } = {}) {
    let response;
    try {
      response = await fetch(`${BASE}${route}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
    } catch (error) {
      const wrapped = new Error(`无法联系协作间（${route.split('?')[0]}）：${error?.cause?.code || error?.name || 'network error'}`);
      wrapped.transient = true;
      throw wrapped;
    }
    let payload = null;
    try { payload = await response.json(); } catch { /* handled below */ }
    if (!response.ok) {
      const error = new Error(payload?.error || `协作间返回 HTTP ${response.status}`);
      error.status = response.status;
      error.code = payload?.code;
      error.currentVersion = payload?.currentVersion;
      error.transient = response.status >= 500 || response.status === 429;
      throw error;
    }
    return payload;
  }
  const encodePath = (filePath) => String(filePath).split('/').map(encodeURIComponent).join('/');
  return {
    agentId,
    request,
    whoami: () => request('GET', '/api/collab/whoami'),
    state: () => request('GET', '/api/collab/state'),
    status: (state, detail) => request('POST', '/api/collab/status', detail === undefined ? { state } : { state, detail }),
    inbox: (after = 0, wait = 20_000) => request('GET', `/api/collab/inbox?after=${after}&wait=${wait}`, undefined, { timeout: wait + 15_000 }),
    ack: (messageId) => request('POST', `/api/collab/messages/${encodeURIComponent(messageId)}/ack`, {}),
    send: (letter) => request('POST', '/api/collab/messages', letter),
    notes: () => request('GET', '/api/collab/notes'),
    note: (id) => request('GET', `/api/collab/notes/${encodeURIComponent(id)}`),
    saveNote: (note) => request('POST', '/api/collab/notes', note),
    files: () => request('GET', '/api/collab/files'),
    file: (filePath) => request('GET', `/api/collab/files/${encodePath(filePath)}`),
    saveFile: (file) => request('POST', '/api/collab/files', file),
  };
}

/** Presence stays alive during a slow model call without changing the displayed state. */
export function startCollabHeartbeat(client, state, detail, intervalMs = 15_000) {
  const beat = async () => {
    try { await client.status(state, detail); } catch { /* the next beat or inbox poll retries */ }
  };
  beat();
  const timer = setInterval(beat, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

/** A small, repeatable parser for fenced code blocks in a model's reply. */
export function parseCodeReply(rawText) {
  const raw = String(rawText || '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  const blocks = [];
  const fence = /```([^\n`]*)\n([\s\S]*?)```/g;
  let match;
  while ((match = fence.exec(raw)) !== null) {
    const language = normalizeLanguage(match[1]);
    const content = match[2].replace(/^\n+|\n+$/g, '');
    if (content.trim()) blocks.push({ language, content: content.slice(0, 100_000) });
  }
  let prose = raw.replace(fence, '').replace(/\n{3,}/g, '\n\n').trim();
  if (!prose && blocks.length) prose = '递来一段代码，请查收。';
  return { summary: (prose || raw || '（这封回信没有可展示的正文）').slice(0, 12_000), code: blocks[0] || null, blocks };
}
function normalizeLanguage(label) {
  const value = String(label || '').trim().toLowerCase().split(/\s+/)[0] || 'text';
  const aliases = { js: 'javascript', node: 'javascript', mjs: 'javascript', ts: 'typescript', py: 'python', sh: 'bash', shell: 'bash', ps1: 'powershell', yml: 'yaml', md: 'markdown', plaintext: 'text', txt: 'text' };
  const result = aliases[value] || value;
  return /^[a-z0-9+#._-]{1,24}$/.test(result) ? result : 'text';
}
