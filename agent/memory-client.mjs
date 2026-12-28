/**
 * 同游 · DeepSeek 居民的共享记忆小门房。
 * 只读本机回环 bridge；凭据只在本进程内存里用于请求头，不写日志，也不交给模型。
 * 这里不做静默重试或吞错：调用方决定聊天怎样 fail-open。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const DEFAULT_BRIDGE_PATH = path.resolve(
  process.env.TONGYOU_MEMORY_BRIDGE
    || process.env.TONGYOU_MEMORY_BRIDGE_PATH
    || path.join(ROOT, 'data', 'memory-bridge.json'),
);
export const DEFAULT_TIMEOUT_MS = 1300;

const BRIDGE_TTL_MS = 500;
const MAX_BRIDGE_BYTES = 8192;
const UPDATE_FIELDS = ['text', 'kind', 'tags', 'importance', 'pinned'];
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost']);

/** status=0 表示没有拿到 HTTP 回应；unavailable=true 表示连接、bridge、超时或回包不可用。 */
export class MemoryClientError extends Error {
  constructor(message, { status = 0, code = 'memory_error', unavailable = false, cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'MemoryClientError';
    this.status = status;
    this.code = code;
    this.unavailable = unavailable === true;
  }
}

function bridgeFailure(message, code, cause) {
  return new MemoryClientError(message, { status: 0, code, unavailable: true, cause });
}

/** Only a bare loopback HTTP origin with an explicit port is accepted. */
function loopbackOrigin(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl || /[?#]/.test(rawUrl)) return null;
  let parsed;
  try { parsed = new URL(rawUrl); } catch { return null; }
  if (parsed.protocol !== 'http:' || !LOOPBACK_HOSTS.has(parsed.hostname)) return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.pathname !== '' && parsed.pathname !== '/') return null;
  const port = Number(parsed.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return parsed.origin;
}

export class MemoryClient {
  /**
   * @param {{bridgePath?: string, timeoutMs?: number, bridgeTtlMs?: number}} [options]
   */
  constructor({ bridgePath = DEFAULT_BRIDGE_PATH, timeoutMs = DEFAULT_TIMEOUT_MS, bridgeTtlMs = BRIDGE_TTL_MS } = {}) {
    if (typeof bridgePath !== 'string' || !bridgePath.trim()) throw new TypeError('bridgePath 必须是非空路径');
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new RangeError('timeoutMs 必须是正数');
    if (!Number.isFinite(bridgeTtlMs) || bridgeTtlMs < 0) throw new RangeError('bridgeTtlMs 必须是非负数');
    this.bridgePath = path.resolve(bridgePath);
    this.timeoutMs = timeoutMs;
    this.bridgeTtlMs = bridgeTtlMs;
    this._bridge = null;
  }

  _readBridge() {
    let stat;
    try {
      stat = fs.statSync(this.bridgePath);
    } catch (error) {
      this._bridge = null;
      throw bridgeFailure('共享记忆本尚未就绪：读不到本机连接信息。', 'bridge_unavailable', error);
    }
    const fingerprint = `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.ino}`;
    const now = Date.now();
    if (this._bridge && now < this._bridge.expiresAt && this._bridge.fingerprint === fingerprint) {
      return this._bridge;
    }
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_BRIDGE_BYTES) {
      this._bridge = null;
      throw bridgeFailure('共享记忆本的连接信息格式不正确。', 'invalid_bridge');
    }
    let raw;
    try {
      raw = fs.readFileSync(this.bridgePath, 'utf8');
    } catch (error) {
      this._bridge = null;
      throw bridgeFailure('共享记忆本尚未就绪：读不到本机连接信息。', 'bridge_unavailable', error);
    }
    let data;
    try { data = JSON.parse(raw); } catch { data = null; }
    if (!data || typeof data !== 'object' || Array.isArray(data)
      || typeof data.url !== 'string' || typeof data.token !== 'string'
      || data.token.length < 32 || data.token.length > 4096 || /[\s\u0000-\u001f\u007f]/u.test(data.token)) {
      this._bridge = null;
      throw bridgeFailure('共享记忆本的连接信息格式不正确。', 'invalid_bridge');
    }
    const origin = loopbackOrigin(data.url);
    if (!origin) {
      this._bridge = null;
      throw bridgeFailure('共享记忆本的地址不是允许的本机回环地址。', 'invalid_bridge');
    }
    this._bridge = { origin, token: data.token, fingerprint, expiresAt: Date.now() + this.bridgeTtlMs };
    return this._bridge;
  }

  _transportFailure(error, signal) {
    // A restarted service writes a fresh token and often a new port; drop stale connection data.
    this._bridge = null;
    if (signal?.aborted || error?.name === 'TimeoutError' || error?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT') {
      return new MemoryClientError(`共享记忆本请求超时（${Math.round(this.timeoutMs)}ms）。`, {
        status: 0, code: 'timeout', unavailable: true, cause: error,
      });
    }
    const rawReason = error?.cause?.code ?? error?.code ?? 'network_error';
    const reason = String(rawReason).replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 60) || 'network_error';
    return new MemoryClientError(`共享记忆本暂时连不上（${reason}）。`, {
      status: 0, code: 'unavailable', unavailable: true, cause: error,
    });
  }

