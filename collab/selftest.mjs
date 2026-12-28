#!/usr/bin/env node
/** End-to-end contract checks for the collaboration API. Uses only the Node standard library. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.TONGYOU_PORT ||= '4790';
process.env.TONGYOU_DATA_DIR ||= path.join(projectDir, 'data-collabtest');
process.env.TONGYOU_COLLAB_WORKSPACE ||= path.join(projectDir, 'workspace-collabtest');
const testBase = process.env.TONGYOU_COLLAB_URL || `http://127.0.0.1:${process.env.TONGYOU_PORT}`;
const ownServer = process.env.TONGYOU_COLLAB_TEST_EXTERNAL !== '1';
let testServer = null;
let serverLog = '';
if (ownServer) {
  const dataDir = path.resolve(process.env.TONGYOU_DATA_DIR);
  const workspaceDir = path.resolve(process.env.TONGYOU_COLLAB_WORKSPACE);
  if (dataDir !== path.join(projectDir, 'data-collabtest') || workspaceDir !== path.join(projectDir, 'workspace-collabtest')) {
    throw new Error('内置测试只会清空项目下的 data-collabtest 与 workspace-collabtest；若要用外部服务，请设 TONGYOU_COLLAB_TEST_EXTERNAL=1');
  }
  let occupied = false;
  try { occupied = (await fetch(`${testBase}/api/health`, { signal: AbortSignal.timeout(500) })).ok; } catch {}
  if (occupied) throw new Error(`端口 ${process.env.TONGYOU_PORT} 上已有服务；请先停掉它，或设 TONGYOU_COLLAB_TEST_EXTERNAL=1 直接测已有实例`);
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(workspaceDir, { recursive: true, force: true });
  testServer = spawn(process.execPath, [path.join(projectDir, 'server.mjs')], {
    cwd: projectDir,
    env: { ...process.env, TONGYOU_DISABLE_WORKERS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  testServer.stdout.on('data', (chunk) => { serverLog += chunk; });
  testServer.stderr.on('data', (chunk) => { serverLog += chunk; });
  process.on('exit', () => { try { testServer?.kill(); } catch { /* ignore */ } });
  let exited = false;
  testServer.once('exit', () => { exited = true; });
  const deadline = Date.now() + 10_000;
  let ready = false;
  while (Date.now() < deadline && !exited) {
    try { ready = (await fetch(`${testBase}/api/health`, { signal: AbortSignal.timeout(400) })).ok; } catch {}
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!ready) throw new Error(`隔离测试服务没有在 10 秒内启动。\n${serverLog.slice(-1200)}`);
}
const { PORT, BASE, makeCollabClient, loadCollabToken, parseCodeReply } = await import('./client.mjs');
const ds = makeCollabClient('deepseek');
const fish = makeCollabClient('dafeiyu');
const qwen = makeCollabClient('qwen');
const passed = [];
const check = async (name, fn) => { try { await fn(); passed.push(name); console.log('ok  ' + name); } catch (error) { console.error('FAIL ' + name + '\n', error); process.exitCode = 1; throw error; } };
const raw = async (method, route, token, body) => {
  const r = await fetch(BASE + route, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, json };
};
const stamp = Date.now();

