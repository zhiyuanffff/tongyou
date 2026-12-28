// Destructive API/security test — ONLY against a disposable instance with workers disabled.
// Usage: node scripts/api-test.mjs http://127.0.0.1:4790 <project>/data-test
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
const base = process.argv[2] || 'http://127.0.0.1:4790';
const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.argv[3] || path.join(projectDir, 'data-test');
if (!/127\.0\.0\.1:\d+/.test(base) || !dataDir.includes('data-test')) throw new Error('Refusing to test anything but the disposable data-test instance');
const tokens = JSON.parse(fs.readFileSync(path.join(dataDir, 'bridge-tokens.json'), 'utf8'));
const checks = [];
function check(name, ok, detail = '') { checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`); }
async function req(route, { method = 'GET', headers = {}, body, rawBody } = {}) {
  const h = { ...headers };
  let payload;
  if (rawBody !== undefined) payload = rawBody;
  else if (body !== undefined) { payload = JSON.stringify(body); h['Content-Type'] ??= 'application/json'; }
  const res = await fetch(base + route, { method, headers: h, body: payload }); const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, headers: Object.fromEntries(res.headers), text, json };
}
function rawRequest(route, headers, method = 'GET', body = '') { return new Promise((resolve, reject) => { const u = new URL(base + route); const r = http.request({ hostname: '127.0.0.1', port: u.port, path: u.pathname + u.search, method, headers }, (res) => { let s = ''; res.on('data', (c) => s += c); res.on('end', () => resolve({ status: res.statusCode, text: s })); }); r.on('error', reject); if (body) r.write(body); r.end(); }); }
const web = { 'X-TongYou-Client': 'web' };
const dsAuth = { Authorization: `Bearer ${tokens.deepseek}` }, fishAuth = { Authorization: `Bearer ${tokens.dafeiyu}` }, qwenAuth = { Authorization: `Bearer ${tokens.qwen}` };

// Basic service, headers, public state hygiene.
const health = await req('/api/health'); check('health ok', health.status === 200 && health.json?.ok === true);
const index = await req('/'); check('index served with CSP and nosniff', index.status === 200 && /同游 · 我们的小屋/.test(index.text) && /default-src 'self'/.test(index.headers['content-security-policy'] || '') && index.headers['x-content-type-options'] === 'nosniff' && !index.headers['access-control-allow-origin']);
for (const asset of ['/app.css', '/app.js', '/favicon.svg', '/manifest.webmanifest']) { const r = await req(asset); check(`static ${asset}`, r.status === 200 && r.text.length > 50); }
for (const route of ['/data/secrets.json', '/secrets.json', '/server.mjs', '/..%2fserver.mjs', '/%2e%2e%2fdata%2fsecrets.json', '/agent/dsh-worker.mjs', '/api/nope']) { const r = await req(route); check(`blocked ${route}`, r.status === 404 && !r.text.includes('astrbot') && !r.text.includes('spawn'), `status ${r.status}`); }
const s0 = await req('/api/state'); const raw0 = JSON.stringify(s0.json);
check('public state omits bridge tokens', !raw0.includes(tokens.deepseek) && !raw0.includes(tokens.dafeiyu) && !raw0.includes(tokens.qwen) && !raw0.includes('bridge-tokens') && !raw0.includes('secrets'));
check('public messages omit internal triggers', s0.json.messages.every((m) => !('trigger' in m) && !('mentions' in m)));
const evilHost = await rawRequest('/api/state', { Host: `evil.example:${new URL(base).port}` }); check('foreign Host rejected', evilHost.status === 403, `status ${evilHost.status}`);
const evilOrigin = await req('/api/state', { headers: { Origin: 'https://evil.example' } }); check('foreign Origin rejected', evilOrigin.status === 403, `status ${evilOrigin.status}`);

// Agent authentication / identity.
for (const [label, auth] of [['missing', {}], ['wrong', { Authorization: 'Bearer wrong-token' }], ['human token as agent', dsAuth]]) {
  const route = label === 'human token as agent' ? '/api/agent/inbox?after=0' : '/api/agent/inbox?after=0';
  if (label !== 'human token as agent') { const r = await req(route, { headers: auth }); check(`agent rejects ${label}`, r.status === 401, `status ${r.status}`); }
}
const dsId = await req('/api/agent/transcript?limit=1', { headers: dsAuth }); check('DeepSeek token maps to deepseek', dsId.status === 200 && dsId.json.agent === 'deepseek');
const fishId = await req('/api/agent/transcript?limit=1', { headers: fishAuth }); check('dafeiyu token maps to dafeiyu', fishId.status === 200 && fishId.json.agent === 'dafeiyu');
const qwenId = await req('/api/agent/transcript?limit=1', { headers: qwenAuth }); check('qwen token maps to qwen', qwenId.status === 200 && qwenId.json.agent === 'qwen');

// Human POST guards and validation.
let r = await req('/api/messages', { method: 'POST', body: { text: 'no client header' } }); check('human POST requires UI header', r.status === 403, `status ${r.status}`);
r = await req('/api/messages', { method: 'POST', headers: { ...web, Origin: 'https://evil.example' }, body: { text: 'evil origin' } }); check('human POST rejects foreign origin', r.status === 403, `status ${r.status}`);
r = await req('/api/messages', { method: 'POST', headers: { ...web, 'Sec-Fetch-Site': 'cross-site' }, body: { text: 'cross site' } }); check('human POST rejects cross-site fetch', r.status === 403, `status ${r.status}`);
r = await req('/api/messages', { method: 'POST', headers: { ...web, 'Content-Type': 'application/json' }, rawBody: '{bad json' }); check('human POST rejects malformed JSON', r.status === 400, `status ${r.status}`);
r = await req('/api/messages', { method: 'POST', headers: { ...web, 'Content-Type': 'text/plain' }, rawBody: 'hello' }); check('human POST requires JSON type', r.status === 415, `status ${r.status}`);
r = await req('/api/messages', { method: 'POST', headers: web, body: { text: '   \n  ' } }); check('empty message rejected', r.status === 400, `status ${r.status}`);
r = await req('/api/messages', { method: 'POST', headers: web, body: { text: 'a'.repeat(8001) } }); check('overlong message rejected', r.status === 413, `status ${r.status}`);
r = await req('/api/messages', { method: 'POST', headers: web, body: { text: 'hello', replyTo: 'msg_missing' } }); check('unknown reply target rejected', r.status === 400, `status ${r.status}`);

// Live SSE: subscribe before sending and observe message + reaction broadcasts.
const controller = new AbortController(); const events = [];
const sseRes = await fetch(base + '/api/events', { signal: controller.signal }); const reader = sseRes.body.getReader(); const decoder = new TextDecoder(); let sseBuffer = '';
const pump = (async () => { try { for (;;) { const { done, value } = await reader.read(); if (done) break; sseBuffer += decoder.decode(value, { stream: true }); let cut; while ((cut = sseBuffer.indexOf('\n\n')) >= 0) { const block = sseBuffer.slice(0, cut); sseBuffer = sseBuffer.slice(cut + 2); const event = /^event: (.+)$/m.exec(block)?.[1]; const data = /^data: (.+)$/m.exec(block)?.[1]; if (event && data) events.push({ event, data: JSON.parse(data) }); } } } catch {} })();
async function waitEvent(predicate, label, timeout = 3000) { const start = Date.now(); while (Date.now() - start < timeout) { const hit = events.find(predicate); if (hit) return hit; await new Promise((r) => setTimeout(r, 25)); } check(`SSE ${label}`, false, `observed ${events.map((e) => e.event).join(',')}`); return null; }
const hello = await waitEvent((e) => e.event === 'update' && e.data.type === 'hello', 'hello'); check('SSE hello', !!hello && sseRes.headers.get('content-type')?.startsWith('text/event-stream'));

// Human message idempotency + reactions + live broadcast.
r = await req('/api/messages', { method: 'POST', headers: web, body: { text: '测试消息：只写进一次性测试房间。', clientId: 'qa-idem-1' } }); check('human message created', r.status === 201 && r.json.message.senderId === 'you' && r.json.message.kind === 'text'); const humanId = r.json.message.id;
{ const snap = JSON.parse(fs.readFileSync(path.join(dataDir, 'room.json'), 'utf8')); const human = snap.messages.find((m) => m.id === humanId); check('plain message wakes all three residents', human.trigger.mode === 'open' && JSON.stringify(human.trigger.recipients) === JSON.stringify(['deepseek', 'dafeiyu', 'qwen']), JSON.stringify(human.trigger)); }
const mEvent = await waitEvent((e) => e.event === 'update' && e.data.type === 'message' && e.data.message.id === humanId, 'message'); check('SSE broadcasts human message', !!mEvent);
r = await req('/api/messages', { method: 'POST', headers: web, body: { text: '测试消息：只写进一次性测试房间。', clientId: 'qa-idem-1' } }); check('clientId makes retry idempotent', r.status === 200 && r.json.duplicate === true && r.json.message.id === humanId);
let st = await req('/api/state'); check('idempotent retry stored once', st.json.messages.filter((m) => m.id === humanId).length === 1);
r = await req(`/api/messages/${humanId}/reactions`, { method: 'POST', headers: web, body: { emoji: '🎉' } }); check('reaction added', r.status === 200 && r.json.reactions['🎉']?.includes('you'));
const rEvent = await waitEvent((e) => e.event === 'update' && e.data.type === 'reaction' && e.data.messageId === humanId && e.data.reactions['🎉'], 'reaction'); check('SSE broadcasts reaction', !!rEvent);
r = await req(`/api/messages/${humanId}/reactions`, { method: 'POST', headers: web, body: { emoji: '🎉' } }); check('reaction toggled off', r.status === 200 && !r.json.reactions['🎉']);
r = await req(`/api/messages/${humanId}/reactions`, { method: 'POST', headers: web, body: { emoji: '💩' } }); check('unknown emoji rejected', r.status === 400, `status ${r.status}`);
r = await req('/api/messages/msg_missing/reactions', { method: 'POST', headers: web, body: { emoji: '❤️' } }); check('reaction to missing message rejected', r.status === 404, `status ${r.status}`);

// Directed dialogue and anti-loop routing between the three agents.
r = await req('/api/messages', { method: 'POST', headers: web, body: { text: '@千问 只点名你。', clientId: 'qa-qwen-direct-1' } }); const qwenDirectId = r.json?.message?.id; check('qwen-mentioned message created', r.status === 201 && typeof qwenDirectId === 'string');
let saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'room.json'), 'utf8')); let qdir = saved.messages.find((m) => m.id === qwenDirectId); check('named mention routes only to qwen', qdir.trigger.mode === 'named' && qdir.trigger.recipients.length === 1 && qdir.trigger.recipients[0] === 'qwen', JSON.stringify(qdir.trigger));
r = await req('/api/agent/messages', { method: 'POST', headers: { ...qwenAuth, 'Content-Type': 'application/json' }, body: { text: '千问收到，@DeepSeek 请帮忙看看。', inReplyTo: qwenDirectId } }); check('qwen reply accepted and mentions DeepSeek', r.status === 201 && r.json.message.senderId === 'qwen' && r.json.message.depth === 1 && r.json.deliveredTo?.includes('deepseek'), JSON.stringify({ status: r.status, deliveredTo: r.json?.deliveredTo, mode: r.json?.mode }));
r = await req('/api/messages', { method: 'POST', headers: web, body: { text: '@DeepSeek 只点名你。', clientId: 'qa-direct-1' } }); const directId = r.json?.message?.id; check('mention-only message created', r.status === 201 && typeof directId === 'string');
saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'room.json'), 'utf8')); let direct = saved.messages.find((m) => m.id === directId); check('named mention routes only to DeepSeek', direct.trigger.mode === 'named' && direct.trigger.recipients.length === 1 && direct.trigger.recipients[0] === 'deepseek');
r = await req('/api/agent/messages', { method: 'POST', headers: { ...fishAuth, 'Content-Type': 'application/json' }, body: { text: '我不该接这句', inReplyTo: directId } }); check('non-addressed agent rejected (409)', r.status === 409, `status ${r.status}`);
r = await req('/api/agent/messages', { method: 'POST', headers: { ...dsAuth, 'Content-Type': 'application/json' }, body: { text: '收到。@大肥鱼 你也来看看。', inReplyTo: directId } }); check('addressed agent reply accepted and explicitly mentions dafeiyu', r.status === 201 && r.json.message.senderId === 'deepseek' && r.json.message.depth === 1 && r.json.deliveredTo?.length === 1 && r.json.deliveredTo[0] === 'dafeiyu' && r.json.mode === 'mention', JSON.stringify({ status: r.status, deliveredTo: r.json?.deliveredTo, mode: r.json?.mode })); const dsReplyId = r.json.message.id;
r = await req('/api/agent/messages', { method: 'POST', headers: { ...fishAuth, 'Content-Type': 'application/json' }, body: { text: '看到啦，@DeepSeek 再聊一句。', inReplyTo: dsReplyId } }); check('dafeiyu reply accepted and mentions DeepSeek', r.status === 201 && r.json.message.depth === 2 && r.json.deliveredTo?.includes('deepseek'), JSON.stringify({ status: r.status, deliveredTo: r.json?.deliveredTo })); const fishReplyId = r.json.message.id;
r = await req('/api/agent/messages', { method: 'POST', headers: { ...dsAuth, 'Content-Type': 'application/json' }, body: { text: '@大肥鱼 到第三层了。', inReplyTo: fishReplyId } }); check('third agent reply accepted', r.status === 201 && r.json.message.depth === 3);
r = await req('/api/agent/messages', { method: 'POST', headers: { ...dsAuth, 'Content-Type': 'application/json' }, body: { text: '再试一次会循环', inReplyTo: r.json?.message?.id || 'missing' } }); check('self-reply rejected', r.status === 400, `status ${r.status}`);
// At depth 3 the chain is capped even if an @mention was typed.
saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'room.json'), 'utf8')); const third = saved.messages.at(-1); check('depth cap suppresses further trigger', third.depth === 3 && third.trigger.recipients.length === 0 && third.trigger.mode === 'limit', JSON.stringify(third.trigger));
r = await req('/api/agent/messages', { method: 'POST', headers: { ...fishAuth, 'Content-Type': 'application/json' }, body: { text: '想继续也不给接', inReplyTo: third.id } }); check('addressed agent rejected after chain cap', r.status === 409, `status ${r.status}`);
r = await req('/api/agent/messages', { method: 'POST', headers: dsAuth, rawBody: '{}', }); check('agent POST requires JSON type', r.status === 415, `status ${r.status}`);
r = await req('/api/agent/messages', { method: 'POST', headers: { ...dsAuth, 'Content-Type': 'application/json' }, body: { text: '[[emoji-only]]' } }); check('agent note (no inReplyTo) wakes nobody', r.status === 201 && r.json.message.kind === 'note' && r.json.deliveredTo.length === 0);
r = await req('/api/agent/messages', { method: 'POST', headers: { ...fishAuth, 'Content-Type': 'application/json' }, body: { text: '[[录音]]' } }); check('dafeiyu raw non-text token rejected', r.status === 400, `status ${r.status}`);

// Agent status, public readback, persistence snapshot.
r = await req('/api/agent/status', { method: 'POST', headers: { ...dsAuth, 'Content-Type': 'application/json' }, body: { state: 'thinking', detail: '测试状态' } }); check('agent can set presence', r.status === 200 && r.json.presence.state === 'thinking');
st = await req('/api/state'); check('public state sees thinking presence', st.json.members.find((m) => m.id === 'deepseek').presence.state === 'thinking');
await req('/api/agent/status', { method: 'POST', headers: { ...dsAuth, 'Content-Type': 'application/json' }, body: { state: 'idle', detail: '测试完啦' } });
saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'room.json'), 'utf8')); check('room.json persisted all new messages', saved.messages.length === st.json.messages.length && saved.nextSeq === st.json.latestSeq + 1, `disk ${saved.messages.length}, api ${st.json.messages.length}`);
controller.abort(); await pump;
const failed = checks.filter((c) => !c.ok);
fs.writeFileSync(path.join(dataDir, 'api-test-results.json'), JSON.stringify({ checks }, null, 2) + '\n');
console.log(`SUMMARY ${checks.length - failed.length}/${checks.length} passed; failed=${failed.map((c) => c.name).join(' | ') || 'none'}`);
process.exit(failed.length ? 1 : 0);
