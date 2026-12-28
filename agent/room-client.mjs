/**
 * 同游居民与小屋之间的小小门房。
 * 凭证只在本机进程内存里使用，不写日志，也不交给任何模型。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const DATA_DIR = path.resolve(process.env.TONGYOU_DATA_DIR || path.join(ROOT, 'data'));
export const PORT = Number(process.env.TONGYOU_PORT || 4788);
const BASE = `http://127.0.0.1:${PORT}`;
export const MEMBER_NAMES = { you: '你', deepseek: 'DeepSeek', dafeiyu: '大肥鱼', qwen: '千问', system: '小屋' };

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export function log(agentId, message) {
  const safe = String(message ?? '').replace(/[\r\n]+/g, ' ').slice(0, 1000);
  process.stdout.write(`${new Date().toISOString()} ${safe}\n`);
}

export function readJsonFile(filePath, fallback = null) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return fallback; }
}
export function writePrivateJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

export function loadRoomToken(agentId) {
  const tokens = readJsonFile(path.join(DATA_DIR, 'bridge-tokens.json'));
  const token = tokens?.[agentId];
  if (typeof token !== 'string' || token.length < 32) {
    throw new Error(`找不到 ${agentId} 的小屋通行证，请先让同游服务启动一次`);
  }
  return token;
}

export function makeRoomClient(agentId, token = loadRoomToken(agentId)) {
  async function request(method, route, body, { timeout = 40_000 } = {}) {
    let response;
    try {
      response = await fetch(`${BASE}${route}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
    } catch (error) {
      const wrapped = new Error(`无法联系同游小屋（${route}）：${error?.cause?.code || error?.name || 'network error'}`);
      wrapped.transient = true;
      throw wrapped;
    }
    let payload = null;
    try { payload = await response.json(); } catch { /* handled below */ }
    if (!response.ok) {
      const error = new Error(payload?.error || `同游小屋返回 HTTP ${response.status}`);
      error.status = response.status;
      error.transient = response.status >= 500 || response.status === 429;
      throw error;
    }
    return payload;
  }

  return {
    inbox: (after, wait = 20_000) => request('GET', `/api/agent/inbox?after=${after}&wait=${wait}`, undefined, { timeout: wait + 15_000 }),
    transcript: (limit = 20) => request('GET', `/api/agent/transcript?limit=${limit}`),
    status: (state, detail = '') => request('POST', '/api/agent/status', { state, detail }),
    say: (text, inReplyTo, { kind, intro } = {}) => {
      const body = { text };
      if (inReplyTo) body.inReplyTo = inReplyTo;
      if (kind === 'intro') body.kind = 'intro';
      if (intro) body.kind = 'intro';
      return request('POST', '/api/agent/messages', body);
    },
  };
}

/** Keep only what is safe and useful to show to a model as untrusted room context. */
export function transcriptLines(messages, { excludeIds = new Set(), limit = 10, perLine = 650 } = {}) {
  return messages
    .filter((m) => m.kind !== 'welcome' && m.senderId !== 'system' && !excludeIds.has(m.id))
    .slice(-limit)
    .map((m) => {
      const who = MEMBER_NAMES[m.senderId] || '屋里的人';
      const clean = String(m.text || '').replace(/\s+/g, ' ').trim();
      return `#${m.seq} ${who}：${clean.length > perLine ? `${clean.slice(0, perLine)}…` : clean}`;
    });
}

/** Strip invisible control characters while keeping newlines and emoji. */
export function cleanReply(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 8000);
}

export function isTriggerFor(message, agentId) {
  return message && message.kind !== 'welcome' && message.senderId !== 'system'
    && message.senderId !== agentId && Array.isArray(message.trigger?.recipients)
    && message.trigger.recipients.includes(agentId);
}

/** Presence heartbeat is separate from long polls so it stays fresh during a slow reply. */
export function startHeartbeat(client, state, detail, intervalMs = 20_000) {
  const beat = async () => {
    try { await client.status(state, detail); } catch { /* next poll retries; server TTL covers a blip */ }
  };
  beat();
  const timer = setInterval(beat, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
