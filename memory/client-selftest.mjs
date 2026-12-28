#!/usr/bin/env node
/** Isolated client tests: a throwaway directory and an ephemeral-port memory server only. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MemoryClient, MemoryClientError, extractExplicitMemories } from '../agent/memory-client.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(HERE, 'server.mjs');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tongyou-memory-client-test-'));
const dataDir = path.join(tempRoot, 'data');
const bridgePath = path.join(tempRoot, 'bridge.json');
let child = null;
let passed = 0;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const check = (condition, label) => { assert.ok(condition, label); passed += 1; };
const equal = (actual, expected, label) => { assert.deepEqual(actual, expected, label); passed += 1; };
const unavailableWith = (...codes) => (error) => error instanceof MemoryClientError
  && error.status === 0 && error.unavailable === true && codes.includes(error.code);

async function expectError(promise, predicate, label) {
  let caught = null;
  try { await promise; } catch (error) { caught = error; }
  assert.ok(caught, `${label}: expected a rejection`);
  const detail = caught instanceof MemoryClientError
    ? `name=${caught.name} status=${caught.status} code=${caught.code} unavailable=${caught.unavailable} message=${caught.message}`
    : `name=${caught?.name} message=${caught?.message}`;
  check(predicate(caught), `${label} (${detail})`);
  return caught;
}

function waitForExit(proc, ms) {
  if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); proc.off('exit', done); resolve(true); };
    const timer = setTimeout(() => { proc.off('exit', done); resolve(false); }, ms);
    proc.once('exit', done);
    if (proc.exitCode !== null || proc.signalCode !== null) done();
  });
}

async function stopServer() {
  const proc = child;
  child = null;
  if (!proc) return null;
  if (proc.exitCode === null && proc.signalCode === null) {
    proc.kill('SIGTERM');
    let gone = await waitForExit(proc, 3000);
    if (!gone) {
      proc.kill('SIGKILL');
      gone = await waitForExit(proc, 2000);
    }
    if (!gone) throw new Error('memory server child did not exit after kill');
  }
  return proc;
}

async function startServer() {
  const proc = spawn(process.execPath, [SERVER], {
    env: {
      ...process.env,
      TONGYOU_MEMORY_HOST: '127.0.0.1',
      TONGYOU_MEMORY_PORT: '0',
      TONGYOU_MEMORY_DATA_DIR: dataDir,
      TONGYOU_MEMORY_BRIDGE_PATH: bridgePath,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });
  child = proc;
  let stderr = '';
  proc.stderr.setEncoding('utf8');
  proc.stderr.on('data', (chunk) => { if (stderr.length < 4000) stderr += chunk; });
  for (let attempt = 0; attempt < 160; attempt += 1) {
    if (proc.exitCode !== null || proc.signalCode !== null) {
      throw new Error(`memory server exited before it was ready (code=${proc.exitCode} signal=${proc.signalCode}): ${stderr.trim().slice(-500)}`);
    }
    try {
      const bridge = JSON.parse(fs.readFileSync(bridgePath, 'utf8'));
      if (bridge.pid === proc.pid) {
        const response = await fetch(`${bridge.url}/health`, { signal: AbortSignal.timeout(300) });
        const health = await response.json();
        if (response.ok && health.ok === true && health.service === 'tongyou-memory') return bridge;
      }
    } catch { /* not listening yet, or still the previous instance's bridge */ }
    await sleep(50);
  }
  throw new Error(`memory server did not become ready: ${stderr.trim().slice(-500)}`);
}

async function authorizedGet(bridge, route) {
  const response = await fetch(`${bridge.url}${route}`, {
    headers: { Authorization: `Bearer ${bridge.token}` }, signal: AbortSignal.timeout(3000),
  });
  assert.equal(response.status, 200, `authorized GET ${route}`);
  return response.json();
}

function writeTempBridge(filePath, value) {
  fs.writeFileSync(filePath, JSON.stringify(value), { encoding: 'utf8', mode: 0o600 });
}