  async _request(method, route, payload, extraHeaders = {}) {
    const bridge = this._readBridge();
    const headers = { Accept: 'application/json', ...extraHeaders, Authorization: `Bearer ${bridge.token}` };
    const init = {
      method, headers, redirect: 'error',
      signal: AbortSignal.timeout(Math.max(1, Math.ceil(this.timeoutMs))),
    };
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      init.body = JSON.stringify(payload);
    }
    let response;
    try {
      response = await fetch(`${bridge.origin}${route}`, init);
    } catch (error) {
      throw this._transportFailure(error, init.signal);
    }
    let text;
    try {
      text = await response.text();
    } catch (error) {
      throw this._transportFailure(error, init.signal);
    }
    let data = null;
    try { data = JSON.parse(text); } catch { /* handled as an API or unusable reply below */ }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) this._bridge = null;
      const record = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
      const code = typeof record.error === 'string' && record.error ? record.error : 'http_error';
      let message = typeof record.message === 'string' && record.message ? record.message : '';
      if (!message) message = `共享记忆本没有接受这次操作（HTTP ${response.status}，${code}）。`;
      throw new MemoryClientError(message, { status: response.status, code, unavailable: false });
    }
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.ok !== true) {
      throw new MemoryClientError('共享记忆本返回了无法识别的回应。', {
        status: response.status, code: 'invalid_response', unavailable: true,
      });
    }
    return data;
  }

  /** @returns {Promise<{ok:true, context:string, memories:Array, count:number, queryTerms:number}>} */
  recall({ query = '', source, limit, budgetChars } = {}) {
    const payload = { query };
    if (source !== undefined) payload.source = source;
    if (limit !== undefined) payload.limit = limit;
    if (budgetChars !== undefined) payload.budgetChars = budgetChars;
    return this._request('POST', '/api/recall', payload);
  }

  /** The current service accepts but does not interpret `key`; it is forwarded only when supplied. */
  remember({ text, source, kind = 'fact', tags = [], importance = 3, key } = {}) {
    const payload = { text, kind, tags, importance };
    if (source !== undefined) payload.source = source;
    if (key !== undefined) payload.key = key;
    return this._request('POST', '/api/memories', payload);
  }

  update(id, patch, actor) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new TypeError('patch 必须是对象');
    const payload = {};
    for (const field of UPDATE_FIELDS) if (patch[field] !== undefined) payload[field] = patch[field];
    if (actor !== undefined) payload.actor = actor;
    return this._request('PATCH', `/api/memories/${encodeURIComponent(String(id))}`, payload);
  }

  forget(id, actor) {
    const headers = {};
    if (actor !== undefined && actor !== null && String(actor) !== '') headers['X-Memory-Actor'] = String(actor);
    // DELETE has no request body; the actor travels in X-Memory-Actor, as the service expects.
    return this._request('DELETE', `/api/memories/${encodeURIComponent(String(id))}`, undefined, headers);
  }

  stats() {
    return this._request('GET', '/api/stats');
  }

  /** Never throws for an expected client/bridge/HTTP failure; unexpected programming errors still surface. */
  async available() {
    try {
      await this.stats();
      return true;
    } catch (error) {
      if (error instanceof MemoryClientError) return false;
      throw error;
    }
  }
}

/* --------------------------- 窄规则：只捕获明确的“记住”请求 --------------------------- */

const ZH_MODAL = String.raw`(?:一定要|千万要|务必要|要|得|务必|一定|千万)`;
const ZH_EMPHASIS = String.raw`(?:牢牢|好好)?`;
const ZH_VERB = String.raw`(?:记住|记牢|记下来|记一下|记下|别忘了|不要忘了|不要忘记|别忘记|别忘)(?:一下)?`;
// “记得”只有在请/帮我/要/一定…等明确祈使标记前出现时才算命令；“你记得吗”“我记得”不算。
const ZH_HEAD = String.raw`(?:(?:请|麻烦|拜托)?(?:你|帮我)?${ZH_MODAL}?${ZH_EMPHASIS}${ZH_VERB}|(?:(?:请|麻烦|拜托)(?:你|帮我)?${ZH_MODAL}?|帮我${ZH_MODAL}?|(?:你)?${ZH_MODAL})${ZH_EMPHASIS}记得)`;
const ZH_PARTICLE = String.raw`(?:哦|啊|呀|吧|哈|好吗|好不好|了)?`;
const ZH_SEPARATOR = String.raw`[\s：:，,、\-—]*`;

