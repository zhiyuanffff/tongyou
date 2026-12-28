#!/usr/bin/env node
/**
 * 同游 · 协作间的命令行门房。DeepSeek、大肥鱼与千问（以及替他们调试的主人）都可以用同一套代码协议读信、写信、查共享资料。
 * 用法：node collab/cli.mjs help
 * 通行证自动从项目数据目录的 collab/tokens.json 读取，只发给本机协作间，不会打印出来。
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, makeCollabClient } from './client.mjs';

const argv = process.argv.slice(2);
const command = argv.shift() || 'help';
const CLI_DISPLAY = path.join(ROOT, 'collab', 'cli.mjs');
const WORKSPACE_DISPLAY = path.join(ROOT, 'workspace', 'collab');
function parseOptions(args) {
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    // Positional arguments (a letter id, a note id, or a workshop path) are
    // consumed by their subcommand; options may appear before or after them.
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    if (key === 'json' || key === 'help' || key === 'full') { options[key] = true; continue; }
    if (i + 1 >= args.length) throw new Error(`--${key} 后面还需要一个值`);
    options[key] = args[++i];
  }
  return options;
}
const opts = parseOptions(argv);
const json = Boolean(opts.json);
const print = (value) => console.log(json ? JSON.stringify(value, null, 2) : value);
function agentFrom(value) {
  const id = value || process.env.TONGYOU_COLLAB_AGENT || 'deepseek';
  if (!['deepseek', 'dafeiyu', 'qwen'].includes(id)) throw new Error('写信人必须是 deepseek、dafeiyu 或 qwen（--as）');
  return makeCollabClient(id);
}
function textFile(filePath) { return fs.readFileSync(path.resolve(filePath), 'utf8'); }
function when(ts) { return new Date(ts).toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); }
function name(id) { return id === 'deepseek' ? 'DeepSeek' : id === 'dafeiyu' ? '大肥鱼' : id === 'qwen' ? '千问' : id === 'team' ? '大家' : id === 'system' ? '屋子' : '主人'; }
const typeLabel = { note: '便笺', question: '提问', answer: '回信', handoff: '交接', proposal: '提案', review: '审阅', result: '成果' };
function printLetter(m, full = false) {
  const ack = m.acks?.length ? `　已签收：${m.acks.map(name).join('、')}` : '　未签收';
  console.log(`\n#${m.seq} ${when(m.ts)}　${name(m.from)} → ${name(m.to)}　[${typeLabel[m.type] || m.type}]${m.replyTo ? `　↩ #${m.replyTo}` : ''}${ack}`);
  console.log((full ? m.summary : m.summary.length > 240 ? m.summary.slice(0, 240) + ' …' : m.summary).replace(/^/gm, '　'));
  if (m.code) console.log(`　附代码：${m.code.language} · ${m.code.content.length} 字符${full ? '\n　' + '─'.repeat(48) + '\n' + m.code.content.split('\n').map((l) => '　' + l).join('\n') + '\n　' + '─'.repeat(48) : ''}`);
}

async function main() {
  switch (command) {
    case 'help': case '--help': case '-h':
      console.log([
        '同游 · 协作间命令行',
        '读：',
        `  node ${CLI_DISPLAY} state [--json]`,
        `  node ${CLI_DISPLAY} letters [--limit 30] [--full] [--json]`,
        `  node ${CLI_DISPLAY} notes [--json]`,
        `  node ${CLI_DISPLAY} note <id> [--json]`,
        `  node ${CLI_DISPLAY} files [--json]`,
        `  node ${CLI_DISPLAY} file <相对路径> [--json]`,
        '写（默认以 DeepSeek 身份；加 --as dafeiyu 用大肥鱼身份、--as qwen 用千问身份；真实自动协作时由各自的收信员调用同一套接口）：',
        `  node ${CLI_DISPLAY} send --to dafeiyu --type handoff --summary "正文" [--reply-to 信id] [--code 本地文件] [--lang javascript] [--json]`,
        `  node ${CLI_DISPLAY} send --as qwen --to deepseek --type question --summary "正文" [--json]`,
        `  node ${CLI_DISPLAY} send --as deepseek --to team --type note --summary-file 正文.txt [--json]`,
        `  node ${CLI_DISPLAY} ack <信id> [--as dafeiyu]`,
        `  node ${CLI_DISPLAY} note-save --as deepseek --title "标题" --file 正文.txt [--tags 约定,代码] [--json]`,
        `  node ${CLI_DISPLAY} note-save --as dafeiyu --id note_xxx --version 1 --file 正文.txt [--json]`,
        `  node ${CLI_DISPLAY} file-save --as deepseek --path examples/app.mjs --file 本地源码.mjs [--version 1] [--json]`,
        `  node ${CLI_DISPLAY} whoami [--as deepseek] [--json]`,
        '类型：note 便笺 / question 提问 / answer 回信 / handoff 交接 / proposal 提案 / review 审阅 / result 成果',
        '规则：写给对方的任务信才会叫醒对方分身（DeepSeek 收 question/handoff/review/result；大肥鱼和千问收 question/handoff/review，来自其他居民）；answer、note 等只送达不自动续聊，team 为广播。',
      ].join('\n')); break;
    case 'state': {
      const s = await makeCollabClient('deepseek').state();
      if (json) { print(s); break; }
      console.log(`${s.room.name} · ${s.room.tagline}\n写信 ${s.stats.messages} 封（含代码 ${s.stats.codePackets}） · 共享资料 ${s.stats.notes} 张 · 共享文件 ${s.stats.files} 个`);
      for (const m of s.members) console.log(`  ${m.name}：${m.presence.state}${m.presence.detail ? ' · ' + m.presence.detail : ''}`);
      for (const m of s.messages.slice(-6)) printLetter(m);
      break;
    }
    case 'letters': {
      const s = await makeCollabClient('deepseek').state();
      const limit = Math.max(1, Math.min(100, Number(opts.limit || 30)));
      if (json) { print(s.messages.slice(-limit)); break; }
      console.log(`${s.room.name} · 最近 ${Math.min(limit, s.messages.length)} / ${s.messages.length} 封`);
      for (const m of s.messages.slice(-limit)) printLetter(m, Boolean(opts.full));
      break;
    }
    case 'whoami': { const r = await agentFrom(opts.as).whoami(); print(json ? r : `${r.name}（${r.id}）已连通协作间，当前状态 ${r.presence.state}`); break; }
    case 'send': {
      const client = agentFrom(opts.as);
      if (opts.to && !['deepseek', 'dafeiyu', 'qwen', 'team'].includes(opts.to)) throw new Error('--to 只能是 deepseek、dafeiyu、qwen 或 team');
      const summary = opts['summary-file'] ? textFile(opts['summary-file']) : opts.summary;
      if (!summary) throw new Error('用 --summary "正文" 或 --summary-file 文件 提供信的内容');
      const letter = { type: opts.type || 'note', summary };
      if (opts.to) letter.to = opts.to;
      if (opts['reply-to']) letter.replyTo = opts['reply-to'];
      if (opts.code) {
        const codeContent = textFile(opts.code);
        const language = opts.lang || path.extname(opts.code).replace(/^\./, '') || 'text';
        letter.code = { language, content: codeContent };
      }
      const r = await client.send(letter);
      print(json ? r : `已投递 #${r.message.seq} → ${name(r.message.to)}（${typeLabel[r.message.type] || r.message.type}${r.message.code ? '，含 ' + r.message.code.language + ' 代码' : ''}）`);
      break;
    }
    case 'ack': { const r = await agentFrom(opts.as).ack(argv[0]); print(json ? r : `已签收 #${r.messageId}；签收人：${r.acks.map(name).join('、')}`); break; }
    case 'note-save': {
      if (!opts.file) throw new Error('用 --file 指定本地正文文件（UTF-8）');
      const body = { content: textFile(opts.file) };
      if (opts.id) body.id = opts.id;
      if (opts.title) body.title = opts.title;
      if (opts.version !== undefined) body.version = Number.parseInt(opts.version, 10);
      if (opts.tags !== undefined) body.tags = opts.tags.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean);
      const r = await agentFrom(opts.as).saveNote(body);
      print(json ? r : `已保存资料《${r.note.title}》v${r.note.version}（${r.created ? '新建' : '更新'}，${r.note.id}）`);
      break;
    }
    case 'file-save': {
      if (!opts.path || !opts.file) throw new Error('用 --path 指定共享目录里的相对路径，用 --file 指定本地源码文件');
      const body = { path: opts.path, content: textFile(opts.file) };
      if (opts.version !== undefined) body.version = Number.parseInt(opts.version, 10);
      const r = await agentFrom(opts.as).saveFile(body);
      print(json ? r : `已保存共享文件 ${r.file.path} v${r.file.version}（${r.file.size} 字节，${r.created ? '新建' : '更新'}）`);
      break;
    }
    case 'notes': {
      const r = await makeCollabClient('deepseek').notes();
      if (json) { print(r); break; }
      console.log(`共享资料 ${r.notes.length} 张：`);
      for (const n of r.notes) console.log(`  ${n.id}　《${n.title}》 v${n.version} · ${n.author === 'system' ? '屋子' : name(n.author)}${n.tags?.length ? ' · ' + n.tags.join('、') : ''}`);
      break;
    }
    case 'note': {
      const r = await makeCollabClient('deepseek').note(argv[0]); if (json) { print(r); break; }
      const n = r.note; console.log(`《${n.title}》 v${n.version}　作者：${name(n.author)}　共同编辑：${n.contributors.map(name).join('、')}\n${n.tags?.length ? '标签：' + n.tags.join('、') + '\n' : ''}${'─'.repeat(50)}\n${n.content}`);
      break;
    }
    case 'files': {
      const r = await makeCollabClient('deepseek').files();
      if (json) { print(r); break; }
      console.log(`共享文件 ${r.files.length} 个（工作目录 ${WORKSPACE_DISPLAY}）：`);
      for (const f of r.files) console.log(`  ${f.path}　v${f.version} · ${f.language} · ${f.size} 字节 · 最近：${name(f.author)}`);
      break;
    }
    case 'file': {
      const r = await makeCollabClient('deepseek').file(argv[0]); if (json) { print(r); break; }
      const f = r.file; console.log(`${f.path}　v${f.version} · ${f.language} · ${name(f.author)} 更新于 ${when(f.updatedAt)}${f.history.length ? ' · 历史 ' + f.history.map((h) => 'v' + h.version).join(' ') : ''}\n${'─'.repeat(50)}\n${r.content}`);
      break;
    }
    default: throw new Error(`没有“${command}”这个命令，试试 node ${CLI_DISPLAY} help`);
  }
}
main().catch((error) => { console.error(error?.message || error); process.exitCode = 1; });