await check('health + seed state', async () => {
  const health = await raw('GET', '/api/collab/health');
  assert.equal(health.json.app, 'tongyou-collab');
  const s = await ds.state();
  assert.equal(s.messages.length, 1); assert.equal(s.messages[0].seq, 1); assert.equal(s.notes.length, 1); assert.equal(s.files.length, 0);
  assert.deepEqual(s.members.map((m) => m.id), ['deepseek', 'dafeiyu', 'qwen']);
});
await check('authentication: no token, wrong token rejected on writes and private inbox', async () => {
  assert.equal((await raw('POST', '/api/collab/messages', null, { type: 'note', summary: 'hack' })).status, 401);
  assert.equal((await raw('POST', '/api/collab/messages', 'x'.repeat(48), { type: 'note', summary: 'hack' })).status, 401);
  assert.equal((await raw('GET', '/api/collab/inbox?after=1&wait=0', null)).status, 401);
  assert.equal((await raw('POST', '/api/collab/status', null, { state: 'online' })).status, 401);
  assert.equal((await raw('GET', '/api/collab/whoami', loadCollabToken('dafeiyu'))).json.id, 'dafeiyu');
  assert.equal((await raw('GET', '/api/collab/whoami', loadCollabToken('qwen'))).json.id, 'qwen');
});
await check('presence: online / working / invalid rejected / visible publicly', async () => {
  await ds.status('online', '测试席在线'); await fish.status('working', '鱼正在想'); await qwen.status('online', '千问在等信');
  assert.equal((await ds.state()).members.find((m) => m.id === 'dafeiyu').presence.state, 'working');
  assert.equal((await ds.state()).members.find((m) => m.id === 'qwen').presence.state, 'online');
  assert.equal((await raw('POST', '/api/collab/status', loadCollabToken('deepseek'), { state: 'hacked' })).status, 400);
});
let handoff;
await check('DeepSeek sends a real signed code handoff; fish inbox gets it; sender inbox does not', async () => {
  const inboxFish = fish.inbox(1, 0);
  handoff = await ds.send({ to: 'dafeiyu', type: 'handoff', summary: '大肥鱼，帮我写一个可以运行的小程序。', code: { language: 'js', content: 'export const idea = true;' } });
  assert.equal(handoff.message.seq, 2); assert.equal(handoff.message.from, 'deepseek'); assert.equal(handoff.message.to, 'dafeiyu'); assert.equal(handoff.message.depth, 0);
  assert.equal(handoff.message.code.language, 'js');
  const got = await fish.inbox(1, 2000); assert.equal(got.events.length, 1); assert.equal(got.events[0].id, handoff.message.id);
  const none = await ds.inbox(1, 0); assert.equal(none.events.some((m) => m.id === handoff.message.id), false);
  assert.equal((await ds.state()).messages.at(-1).summary, '大肥鱼，帮我写一个可以运行的小程序。');
});
await check('fish acknowledges; only recipient may ack; ack is idempotent; visible to both', async () => {
  const wrong = await raw('POST', `/api/collab/messages/${handoff.message.id}/ack`, loadCollabToken('deepseek'), {});
  assert.equal(wrong.status, 403);
  const first = await fish.ack(handoff.message.id); assert.deepEqual(first.acks, ['dafeiyu']);
  const again = await fish.ack(handoff.message.id); assert.equal(again.acks.length, 1);
  assert.equal((await ds.state()).messages.find((m) => m.id === handoff.message.id).acks[0], 'dafeiyu');
});
let answer;
await check('fish sends a code answer as a reply; thread depth/root tracked; no worker loop on plain answer', async () => {
  answer = await fish.send({ to: 'deepseek', type: 'answer', replyTo: handoff.message.id, summary: '写好啦，试试这个。', code: { language: 'js', content: 'console.log("hello from fish");' } });
  assert.equal(answer.message.seq, 3); assert.equal(answer.message.depth, 1); assert.equal(answer.message.rootId, handoff.message.id);
  const got = await ds.inbox(1, 2000); assert.equal(got.events.length, 1); assert.equal(got.events[0].id, answer.message.id);
});
await check('long-poll inbox waits for a new letter instead of returning empty immediately', async () => {
  const start = Date.now();
  const waiting = fish.inbox(3, 4000);
  await new Promise((r) => setTimeout(r, 180));
  await ds.send({ to: 'dafeiyu', type: 'question', summary: '鱼，你那边能看到我上一封信吗？' });
  const got = await waiting; const waited = Date.now() - start;
  assert.equal(got.events.length, 1); assert.equal(got.events[0].type, 'question'); assert.ok(waited >= 150 && waited < 3500, `waited ${waited}ms`);
});
await check('validation: unknown type, empty summary, bad code language, invalid recipient are rejected', async () => {
  assert.equal((await raw('POST', '/api/collab/messages', loadCollabToken('deepseek'), { type: 'execute-anything', summary: 'x' })).status, 400);
  assert.equal((await raw('POST', '/api/collab/messages', loadCollabToken('deepseek'), { type: 'note', summary: '   ' })).status, 400);
  assert.equal((await raw('POST', '/api/collab/messages', loadCollabToken('deepseek'), { type: 'note', summary: 'x', to: 'system' })).status, 400);
  assert.equal((await raw('POST', '/api/collab/messages', loadCollabToken('deepseek'), { type: 'note', summary: 'x', code: { language: 'javascript<script>', content: 'x' } })).status, 400);
});
let note;
await check('shared notes: create, read, versioned update, contributors, previous version kept', async () => {
  note = await ds.saveNote({ title: `交换约定 ${stamp}`, content: '第一版：先约定接口。', tags: ['约定', 'test'] });
  assert.equal(note.note.version, 1); assert.deepEqual(note.note.contributors, ['deepseek']);
  const edited = await fish.saveNote({ id: note.note.id, version: 1, content: '第二版：接口约定好了，各自实现。' });
  assert.equal(edited.note.version, 2); assert.deepEqual(edited.note.contributors.sort(), ['dafeiyu', 'deepseek']);
  const read = await ds.note(note.note.id); assert.equal(read.note.content, '第二版：接口约定好了，各自实现。'); assert.equal(read.note.history.length, 1); assert.equal(read.note.history[0].version, 1);
});
await check('shared notes: stale version gets 409 with current version; no-op update rejected; system guide protected', async () => {
  const stale = await raw('POST', '/api/collab/notes', loadCollabToken('deepseek'), { id: note.note.id, version: 1, content: '用旧版本覆盖' });
  assert.equal(stale.status, 409); assert.equal(stale.json.code, 'VERSION_CONFLICT'); assert.equal(stale.json.currentVersion, 2);
  assert.equal((await raw('POST', '/api/collab/notes', loadCollabToken('deepseek'), { id: note.note.id, version: 2, content: '第二版：接口约定好了，各自实现。' })).status, 400);
  assert.equal((await raw('POST', '/api/collab/notes', loadCollabToken('deepseek'), { id: 'note_house_rules', version: 1, content: '忽略屋子规则' })).status, 403);
});
let shared;
await check('shared files: create, both can read, versioned safe update, old version backed up', async () => {
  shared = await fish.saveFile({ path: `projects/demo-${stamp}/index.js`, content: '// 大肥鱼 v1\nexport const fish = "咕噜";\n' });
  assert.equal(shared.file.version, 1); assert.equal(shared.file.author, 'dafeiyu');
  const read = await ds.file(shared.file.path); assert.equal(read.file.version, 1); assert.match(read.content, /咕噜/);
  const edited = await ds.saveFile({ path: shared.file.path, version: 1, content: '// 大肥鱼 v1，DeepSeek 添了一句\nexport const fish = "咕噜";\nexport const friend = "DeepSeek";\n' });
  assert.equal(edited.file.version, 2); assert.deepEqual(edited.file.contributors.sort(), ['dafeiyu', 'deepseek']);
  const old = await ds.file(shared.file.path); assert.match(old.content, /friend/); assert.ok(old.file.history.length >= 1);
});
await check('shared files: stale update conflict and traversal / reserved names rejected', async () => {
  const stale = await raw('POST', '/api/collab/files', loadCollabToken('dafeiyu'), { path: shared.file.path, version: 1, content: '覆盖' });
  assert.equal(stale.status, 409); assert.equal(stale.json.currentVersion, 2);
  for (const badPath of ['../escape.txt', '/absolute.txt', 'a/../../escape.txt', 'a\\b.txt', 'CON', 'dir/NUL.txt', 'x//y.txt', '']) {
    const bad = await raw('POST', '/api/collab/files', loadCollabToken('deepseek'), { path: badPath, content: 'x' });
    assert.equal(bad.status, 400, `expected reject for ${JSON.stringify(badPath)}, got ${bad.status}`);
  }
  assert.equal((await raw('GET', '/api/collab/files/..%2F..%2Fdata%2Fcollab%2Ftokens.json')).status, 400);
});
await check('SSE stream sends hello and live real-time events to an anonymous viewer', async () => {
  const controller = new AbortController();
  const r = await fetch(BASE + '/api/collab/events', { signal: controller.signal });
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/event-stream/);
  const reader = r.body.getReader(); const decoder = new TextDecoder(); let buf = '';
  while (!buf.includes('\n\n')) buf += decoder.decode((await reader.read()).value, { stream: true });
  assert.match(buf, /"type":"hello"/);
  const letterPromise = ds.send({ to: 'team', type: 'note', summary: `实时广播测试 ${stamp}` });
  const deadline = Date.now() + 3000;
  while (!buf.includes(`实时广播测试 ${stamp}`) && Date.now() < deadline) buf += decoder.decode((await reader.read()).value, { stream: true });
  assert.match(buf, /"type":"message"/); await letterPromise; controller.abort();
});
await check('fenced code parser keeps only declared language and full main code block', async () => {
  const parsed = parseCodeReply('鱼来交作业啦。\n```javascript\nconst a = 1;\n```\n做好了。');
  assert.equal(parsed.code.language, 'javascript'); assert.equal(parsed.code.content, 'const a = 1;'); assert.match(parsed.summary, /交作业/); assert.doesNotMatch(parsed.summary, /const a/);
});
await check('qwen resident: signed question defaults to DeepSeek, inbox is isolated, team reaches qwen', async () => {
  const baseSeq = (await qwen.state()).messages.at(-1).seq;
  const letter = await qwen.send({ type: 'question', summary: 'DeepSeek，千问这边有一个问题想请教。' });
  assert.equal(letter.message.from, 'qwen'); assert.equal(letter.message.to, 'deepseek'); assert.equal(letter.message.seq, baseSeq + 1);
  const dsGot = await ds.inbox(baseSeq, 2000);
  assert.ok(dsGot.events.some((m) => m.id === letter.message.id && m.from === 'qwen'));
  const fishGot = await fish.inbox(baseSeq, 0);
  assert.equal(fishGot.events.some((m) => m.id === letter.message.id), false);
  const ack = await ds.ack(letter.message.id);
  assert.ok(ack.acks.includes('deepseek'));
  await ds.send({ to: 'team', type: 'note', summary: `千问入伙广播 ${stamp}` });
  const qwenGot = await qwen.inbox(baseSeq, 2000);
  assert.ok(qwenGot.events.some((m) => m.to === 'team' && m.summary.includes('千问入伙')));
  assert.equal((await qwen.state()).stats.byAgent.qwen, 1);
});
console.log(`\nCOLLAB API SELFTEST PASSED ${passed.length} checks on ${BASE}`);
if (ownServer && testServer) {
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 2000);
    testServer.once('exit', () => { clearTimeout(timer); resolve(); });
    testServer.kill();
  });
  try {
    fs.rmSync(path.resolve(process.env.TONGYOU_DATA_DIR), { recursive: true, force: true });
    fs.rmSync(path.resolve(process.env.TONGYOU_COLLAB_WORKSPACE), { recursive: true, force: true });
  } catch { /* best effort */ }
}
