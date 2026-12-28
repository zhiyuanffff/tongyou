#!/usr/bin/env node
/**
 * Friendly one-click launcher: reuse a live room, or start the local server
 * in the background and open its page in the default browser.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.TONGYOU_PORT || 4788);
const URL = `http://127.0.0.1:${PORT}/`;
const DATA_DIR = path.resolve(process.env.TONGYOU_DATA_DIR || path.join(ROOT, 'data'));
const LOG_DIR = path.join(DATA_DIR, 'logs');
const MEMORY_PORT = Number(process.env.TONGYOU_MEMORY_PORT || 4791);
const MEMORY_URL = `http://127.0.0.1:${MEMORY_PORT}`;
const MEMORY_DATA_DIR = path.join(DATA_DIR, 'memory');
const MEMORY_BRIDGE_PATH = path.join(DATA_DIR, 'memory-bridge.json');
const SHOULD_OPEN = !process.argv.includes('--no-open') && process.env.TONGYOU_NO_OPEN !== '1';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function health() {
  try {
    const response = await fetch(`${URL}api/health`, { signal: AbortSignal.timeout(1200) });
    if (!response.ok) return null;
    const body = await response.json();
    return body?.ok ? body : null;
  } catch { return null; }
}

async function memoryHealth() {
  try {
    const response = await fetch(`${MEMORY_URL}/health`, { signal: AbortSignal.timeout(1200) });
    if (!response.ok) return null;
    const body = await response.json();
    return body?.ok && body?.service === 'tongyou-memory' ? body : null;
  } catch { return null; }
}

/**
 * The memory notebook is a separate, fail-isolated loopback service. A broken
 * notebook must never prevent the living room itself from lighting up.
 */
async function ensureMemory() {
  if (await memoryHealth()) return { ready: true, reused: true, note: '' };
  const outFile = path.join(LOG_DIR, 'memory.out.log');
  const errFile = path.join(LOG_DIR, 'memory.err.log');
  const outFd = fs.openSync(outFile, 'a');
  const errFd = fs.openSync(errFile, 'a');
  let child;
  let childExited = false;
  let exitNote = '';
  try {
    child = spawn(process.execPath, [path.join(ROOT, 'memory', 'server.mjs')], {
      cwd: ROOT,
      env: {
        ...process.env,
        TONGYOU_MEMORY_PORT: String(MEMORY_PORT),
        TONGYOU_MEMORY_DATA_DIR: MEMORY_DATA_DIR,
        TONGYOU_MEMORY_BRIDGE_PATH: MEMORY_BRIDGE_PATH,
      },
      detached: true, windowsHide: true, stdio: ['ignore', outFd, errFd],
    });
    child.on('exit', (code, signal) => { childExited = true; exitNote = `code=${code} signal=${signal ?? '-'}`; });
    child.on('error', (error) => { childExited = true; exitNote = error.message; });
    child.unref();
  } finally {
    fs.closeSync(outFd);
    fs.closeSync(errFd);
  }
  for (let attempt = 0; attempt < 50 && !childExited; attempt += 1) {
    await sleep(160);
    if (await memoryHealth()) return { ready: true, reused: false, note: '' };
  }
  let detail = childExited ? `服务进程已退出（${exitNote}）。` : '服务进程没有在 8 秒内回应。';
  try {
    const tail = fs.readFileSync(errFile, 'utf8').trim().slice(-500);
    if (tail) detail += `最近错误：${tail}`;
  } catch { /* best effort */ }
  return { ready: false, reused: false, note: detail };
}

function printMemoryStatus(status) {
  if (status.ready) console.log(`共享记忆本已经亮着：${MEMORY_URL}/`);
  else console.warn(`共享记忆本暂时没能启动：${status.note} 客厅仍可照常聊天，居民不会谎称已经记住。`);
}

function openBrowser() {
  if (!SHOULD_OPEN) return;
  try {
    const child = spawn('cmd.exe', ['/d', '/c', 'start', '""', URL], {
      detached: true, stdio: 'ignore', windowsHide: true,
    });
    child.on('error', () => {});
    child.unref();
  } catch { /* the URL is also printed below */ }
}

fs.mkdirSync(LOG_DIR, { recursive: true });
const memoryStatus = await ensureMemory();
let existing = await health();
if (existing) {
  console.log(`同游已经亮着：${URL}`);
  printMemoryStatus(memoryStatus);
  openBrowser();
  process.exit(0);
}

const outFd = fs.openSync(path.join(LOG_DIR, 'launcher.out.log'), 'a');
const errFd = fs.openSync(path.join(LOG_DIR, 'launcher.err.log'), 'a');
let child;
let childExited = false;
let exitNote = '';
try {
  child = spawn(process.execPath, [path.join(ROOT, 'server.mjs')], {
    cwd: ROOT,
    env: { ...process.env, TONGYOU_PORT: String(PORT), TONGYOU_DATA_DIR: DATA_DIR },
    detached: true, windowsHide: true, stdio: ['ignore', outFd, errFd],
  });
  child.on('exit', (code, signal) => { childExited = true; exitNote = `code=${code} signal=${signal ?? '-'}`; });
  child.unref();
} finally {
  fs.closeSync(outFd);
  fs.closeSync(errFd);
}

let ready = null;
for (let attempt = 0; attempt < 60 && !childExited; attempt += 1) {
  await sleep(200);
  ready = await health();
  if (ready) break;
}

if (ready) {
  console.log(`同游已经亮灯：${URL}`);
  printMemoryStatus(memoryStatus);
  console.log(`服务在后台运行；要熄灯时双击 ${path.join(ROOT, 'stop-room.cmd')}。`);
  openBrowser();
  process.exit(0);
}

console.error('同游没能启动。');
if (childExited) console.error(`服务进程已退出（${exitNote}）。`);
else console.error('服务进程没有在 12 秒内回应。');
try {
  const errTail = fs.readFileSync(path.join(LOG_DIR, 'launcher.err.log'), 'utf8').trim().slice(-1400);
  const outTail = fs.readFileSync(path.join(LOG_DIR, 'launcher.out.log'), 'utf8').trim().slice(-700);
  if (errTail || outTail) console.error(`最近的启动日志：\n${errTail || outTail}`);
} catch { /* best effort */ }
process.exit(1);
