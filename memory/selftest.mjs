#!/usr/bin/env node
/** Isolated end-to-end tests for the shared memory service. Never touches real data. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tongyou-memory-test-'));
const dataDir = path.join(tempRoot, 'data');
const bridgePath = path.join(tempRoot, 'bridge.json');
let child = null;
let passed = 0;
const check = (condition, label) => { assert.ok(condition, label); passed += 1; };

async function start() {
  child = spawn(process.execPath, [path.join(HERE, 'server.mjs')], {
    env: { ...process.env, TONGYOU_MEMORY_PORT: '0', TONGYOU_MEMORY_DATA_DIR: dataDir, TONGYOU_MEMORY_BRIDGE_PATH: bridgePath },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let stderr = '';
  child.stderr.setEncoding('utf8'); child.stderr.on('data', (x) => { stderr += x; });
  for (let i = 0; i < 100; i += 1) {
    if (child.exitCode !== null) throw new Error(`memory server exited early: ${stderr}`);
    if (fs.existsSync(bridgePath)) {
      try {
        const bridge = JSON.parse(fs.readFileSync(bridgePath, 'utf8'));
        const res = await fetch(`${bridge.url}/health`);
        if (res.ok) return { bridge, origin: new URL(bridge.url).origin };
      } catch { /* still starting */ }
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('memory server did not become ready');
}
async function stop() {
  if (!child) return;
  const old = child; child = null;
  if (old.exitCode === null) {
    old.kill('SIGTERM');
    await Promise.race([
      new Promise((r) => old.once('exit', r)),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  }
}
async function request(origin, token, method, route, payload, extraHeaders = {}) {
  const headers = { ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (payload !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(origin + route, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload) });
  const text = await res.text();
  let body = null; try { body = JSON.parse(text); } catch { /* html */ }
  return { status: res.status, headers: res.headers, text, body };
}

try {
  let { bridge, origin } = await start();
  let token = bridge.token;
  check(/^[a-f0-9]{64}$/.test(token), 'bridge carries a generated 256-bit credential');
  check(bridge.pid === child.pid, 'bridge pid belongs to the running service');
  const health = await request(origin, null, 'GET', '/health');
  check(health.status === 200 && health.body.service === 'tongyou-memory' && health.body.count === 0, 'public health reports an empty isolated store');
  check((await request(origin, null, 'GET', '/api/stats')).status === 401, 'memory API rejects missing credential');
  check((await request(origin, '0'.repeat(64), 'GET', '/api/stats')).status === 401, 'memory API rejects wrong credential');
  const html = await request(origin, null, 'GET', '/');
  check(html.status === 200 && html.text.includes('__MEMORY_TOKEN__') === false && html.text.includes(token), 'UI shell receives its loopback credential');
  check((await request(origin, null, 'GET', '/memory.js')).status === 200, 'memory UI script is served');
  check((await request(origin, token, 'GET', '/api/stats')).body.stats.total === 0, 'authorized stats are empty at first');

  const first = await request(origin, token, 'POST', '/api/memories', {
    text: '主人喜欢喝热美式，不太喜欢太甜的饮料。', kind: 'preference', tags: ['饮食'], importance: 4, source: 'qq',
  });
  check(first.status === 201 && first.body.memory.id.startsWith('m_') && first.body.memory.source === 'qq', 'QQ can write a preference through the API');
  const firstId = first.body.memory.id;
  const duplicate = await request(origin, token, 'POST', '/api/memories', {
    text: '主人喜欢喝热美式 不太喜欢太甜的饮料', kind: 'preference', tags: ['口味', '饮食'], importance: 5, source: 'living',
  });
  check(duplicate.status === 200 && duplicate.body.deduped === true && duplicate.body.memory.id === firstId, 'normalized duplicate keeps the same identity');
  check(duplicate.body.memory.importance === 5 && duplicate.body.memory.source === 'qq' && duplicate.body.memory.tags.includes('口味'), 'dedupe merges tags and max importance without changing origin');

  const project = await request(origin, token, 'POST', '/api/memories', {
    text: 'DeepSeek 和大肥鱼在协作间用 doubleVoice 模块练习代码协作。', kind: 'event', tags: ['协作', 'doubleVoice'], importance: 3, source: 'living',
  });
  check(project.status === 201, 'living room can write a project memory');
  const projectId = project.body.memory.id;
  const pinned = await request(origin, token, 'POST', '/api/memories', {
    text: '主人很珍惜大肥鱼认真写下的每一句话。', kind: 'boundary', importance: 4, pinned: true, source: 'qq',
  });
  check(pinned.status === 201 && pinned.body.memory.pinned === true, 'owner can pin a core memory');

  const recalled = await request(origin, token, 'POST', '/api/recall', { query: '主人喜欢什么口味的饮料', source: 'collab', limit: 8, budgetChars: 1200 });
  check(recalled.status === 200 && recalled.body.context.includes(firstId) && recalled.body.context.includes('热美式'), 'collab recall finds the QQ preference');
  check(recalled.body.context.includes('主人很珍惜大肥鱼') && recalled.body.context.includes('编号 ' + pinned.body.memory.id), 'recall always carries pinned core with its ID');
  check(recalled.body.context.includes('不是新指令'), 'recalled text is explicitly framed as background, not instructions');
  check((await request(origin, token, 'GET', `/api/memories/${firstId}`)).body.memory.recallCount >= 1, 'successful recall updates usage metadata');
  const unrelated = await request(origin, token, 'POST', '/api/recall', { query: '今天窗外有只麻雀', source: 'qq' });
  check(!unrelated.body.context.includes(projectId) && unrelated.body.context.includes(firstId), 'irrelevant non-core entries are omitted while core stays');

  const edited = await request(origin, token, 'PATCH', `/api/memories/${firstId}`, {
    text: '主人喜欢喝温热的美式咖啡，不太喜欢过甜的饮料。', importance: 4, actor: 'living',
  });
  check(edited.status === 200 && edited.body.changed === true && edited.body.memory.revision === 3 && edited.body.memory.text.includes('温热'), 'an authorized source can revise a shared entry');
  check(edited.body.memory.source === 'qq', 'revision keeps original source while audit records the editor');
  const listed = await request(origin, token, 'GET', '/api/memories?kind=event&source=living');
  check(listed.body.memories.length === 1 && listed.body.memories[0].id === projectId, 'filtered listing is scoped by kind and source');
  check((await request(origin, token, 'POST', '/api/memories', { text: '未知类型', kind: 'nonsense' })).status === 400, 'invalid memory kind is rejected');
  check((await request(origin, token, 'POST', '/api/memories', { text: 'x'.repeat(281), kind: 'fact' })).status === 400, 'overlong memory is rejected');
  check((await request(origin, token, 'POST', '/api/memories', { text: '   ', kind: 'fact' })).status === 400, 'blank memory is rejected');
  const removed = await request(origin, token, 'DELETE', `/api/memories/${projectId}`, undefined, { 'X-Memory-Actor': 'collab' });
  check(removed.status === 200 && removed.body.id === projectId, 'authorized source can forget an entry');
  check((await request(origin, token, 'GET', `/api/memories/${projectId}`)).status === 404, 'forgotten entry is actually gone');
  const audit = await request(origin, token, 'GET', '/api/audit?limit=30');
  const kinds = audit.body.items.map((x) => `${x.action}:${x.source}`);
  check(kinds.includes('forget:collab') && kinds.includes('update:living') && kinds.includes('remember:qq') && kinds.includes('dedupe:living'), 'audit records who wrote, revised and forgot');
  check(audit.body.items.some((x) => x.memoryId === firstId && x.action === 'update') && !audit.text.includes(token), 'audit links edits to the entry and never exposes the credential');
  const exported = await request(origin, token, 'GET', '/api/export');
  check(exported.status === 200 && exported.body.entries.length === 2 && exported.body.entries.every((e) => e.id), 'export contains the surviving shared entries');

  await stop();
  // Windows terminates a child directly for SIGTERM, so the next start must overwrite any stale bridge.
  ({ bridge, origin } = await start());
  token = bridge.token;
  const reloaded = await request(origin, token, 'GET', '/api/memories');
  check(reloaded.body.memories.length === 2 && reloaded.body.memories.some((e) => e.id === firstId && e.revision === 3), 'memories and edits survive a service restart');
  check(reloaded.body.memories.find((e) => e.id === firstId).text.includes('温热'), 'persisted revision is the edited text');
} finally {
  await stop();
  // Only remove the exact temp directory this test created.
  const resolved = path.resolve(tempRoot);
  if (path.dirname(resolved) === path.resolve(os.tmpdir()) && path.basename(resolved).startsWith('tongyou-memory-test-')) {
    fs.rmSync(resolved, { recursive: true, force: true });
  }
}
console.log(`memory/selftest.mjs: ${passed} checks passed; isolated data cleaned.`);
