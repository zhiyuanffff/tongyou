#!/usr/bin/env node
/** Stop only the TongYou room tree and memory service owned by this data directory. */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.TONGYOU_PORT || 4788);
const URL = `http://127.0.0.1:${PORT}/`;
const DATA_DIR = path.resolve(process.env.TONGYOU_DATA_DIR || path.join(ROOT, 'data'));
const PID_PATH = path.join(DATA_DIR, 'server.pid');
const BRIDGE_PATH = path.join(DATA_DIR, 'memory-bridge.json');
const MEMORY_PORT = Number(process.env.TONGYOU_MEMORY_PORT || 4791);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function alive() {
  try {
    const response = await fetch(`${URL}api/health`, { signal: AbortSignal.timeout(900) });
    return response.ok && Boolean((await response.json())?.ok);
  } catch { return false; }
}
function commandLineOf(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return '';
  try {
    // Force UTF-8 for redirected PowerShell output so paths with Chinese characters survive the trip.
    const script = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $p = Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}' -ErrorAction SilentlyContinue; if ($p) { $p.CommandLine }`;
    return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8', windowsHide: true, timeout: 5000,
    }).trim();
  } catch { return ''; }
}
function looksLikeOurServer(pid, commandLine) {
  // Windows quotes paths containing spaces, so allow a closing quote after server.mjs.
  if (!commandLine || !/(^|[\\/])server\.mjs["']?(?:\s|$)/i.test(commandLine)) return false;
  const normalized = commandLine.replaceAll('\\', '/').toLowerCase();
  const expected = path.join(ROOT, 'server.mjs').replaceAll('\\', '/').toLowerCase();
  if (normalized.includes(expected)) return true;
  // A server started manually as `node server.mjs` has a relative command line.
  return /node(?:\.exe)?["']?\s+(?:\.\/)?server\.mjs["']?(?:\s|$)/i.test(normalized);
}
function looksLikeOurMemory(pid, commandLine) {
  if (!commandLine) return false;
  const normalized = commandLine.replaceAll('\\', '/').toLowerCase();
  const expected = path.join(ROOT, 'memory', 'server.mjs').replaceAll('\\', '/').toLowerCase();
  return normalized.includes(expected);
}
async function memoryHealth(base) {
  try {
    const response = await fetch(`${base}/health`, { signal: AbortSignal.timeout(900) });
    if (!response.ok) return null;
    const body = await response.json();
    return body?.ok && body?.service === 'tongyou-memory' ? body : null;
  } catch { return null; }
}

async function stopRoom() {
  if (!fs.existsSync(PID_PATH)) {
    if (await alive()) {
      console.error('同游正在运行，但没有找到本房间的 PID 记录。请在启动它的窗口按 Ctrl+C，避免误关其它程序。');
      return 1;
    }
    console.log('同游现在没有运行，小屋已经熄灯。');
    return 0;
  }
  const pid = Number(fs.readFileSync(PID_PATH, 'utf8').trim());
  const commandLine = commandLineOf(pid);
  if (!commandLine) {
    try { fs.unlinkSync(PID_PATH); } catch { /* ignore */ }
    if (await alive()) {
      console.error(`PID ${pid} 已经不在了，但 ${URL} 仍有服务响应；没有贸然关闭其它进程。`);
      return 1;
    }
    console.log('同游现在没有运行，已清理过期的 PID 记录。');
    return 0;
  }
  if (!looksLikeOurServer(pid, commandLine)) {
    console.error(`PID ${pid} 属于另一个程序，为避免误关，停止操作已取消。`);
    return 1;
  }
  const result = spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 8000 });
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await sleep(120);
    if (!(await alive())) break;
  }
  if (await alive()) {
    console.error(`已经尝试关闭服务进程，但它仍在响应。请查看 ${path.join(DATA_DIR, 'logs')}。`);
    return 1;
  }
  try { if (Number(fs.readFileSync(PID_PATH, 'utf8').trim()) === pid) fs.unlinkSync(PID_PATH); } catch { /* ignore */ }
  console.log('同游已经熄灯，聊天记录仍然好好保存在小屋里。');
  return result.error ? 1 : 0;
}

async function stopMemory() {
  let bridge = null;
  try {
    if (fs.existsSync(BRIDGE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(BRIDGE_PATH, 'utf8'));
      if (parsed && Number.isInteger(parsed.pid) && typeof parsed.url === 'string' && /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(parsed.url)) bridge = parsed;
    }
  } catch { /* treat as missing or damaged below */ }
  if (!bridge) {
    if (await memoryHealth(`http://127.0.0.1:${MEMORY_PORT}`)) {
      console.error('共享记忆本正在运行，但没有找到可核验的本项目桥接记录；为避免误关其它程序，没有停止它。');
      return 1;
    }
    console.log('共享记忆本现在没有运行，记忆簿已经合上。');
    return 0;
  }
  const pid = bridge.pid;
  const commandLine = commandLineOf(pid);
  if (!commandLine) {
    try {
      const current = JSON.parse(fs.readFileSync(BRIDGE_PATH, 'utf8'));
      if (current.pid === pid) fs.unlinkSync(BRIDGE_PATH);
    } catch { /* ignore */ }
    if (await memoryHealth(bridge.url)) {
      console.error(`共享记忆本 PID ${pid} 已经不在了，但 ${bridge.url} 仍有服务响应；没有贸然关闭其它进程。`);
      return 1;
    }
    console.log('共享记忆本现在没有运行，已清理过期的桥接记录。');
    return 0;
  }
  if (!looksLikeOurMemory(pid, commandLine)) {
    console.error(`PID ${pid} 不是本项目核验过的记忆服务，为避免误关，停止操作已取消。`);
    return 1;
  }
  const result = spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 8000 });
  let up = true;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await sleep(100);
    up = Boolean(await memoryHealth(bridge.url));
    if (!up) break;
  }
  if (up) {
    console.error(`已经尝试关闭共享记忆本，但它仍在响应。请查看 ${path.join(DATA_DIR, 'logs')}。`);
    return 1;
  }
  try {
    const current = JSON.parse(fs.readFileSync(BRIDGE_PATH, 'utf8'));
    if (current.pid === pid) fs.unlinkSync(BRIDGE_PATH);
  } catch { /* ignore */ }
  console.log('共享记忆本已经合上；记住的重要事情仍保存在本机。');
  return result.error ? 1 : 0;
}

const roomCode = await stopRoom();
const memoryCode = await stopMemory();
process.exit(roomCode || memoryCode ? 1 : 0);
