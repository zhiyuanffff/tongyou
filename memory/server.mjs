#!/usr/bin/env node
/**
 * 同游 · 共享长期记忆服务
 * 仅监听回环地址；一个独立进程、一个独立数据目录、独立凭据。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MemoryStore, MemoryError, KIND_LABELS, SOURCE_LABELS, KINDS, SOURCES, LIMITS } from './core.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const HOST = process.env.TONGYOU_MEMORY_HOST || '127.0.0.1';
const PORT = Number(process.env.TONGYOU_MEMORY_PORT || 4791);
if (HOST !== '127.0.0.1' && HOST !== 'localhost' && HOST !== '::1') throw new Error('TONGYOU_MEMORY_HOST 只允许回环地址。');
const DATA_DIR = path.resolve(process.env.TONGYOU_MEMORY_DATA_DIR || path.join(ROOT, 'data', 'memory'));
const BRIDGE_PATH = path.resolve(process.env.TONGYOU_MEMORY_BRIDGE_PATH || path.join(ROOT, 'data', 'memory-bridge.json'));
const PUBLIC_DIR = path.join(ROOT, 'public');
const VERSION = '1.0.0';
const startedAt = new Date().toISOString();
const log = (message) => console.log(`${new Date().toISOString()} ${message}`);

fs.mkdirSync(DATA_DIR, { recursive: true });
function loadOrCreateToken() {
  const tokenPath = path.join(DATA_DIR, 'api-token.txt');
  if (fs.existsSync(tokenPath)) {
    const existing = fs.readFileSync(tokenPath, 'utf8').trim();
    if (/^[a-f0-9]{64}$/.test(existing)) return existing;
    throw new Error(`记忆服务凭据文件格式异常：${tokenPath}`);
  }
  const token = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(tokenPath, token + '\n', { encoding: 'utf8', mode: 0o600 });
  return token;
}
const TOKEN = loadOrCreateToken();
const TOKEN_BUFFER = Buffer.from(TOKEN, 'utf8');
const store = new MemoryStore({ filePath: path.join(DATA_DIR, 'store.json'), auditPath: path.join(DATA_DIR, 'audit.jsonl'), log: (m) => log(`[store] ${m}`) });

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };
const BASE_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store' };
function sendJson(res, status, value) { const body = Buffer.from(JSON.stringify(value), 'utf8'); res.writeHead(status, { ...BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length }); res.end(body); }
function authorized(req) {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ')) return false;
  const given = Buffer.from(header.slice(7), 'utf8');
  return given.length === TOKEN_BUFFER.length && crypto.timingSafeEqual(given, TOKEN_BUFFER);
}
const MAX_BODY = 64 * 1024;
async function readJson(req) {
  const type = String(req.headers['content-type'] || '').toLowerCase();
  if (!type.startsWith('application/json')) throw new MemoryError('请求须使用 application/json。', 415, 'unsupported_media_type');
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > MAX_BODY) throw new MemoryError('请求体过大。', 413, 'too_large'); chunks.push(chunk); }
  if (!chunks.length) return {};
  try { const value = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object'); return value; }
  catch { throw new MemoryError('请求体不是有效的 JSON 对象。', 400, 'bad_json'); }
}
function publicMemory(e) { return { ...e, kindLabel: KIND_LABELS[e.kind] || e.kind, sourceLabel: SOURCE_LABELS[e.source] || e.source }; }

function serveStatic(res, file, { html = false } = {}) {
  try {
    const raw = fs.readFileSync(file);
    if (html) {
      const text = raw.toString('utf8').replace('__MEMORY_TOKEN__', TOKEN);
      res.writeHead(200, { ...BASE_HEADERS, 'Content-Type': MIME['.html'], 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" });
      return res.end(text);
    }
    res.writeHead(200, { ...BASE_HEADERS, 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': raw.length });
    return res.end(raw);
  } catch (err) { if (err.code === 'ENOENT') return sendJson(res, 404, { ok: false, error: 'not_found', message: '页面资源不存在。' }); throw err; }
}

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, `http://${req.headers.host || `${HOST}:${PORT}`}`); }
  catch { return sendJson(res, 400, { ok: false, error: 'bad_request', message: '请求地址无效。' }); }
  const p = url.pathname;
  try {
    // 不带数据的静态壳与存活探针。真正读写全部要求独立凭据。
    if (req.method === 'GET' && (p === '/' || p === '/memory' || p === '/index.html')) return serveStatic(res, path.join(PUBLIC_DIR, 'memory.html'), { html: true });
    if (req.method === 'GET' && p === '/health') return sendJson(res, 200, { ok: true, service: 'tongyou-memory', version: VERSION, count: store.entries.length, startedAt });
    if (req.method === 'GET' && (p === '/memory.css' || p === '/memory.js')) return serveStatic(res, path.join(PUBLIC_DIR, p.slice(1)));
    if (req.method === 'GET' && (p === '/icon.png' || p === '/favicon.ico')) return serveStatic(res, path.join(ROOT, 'docs', 'tongyou-icon.png'));
    if (!p.startsWith('/api/')) return sendJson(res, 404, { ok: false, error: 'not_found', message: '没有这个入口。' });
    if (!authorized(req)) { res.setHeader('WWW-Authenticate', 'Bearer'); return sendJson(res, 401, { ok: false, error: 'unauthorized', message: '需要记忆本凭据。' }); }

    if (req.method === 'GET' && p === '/api/stats') return sendJson(res, 200, { ok: true, stats: store.stats(), service: 'tongyou-memory', version: VERSION });
    if (req.method === 'GET' && p === '/api/memories') {
      const kind = url.searchParams.get('kind') || ''; const source = url.searchParams.get('source') || '';
      if (kind && !KINDS.includes(kind)) throw new MemoryError('未知的记忆类型。');
      if (source && !SOURCES.includes(source)) throw new MemoryError('未知的记忆来源。');
      const memories = store.list({ query: url.searchParams.get('query') || '', kind, source });
      return sendJson(res, 200, { ok: true, memories: memories.map(publicMemory), stats: store.stats(), meta: { kinds: KIND_LABELS, sources: SOURCE_LABELS, limits: LIMITS } });
    }
    if (req.method === 'GET' && p === '/api/audit') return sendJson(res, 200, { ok: true, items: store.recentAudit(Number(url.searchParams.get('limit')) || 20).map((x) => ({ ...x, sourceLabel: SOURCE_LABELS[x.source] || x.source })) });
    if (req.method === 'GET' && p === '/api/export') {
      const body = Buffer.from(JSON.stringify({ ...store.exportData(), entries: store.entries.map(publicMemory) }, null, 2) + '\n', 'utf8');
      res.writeHead(200, { ...BASE_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="tongyou-memory-export.json"', 'Content-Length': body.length });
      return res.end(body);
    }
    if (req.method === 'POST' && (p === '/api/memories' || p === '/api/remember')) {
      const input = await readJson(req); const result = store.remember(input);
      return sendJson(res, result.deduped ? 200 : 201, { ok: true, memory: publicMemory(result.memory), deduped: result.deduped });
    }
    const itemMatch = p.match(/^\/api\/memories\/([a-zA-Z0-9_-]+)$/);
    if (itemMatch) {
      const id = itemMatch[1];
      if (req.method === 'GET') { const e = store.mustGet(id); return sendJson(res, 200, { ok: true, memory: publicMemory(e) }); }
      if (req.method === 'PATCH') { const input = await readJson(req); const allowed = ['text', 'kind', 'tags', 'importance', 'pinned']; const patch = Object.fromEntries(Object.entries(input).filter(([k]) => allowed.includes(k))); const result = store.update(id, patch, input.actor); return sendJson(res, 200, { ok: true, memory: publicMemory(result.memory), changed: result.changed }); }
      if (req.method === 'DELETE') { const out = store.forget(id, String(req.headers['x-memory-actor'] || 'manual')); return sendJson(res, 200, { ok: true, id: out.id }); }
      return sendJson(res, 405, { ok: false, error: 'method_not_allowed', message: '这条记忆不支持该操作。' });
    }
    if (req.method === 'POST' && p === '/api/recall') {
      const input = await readJson(req);
      const result = store.recall({ query: typeof input.query === 'string' ? input.query : '', limit: input.limit, budgetChars: input.budgetChars, source: input.source, mark: true });
      return sendJson(res, 200, { ok: true, ...result, memories: result.memories.map((e) => ({ ...publicMemory(e), matchedAlways: undefined })), context: result.text, text: undefined });
    }
    if (req.method === 'POST' && p === '/api/forget') { const input = await readJson(req); if (!input.id || typeof input.id !== 'string') throw new MemoryError('请指明要删去的记忆编号。'); store.forget(input.id, input.source || 'manual'); return sendJson(res, 200, { ok: true, id: input.id }); }
    return sendJson(res, 404, { ok: false, error: 'not_found', message: '没有这个记忆接口。' });
  } catch (err) {
    if (err instanceof MemoryError) return sendJson(res, err.status, { ok: false, error: err.code, message: err.message });
    log(`request error ${req.method} ${p}: ${err.stack || err}`);
    return sendJson(res, 500, { ok: false, error: 'internal_error', message: '记忆服务内部出错，原有聊天不受影响。' });
  }
});
server.keepAliveTimeout = 10_000; server.headersTimeout = 12_000; server.requestTimeout = 15_000;

let shuttingDown = false;
function writeBridge() {
  const port = server.address().port;
  const tmp = `${BRIDGE_PATH}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify({ url: `http://${HOST}:${port}`, token: TOKEN, pid: process.pid, version: VERSION, startedAt }, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, BRIDGE_PATH);
}
function shutdown() {
  if (shuttingDown) return; shuttingDown = true;
  try { const b = JSON.parse(fs.readFileSync(BRIDGE_PATH, 'utf8')); if (b.pid === process.pid) fs.unlinkSync(BRIDGE_PATH); } catch { /* bridge may belong to a replacement instance */ }
  server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 1000).unref();
}
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown); process.on('SIGBREAK', shutdown);
server.on('error', (err) => { console.error(`记忆服务启动失败：${err.message}`); process.exitCode = 1; });
server.listen(PORT, HOST, () => {
  try { writeBridge(); } catch (err) { log(`bridge file write failed: ${err.message}`); server.close(); process.exitCode = 1; return; }
  log(`同游共享记忆服务已启动：http://${HOST}:${server.address().port}  (${DATA_DIR})`);
});