// Commands must start the message or follow finished punctuation; a speaker label such as “大肥鱼：” is not a boundary.
const PREFIX_RE = new RegExp(
  String.raw`(^|[\n。！!；;？?.])[ \t\r\n]*(?:@?DeepSeek[ \t]*[，,：:、]?[ \t]*)?(?:${ZH_HEAD}${ZH_PARTICLE}${ZH_SEPARATOR}|(?:please[ \t]+)?remember\b(?:[ \t]+that\b)?[ \t]*(?:[:,\-][ \t]*)?)`,
  'giu',
);
const SUFFIX_RE = new RegExp(String.raw`^(.+?)[，,。.!！\s]+(?:${ZH_HEAD}${ZH_PARTICLE})[。.!！~～\s]*$`, 'su');
const SENTENCE_RE = /[^。！!；;？?\r\n]+[。！!；;？?]?/gu;
const POLITE_TAIL_RE = /(?:[，,]\s*)?(?:好吗|好不好|行吗|可以吗)\s*[？?。!！~～]*\s*$/u;
const META_CONTENT_RE = /^(?:(?:(?:刚才|刚刚|上面|上述|之前)(?:说|提|讲|聊)?(?:的|过)?(?:话|事情?|内容|东西)?)|(?:(?:我|你|他|她)?的?(?:这|那)?(?:件|个|些|句|段|条|点)?(?:事情?|事儿?|东西|内容|话|记忆)))(?:吧|啊|呀|哦|哈|啦|了|就(?:行|好|可以)(?:了|啦)?)?[。.!！~～…\s]*$/u;
// 这些是非命令的疑问/假设/记不得的开头；出现在带“记住”前缀的明确陈述正文里则不受此限。
const SUFFIX_CONDITIONAL_RE = /(?:如果|假如|假设|倘若|若是|要是|万一|不记得|没记住|没有记住|不要记住|别记住)/u;

function cleanContent(value) {
  return value.trim().replace(POLITE_TAIL_RE, '').trim();
}

function validContent(content) {
  const length = Array.from(content).length;
  if (length < 4 || length > 500) return false;
  if (/[?？吗嘛么麼]/u.test(content)) return false;
  if (META_CONTENT_RE.test(content)) return false;
  return true;
}

/**
 * Extract only clear owner commands to remember, as their fact text (without the command prefix).
 * Returns at most three items from one message. Ambiguous, hypothetical or interrogative probes are skipped.
 * @param {string} text
 * @returns {string[]}
 */
export function extractExplicitMemories(text) {
  if (typeof text !== 'string') return [];
  const raw = text.replace(/[\u200b\ufeff]/g, '').trim();
  if (!raw) return [];

  const heads = [];
  PREFIX_RE.lastIndex = 0;
  let match;
  while ((match = PREFIX_RE.exec(raw)) !== null) {
    heads.push({ index: match.index, boundaryLength: match[1].length, headEnd: PREFIX_RE.lastIndex });
  }

  const candidates = [];
  for (let i = 0; i < heads.length; i += 1) {
    const head = heads[i];
    // Keep punctuation belonging to this memory (e.g. its final “。”), but stop before the next command.
    const end = i + 1 < heads.length ? heads[i + 1].index + heads[i + 1].boundaryLength : raw.length;
    const content = cleanContent(raw.slice(head.headEnd, Math.max(head.headEnd, end)));
    if (validContent(content)) candidates.push({ index: head.index, content });
  }

  // The reference also allows “<fact>，你要记住哦。”. Only scan ahead of the first prefixed command so a
  // command's own content is never cut up or captured twice. Sentence splitting keeps several suffixes separate.
  const beforeFirstPrefix = raw.slice(0, heads.length ? heads[0].index : raw.length);
  SENTENCE_RE.lastIndex = 0;
  let piece;
  while ((piece = SENTENCE_RE.exec(beforeFirstPrefix)) !== null) {
    const sentence = piece[0].trim();
    const suffix = SUFFIX_RE.exec(sentence);
    if (!suffix) continue;
    const content = cleanContent(suffix[1]);
    if (SUFFIX_CONDITIONAL_RE.test(content)) continue;
    if (validContent(content)) candidates.push({ index: piece.index, content });
  }

  candidates.sort((a, b) => a.index - b.index);
  const memories = [];
  for (const candidate of candidates) {
    memories.push(candidate.content);
    if (memories.length === 3) break;
  }
  return memories;
}