function runExtractorChecks() {
  const positives = [
    ['记住，我喜欢草莓。', ['我喜欢草莓。'], 'comma after 记住'],
    ['记住：我最喜欢的水果是草莓。', ['我最喜欢的水果是草莓。'], 'colon + final punctuation kept'],
    ['帮我记住，我的生日是五月二十日。', ['我的生日是五月二十日。'], '帮我记住'],
    ['请记住：我不吃香菜。', ['我不吃香菜。'], '请记住'],
    ['请帮我记住：我喜欢安静地看书。', ['我喜欢安静地看书。'], '请帮我记住'],
    ['你要记得，我周末喜欢睡懒觉。', ['我周末喜欢睡懒觉。'], '你要记得'],
    ['你要牢牢记住：我的生日是五月二十日。', ['我的生日是五月二十日。'], 'adverb before 记住'],
    ['你一定要记得，我对花粉过敏。', ['我对花粉过敏。'], '一定要记得'],
    ['别忘了，我不喜欢吃香菜。', ['我不喜欢吃香菜。'], '别忘了 is positive'],
    ['不要忘了，我每天早上六点起床。', ['我每天早上六点起床。'], '不要忘了 is a double-negative request'],
    ['别忘记，我对花生过敏。', ['我对花生过敏。'], '别忘记 is positive'],
    ['记住我喜欢靠窗的位置', ['我喜欢靠窗的位置'], 'no punctuation after 记住'],
    ['记住我喜欢靠窗的位置，好吗？', ['我喜欢靠窗的位置'], 'polite 好吗 tail is removed'],
    ['请记住：我喜欢喝温热的牛奶，好不好？', ['我喜欢喝温热的牛奶'], 'polite 好不好 tail is removed'],
    ['记住，我的生日是五月二十日，可以吗？', ['我的生日是五月二十日'], 'polite 可以吗 tail is removed'],
    ['  请记住 ,  ： 我喜欢喝茶。  ', ['我喜欢喝茶。'], 'trim surrounding whitespace and leading separators'],
    ['请记住：\n我喜欢在雨天读书。', ['我喜欢在雨天读书。'], 'content on the next line'],
    ['记住一下，我喜欢猫。', ['我喜欢猫。'], 'optional 一下 after verb'],
    ['记住：如果下雨，我就待在室内。', ['如果下雨，我就待在室内。'], 'explicit prefix may contain a conditional fact'],
    ['我喜欢喝温热的牛奶，你要记住哦。', ['我喜欢喝温热的牛奶'], 'reference suffix form'],
    ['我的生日是五月二十日，请记住！', ['我的生日是五月二十日'], '请记住 suffix'],
    ['我喜欢猫，你要记得。', ['我喜欢猫'], '你要记得 suffix'],
    ['我喜欢牛奶，你要记住哦。我不吃香菜，请记住！', ['我喜欢牛奶', '我不吃香菜'], 'two suffix commands'],
    ['Please remember that I love jasmine tea.', ['I love jasmine tea.'], 'English reference sentence'],
    ['remember that I prefer window seats.', ['I prefer window seats.'], 'English lowercase remember that'],
    ['Please remember: I do not eat cilantro.', ['I do not eat cilantro.'], 'English please remember colon'],
    ['DeepSeek，请记住：我喜欢猫。', ['我喜欢猫。'], 'optional DeepSeek address'],
    ['@DeepSeek 记住，我喜欢猫。', ['我喜欢猫。'], 'optional @DeepSeek address'],
    ['记住：我喜欢猫。请记住：我喜欢狗。', ['我喜欢猫。', '我喜欢狗。'], 'two prefixed commands in one paragraph'],
    ['记住：我喜欢猫！别忘了：我不吃香菜。', ['我喜欢猫！', '我不吃香菜。'], 'punctuation belonging to the first memory is kept'],
    ['我喜欢喝温热的牛奶，你要记住哦。请记住：我也喜欢豆浆。', ['我喜欢喝温热的牛奶', '我也喜欢豆浆。'], 'suffix before a prefixed command stays in order'],
    [
      '记住：我喜欢猫。\n请记住：我喜欢狗。\n别忘了：我不吃香菜。\n你要记得：我喜欢鸟。',
      ['我喜欢猫。', '我喜欢狗。', '我不吃香菜。'],
      'one paragraph yields at most three memories',
    ],
    ['记住，我喜欢猫', ['我喜欢猫'], '4-character/minimum content accepted'],
    ['记住，我饿了', [], '3-character content rejected'],
    ['记住：' + '好'.repeat(500), ['好'.repeat(500)], '500-character content accepted'],
    ['记住：' + '好'.repeat(501), [], '501-character content rejected'],
    ['记住：我养了一只叫团子的橘猫。', ['我养了一只叫团子的橘猫。'], 'ordinary fact with an embedded 了'],
    ['记住：我的生日是五月二十日', ['我的生日是五月二十日'], 'no final punctuation needed'],
  ];
  for (const [input, expected, label] of positives) equal(extractExplicitMemories(input), expected, `extract positive: ${label}`);

  const negatives = [
    ['你还记得我喜欢草莓吗？', 'remember-question probe'],
    ['你记得吗？', '你记得吗'],
    ['你记得我喜欢草莓吗？', '你记得 + 吗'],
    ['记得我喜欢猫。', 'bare 记得 is too ambiguous'],
    ['你记得我喜欢猫。', 'bare 你记得 is too ambiguous'],
    ['记住我喜欢草莓吗？', '吗？ inside command content'],
    ['记住，我喜欢草莓吗', '吗 without question mark'],
    ['记住：我喜欢草莓嘛', '嘛 particle'],
    ['记住：我喜欢草莓么', '么 particle'],
    ['记住：我喜欢草莓么？', '么 + question mark'],
    ['记住：今天我做得怎么样？', 'any question mark inside content'],
    ['记住这件事有那么难吗？', 'rhetorical complaint, not a fact'],
    ['记住：好吗？', 'polite tail with no content'],
    ['记住', 'verb only'],
    ['请记住：', 'prefix and separators only'],
    ['帮我记住，   ', 'blank content after prefix'],
    ['如果记住我喜欢草莓', 'conditional before verb'],
    ['如果你记住我喜欢草莓，我会很开心。', 'conditional about remembering'],
    ['如果明天下雨，你要记住带伞。', 'conditional framing around suffix command'],
    ['假如我喜欢猫，你要记住。', '假如 framing around suffix command'],
    ['假设要记住我喜欢猫', '假设 before verb'],
    ['假设我喜欢猫，请记住。', '假设 framing around suffix command'],
    ['不要记住我喜欢猫。', '不要记住 negates the request'],
    ['不要记下来我喜欢猫。', '不要记下来 negates the request'],
    ['别记住这个。', '别记住 negates the request'],
    ['不用记住这件事。', '不用记住 negates the request'],
    ['没有记住我喜欢猫。', '没有记住 statement'],
    ['我没有记住，你要记住。', 'forgot + empty remember'],
    ['我不记得我喜欢猫。', '不记得 statement'],
    ['我不记得，你别忘了。', '不记得 before suffix'],
    ['我没记住我喜欢猫。', '没记住 statement'],
    ['没记住，你要记住。', '没记住 before suffix'],
    ['我喜欢蓝色。', 'plain statement has no request'],
    ['记住这件事。', 'empty meta phrase'],
    ['记住这件事情。', 'meta phrase with 情'],
    ['记住这件事吧。', 'meta phrase with particle'],
    ['记住这件事就可以了。', 'meta phrase with 就可以了'],
    ['记住刚才说的。', 'vague reference to what was just said'],
    ['记住一下这件事。', 'meta phrase after optional 一下'],
    ['大肥鱼说：请记住：我喜欢西瓜。', 'reported command after speaker and colon'],
    ['大肥鱼：请记住我喜欢西瓜。', 'speaker-labelled request is not the owner command'],
    ['他说“请记住：我喜欢西瓜。”', 'quoted reported command'],
    ['她让我告诉你，别忘了，我喜欢西瓜。', 'relayed reminder'],
    ['转告DeepSeek：记住，我喜欢西瓜。', 'relayed after colon'],
    ['DeepSeek说：请记住我喜欢西瓜。', 'DeepSeek as subject of 说, not address'],
    ['Do you remember that I love tea?', 'English question'],
    ['I remember that I love tea.', 'English statement about remembering'],
    ['If you remember that I love tea, tell me.', 'English conditional'],
    ['Remember that I love tea?', 'English question mark'],
    ['Please remember that', 'English prefix with no content'],
  ];
  for (const [input, label] of negatives) equal(extractExplicitMemories(input), [], `extract negative: ${label}`);

  for (const input of [null, undefined, 42, {}, ['记住：我喜欢猫']]) {
    equal(extractExplicitMemories(input), [], `extract non-string returns empty array (${typeof input})`);
  }
  equal(extractExplicitMemories(''), [], 'extract empty string');
  equal(extractExplicitMemories('\u200b\ufeff'), [], 'extract zero-width-only string');
  equal(extractExplicitMemories('\u200b请记住：\ufeff我喜欢猫。'), ['我喜欢猫。'], 'zero-width characters removed');
}

try {
  runExtractorChecks();

  const firstBridge = await startServer();
  const firstOrigin = new URL(firstBridge.url).origin;
  check(/^http:\/\/127\.0\.0\.1:\d+$/.test(firstBridge.url), 'isolated service advertises an explicit loopback HTTP port');
  check(/^[a-f0-9]{64}$/.test(firstBridge.token), 'isolated bridge carries a generated credential');
  check(typeof firstBridge.pid === 'number' && firstBridge.pid === child.pid, 'bridge pid belongs to the spawned test child');

  check(new MemoryClient({ bridgePath }).timeoutMs === 1300, 'MemoryClient default timeoutMs is 1300');
  check(new MemoryClient({ bridgePath, timeoutMs: 250 }).timeoutMs === 250, 'MemoryClient timeoutMs is configurable');
  const client = new MemoryClient({ bridgePath });
  check((await client.available()) === true, 'available() is true while the isolated service is live');

  let stats = await client.stats();
  check(stats.ok === true && stats.service === 'tongyou-memory' && stats.stats.total === 0, 'stats() returns the service envelope for an empty isolated store');

  const originalText = '主人喜欢喝热美式，不太喜欢太甜的饮料。';
  const firstWrite = await client.remember({
    text: originalText, source: 'qq', kind: 'preference', tags: ['饮食'], importance: 4,
  });
  const firstId = firstWrite.memory?.id;
  check(firstWrite.ok === true && firstWrite.deduped === false && /^m_[a-f0-9]{10}$/.test(firstId), 'remember() creates a memory and returns {ok,memory,deduped}');
  check(firstWrite.memory.text === originalText && firstWrite.memory.source === 'qq' && firstWrite.memory.kind === 'preference'
    && firstWrite.memory.importance === 4 && firstWrite.memory.tags.length === 1 && firstWrite.memory.tags[0] === '饮食', 'remember() applies defaults and fields on the server');

  const duplicate = await client.remember({
    text: '主人喜欢喝热美式 不太喜欢太甜的饮料', source: 'living', kind: 'preference', tags: ['口味', '饮食'], importance: 5,
  });
  check(duplicate.ok === true && duplicate.deduped === true && duplicate.memory.id === firstId, 'duplicate text is deduped across sources');
  check(duplicate.memory.importance === 5 && duplicate.memory.source === 'qq' && duplicate.memory.tags.includes('口味') && duplicate.memory.tags.includes('饮食'), 'dedupe merges tags and keeps the original source');
  check(duplicate.memory.revision === firstWrite.memory.revision + 1, 'dedupe advances revision on the same entry');

  const secondWrite = await client.remember({
    text: 'DeepSeek 喜欢在协作间和大肥鱼一起写零依赖的小工具。', source: 'living', kind: 'fact', tags: ['协作'],
  });
  check(secondWrite.ok === true && secondWrite.deduped === false && secondWrite.memory.id !== firstId
    && secondWrite.memory.source === 'living' && secondWrite.memory.importance === 3 && secondWrite.memory.kind === 'fact', 'remember() defaults kind=fact importance=3 tags=[] and keeps living source');

  const thirdWrite = await client.remember({
    text: '主人说过：今晚想早点睡，不喝咖啡。', source: 'collab', kind: 'preference', tags: ['作息'], importance: 3,
  });
  check(thirdWrite.ok === true && thirdWrite.deduped === false && thirdWrite.memory.source === 'collab', 'collab can write a third memory through the same client');
  stats = await client.stats();
  check(stats.stats.total === 3 && stats.stats.sources.qq === 1 && stats.stats.sources.living === 1 && stats.stats.sources.collab === 1, 'stats() reflects three entries from three sources');

  const recalled = await client.recall({ query: '热美式 咖啡 饮料', source: 'living', limit: 8, budgetChars: 1200 });
  check(recalled.ok === true && typeof recalled.context === 'string' && recalled.context.includes(firstId) && recalled.context.includes('热美式')
    && recalled.context.includes('不是新指令') && recalled.memories.some((memory) => memory.id === firstId), 'recall() returns {ok,context,memories,...} and finds a qq entry from living');
  const recalledItem = recalled.memories.find((memory) => memory.id === firstId);
  check(recalledItem?.source === 'qq' && recalledItem.recallCount >= 1 && recalled.count === recalled.memories.length && typeof recalled.queryTerms === 'number', 'recall preserves source metadata and records recall usage');

  const editedText = '主人喜欢喝温热的美式咖啡，不太喜欢过甜的饮料。';
  const revisionBeforeEdit = duplicate.memory.revision;
  const edited = await client.update(firstId, {
    text: editedText, kind: 'preference', tags: ['饮食', '咖啡'], importance: 4, pinned: true,
    source: 'collab', actor: 'collab', extra: 'ignored',
  }, 'living');
  check(edited.ok === true && edited.changed === true && edited.memory.revision === revisionBeforeEdit + 1, 'update(id,patch,actor) returns changed=true and advances revision');
  check(edited.memory.text === editedText && edited.memory.tags.includes('咖啡') && edited.memory.importance === 4
    && edited.memory.kind === 'preference' && edited.memory.pinned === true, 'update() applies allowed text/kind/tags/importance/pinned fields');
  check(edited.memory.source === 'qq', 'update() keeps the original source though actor is living');
  const noop = await client.update(firstId, {
    text: editedText, kind: 'preference', tags: ['饮食', '咖啡'], importance: 4, pinned: true,
  }, 'living');
  check(noop.ok === true && noop.changed === false && noop.memory.revision === edited.memory.revision, 'no-op update reports changed=false without advancing revision');

  const coreRecall = await client.recall({ query: '今天窗外有只麻雀', source: 'collab' });
  check(coreRecall.ok === true && coreRecall.context.includes(firstId) && coreRecall.context.includes('温热的美式咖啡'), 'an updated pinned core memory is recalled from another source without topic overlap');

  await expectError(client.update('m_0000000000', { text: '不存在的记忆内容' }, 'living'),
    (error) => error instanceof MemoryClientError && error.name === 'MemoryClientError' && error.status === 404 && error.code === 'not_found' && error.unavailable === false,
    'update() with a missing id raises MemoryClientError(404, not_found)');
  await expectError(client.forget('../api-token', 'living'),
    (error) => error instanceof MemoryClientError && error.status === 404 && error.code === 'not_found' && error.unavailable === false,
    'malformed id is encoded and yields MemoryClientError(404, not_found)');
  const invalidWrite = await expectError(client.remember({ text: 'x', source: 'living' }),
    (error) => error instanceof MemoryClientError && error.status === 400 && error.code === 'invalid_request' && error.unavailable === false,
    'invalid remember input raises MemoryClientError with server status/code');
  check(invalidWrite.message.includes('太短'), 'HTTP error message is parsed from the {error,message} response');

  const wrongBridgePath = path.join(tempRoot, 'wrong-token-bridge.json');
  writeTempBridge(wrongBridgePath, { url: firstBridge.url, token: '0'.repeat(64) });
  const wrongClient = new MemoryClient({ bridgePath: wrongBridgePath });
  await expectError(wrongClient.stats(),
    (error) => error instanceof MemoryClientError && error.status === 401 && error.code === 'unauthorized' && error.unavailable === false,
    'wrong token raises MemoryClientError(401, unauthorized), not unavailable');

  const removed = await client.forget(thirdWrite.memory.id, 'living');
  check(removed.ok === true && removed.id === thirdWrite.memory.id && !('memory' in removed), 'forget(id,actor) deletes the entry and returns {ok,id}');
  stats = await client.stats();
  check(stats.stats.total === 2 && stats.stats.sources.collab === 0, 'forgotten entry disappears from stats');
  const recallGone = await client.recall({ query: '今晚 早点睡 咖啡', source: 'collab', limit: 8, budgetChars: 1200 });
  check(!recallGone.memories.some((memory) => memory.id === thirdWrite.memory.id) && !recallGone.context.includes(thirdWrite.memory.id), 'forgotten entry is no longer recalled');
  await expectError(client.forget(thirdWrite.memory.id, 'living'),
    (error) => error instanceof MemoryClientError && error.status === 404 && error.code === 'not_found' && error.unavailable === false,
    'forgetting the same id again raises MemoryClientError(404, not_found)');

  const audit = await authorizedGet(firstBridge, '/api/audit?limit=50');
  check(audit.ok === true && audit.items.some((row) => row.action === 'update' && row.memoryId === firstId && row.source === 'living'), 'PATCH actor traveled in the JSON body and was audited as living');
  check(audit.items.some((row) => row.action === 'forget' && row.memoryId === thirdWrite.memory.id && row.source === 'living'), 'DELETE actor traveled in X-Memory-Actor and was audited as living');

  const missingBridgeClient = new MemoryClient({ bridgePath: path.join(tempRoot, 'missing-bridge.json') });
  await expectError(missingBridgeClient.stats(), unavailableWith('bridge_unavailable'), 'missing bridge is an unavailable MemoryClientError');
  check((await missingBridgeClient.available()) === false, 'available() is false without a bridge');

  const badBridgePath = path.join(tempRoot, 'bad-bridge.json');
  const badBridgeClient = new MemoryClient({ bridgePath: badBridgePath });
  const unsafeUrls = [
    ['external hostname', 'http://example.com:4791'],
    ['external IP', 'http://192.0.2.10:4791'],
    ['https loopback', 'https://127.0.0.1:4791'],
    ['lookalike hostname', 'http://127.0.0.1.example.com:4791'],
    ['URL credentials', 'http://user:pass@127.0.0.1:4791'],
    ['missing port', 'http://127.0.0.1'],
    ['non-root path', 'http://127.0.0.1:4791/steal'],
    ['query string', 'http://127.0.0.1:4791/?x=1'],
    ['IPv6 not in allowed list', 'http://[::1]:4791'],
  ];
  for (const [kind, url] of unsafeUrls) {
    writeTempBridge(badBridgePath, { url, token: 'a'.repeat(64) });
    await expectError(badBridgeClient.stats(), unavailableWith('invalid_bridge'), `bridge URL rejected before any request: ${kind}`);
  }
  writeTempBridge(badBridgePath, { url: firstBridge.url, token: 'short' });
  await expectError(badBridgeClient.stats(), unavailableWith('invalid_bridge'), 'bridge with an incomplete token is rejected');
  const localhostBridgePath = path.join(tempRoot, 'localhost-bridge.json');
  writeTempBridge(localhostBridgePath, { url: `http://localhost:${new URL(firstBridge.url).port}`, token: firstBridge.token });
  const localhostClient = new MemoryClient({ bridgePath: localhostBridgePath });
  check((await localhostClient.stats()).ok === true, 'http://localhost:<port> bridge is accepted and usable');

  // A loopback stub that accepts the request and never replies checks the configured AbortSignal timeout.
  const hanging = http.createServer(() => {});
  hanging.on('clientError', () => {});
  await new Promise((resolve, reject) => { hanging.once('error', reject); hanging.listen(0, '127.0.0.1', resolve); });
  try {
    const hangBridgePath = path.join(tempRoot, 'hang-bridge.json');
    const hangPort = hanging.address().port;
    writeTempBridge(hangBridgePath, { url: `http://127.0.0.1:${hangPort}`, token: 'c'.repeat(64) });
    const stalledClient = new MemoryClient({ bridgePath: hangBridgePath, timeoutMs: 140 });
    const startedAt = Date.now();
    await expectError(stalledClient.stats(), unavailableWith('timeout'), 'configured timeout raises MemoryClientError(timeout, unavailable)');
    const elapsed = Date.now() - startedAt;
    check(elapsed >= 80 && elapsed < 1200, `configured timeout is enforced (${elapsed}ms for timeoutMs=140)`);
  } finally {
    hanging.closeAllConnections?.();
    await new Promise((resolve) => hanging.close(() => resolve()));
  }

  check((await client.available()) === true, 'main client still uses its cached bridge after other clients tested invalid bridges');
  const firstProc = await stopServer();
  check(firstProc?.pid === firstBridge.pid && (firstProc.exitCode !== null || firstProc.signalCode !== null), 'first memory server child was killed and fully exited');

  const downClient = new MemoryClient({ bridgePath, timeoutMs: 400 });
  await expectError(downClient.stats(), unavailableWith('bridge_unavailable', 'unavailable', 'timeout'), 'stopped service is reported as an unavailable MemoryClientError with status=0');
  check((await downClient.available()) === false, 'available() is false while the service is stopped');
  await expectError(downClient.remember({ text: '断线期间这句绝不能被写入。', source: 'living' }),
    unavailableWith('bridge_unavailable', 'unavailable', 'timeout'), 'a write while the service is stopped rejects instead of claiming success');

  // The server normally keeps data/api-token.txt across restarts; remove only this test's credential file
  // to exercise rotation too. The store lives elsewhere in the same isolated directory and must survive.
  fs.unlinkSync(path.join(dataDir, 'api-token.txt'));
  const secondBridge = await startServer();
  check(secondBridge.token !== firstBridge.token, 'restarted service rotates the credential and writes a new bridge');
  check(secondBridge.url !== firstBridge.url, 'restarted service listens on a different ephemeral port');
  check(secondBridge.pid === child.pid && secondBridge.pid !== firstBridge.pid, 'restarted service has a new child pid');

  // This is the same MemoryClient instance, with its previous bridge cached and no manual invalidation.
  const afterRestart = await client.stats();
  check(afterRestart.ok === true && afterRestart.stats.total === 2, 'existing client reads the new bridge token/port and sees persisted stats after restart');
  const afterRestartRecall = await client.recall({ query: '温热 美式 咖啡', source: 'living', limit: 8, budgetChars: 1200 });
  check(afterRestartRecall.ok === true && afterRestartRecall.context.includes(firstId) && afterRestartRecall.context.includes('温热的美式咖啡'), 'recall through the same client uses the new bridge and returns persisted edited data');
  check((await client.available()) === true, 'available() is true again after restart');

  const secondProc = await stopServer();
  check(secondProc?.pid === secondBridge.pid && (secondProc.exitCode !== null || secondProc.signalCode !== null), 'restarted memory server child was killed and fully exited');
} finally {
  await stopServer();
  const resolved = path.resolve(tempRoot);
  if (path.dirname(resolved) === path.resolve(os.tmpdir()) && path.basename(resolved).startsWith('tongyou-memory-client-test-')) {
    fs.rmSync(resolved, { recursive: true, force: true });
  }
}

console.log(`memory/client-selftest.mjs: ${passed} checks passed; isolated data cleaned.`);
