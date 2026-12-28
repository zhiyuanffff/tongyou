/**
 * 千问（阿里云百炼 DashScope，OpenAI 兼容模式）的直连客户端。
 * 凭据可以来自环境变量 TONGYOU_QWEN_API_KEY，也可以来自本机凭据文件（TONGYOU_QWEN_CREDENTIALS
 * 或 ~/.dsh/.credentials.yaml）里的 QWEN_API_KEY；只放在请求头里，不打印、不落盘、不交给其它模型。
 * 纯文本默认用 qwen-plus；想用更强/可识图的模型可设 TONGYOU_QWEN_MODEL=qwen3.7-plus。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const QWEN_API_URL = process.env.TONGYOU_QWEN_API_URL
  || 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
export const QWEN_DEFAULT_MODEL = process.env.TONGYOU_QWEN_MODEL || 'qwen-plus';
export const QWEN_STRONG_MODEL = process.env.TONGYOU_QWEN_STRONG_MODEL || 'qwen3.7-plus';

const CREDENTIAL_PATHS = [
  process.env.TONGYOU_QWEN_CREDENTIALS,
  path.join(os.homedir(), '.dsh', '.credentials.yaml'),
].filter(Boolean);

/** 读取凭据，失败时给出不含秘密的提示。 */
export function loadQwenKey() {
  const envKey = process.env.TONGYOU_QWEN_API_KEY?.trim();
  if (envKey && envKey.length >= 20) return envKey;
  const file = CREDENTIAL_PATHS.find((candidate) => {
    try { return fs.existsSync(candidate); } catch { return false; }
  });
  if (!file) throw new Error('找不到千问凭据：请设置 TONGYOU_QWEN_API_KEY，或提供 TONGYOU_QWEN_CREDENTIALS / ~/.dsh/.credentials.yaml');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); }
  catch { throw new Error('读不到千问凭据文件，请检查 TONGYOU_QWEN_CREDENTIALS'); }
  const match = text.match(/\bQWEN_API_KEY\s*:\s*["']?([^\s"',}]+)/);
  const key = match?.[1]?.trim();
  if (!key || key.length < 20) throw new Error('凭据里没有可用的 QWEN_API_KEY');
  return key;
}

function redact(text, key) {
  let safe = String(text || '');
  if (key) safe = safe.split(key).join('[redacted]');
  return safe
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [redacted]')
    .replace(/sk-[A-Za-z0-9._-]{8,}/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
}

function textOfContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('');
  }
  return '';
}

export function qwenUsageLine(result) {
  const u = result?.usage || {};
  const total = u.total_tokens ?? ((u.prompt_tokens || 0) + (u.completion_tokens || 0));
  const parts = [`${result?.model || 'qwen'}`];
  if (total) parts.push(`${total} tokens`);
  if (result?.finishReason) parts.push(result.finishReason);
  return parts.join(' / ');
}

/**
 * 发一轮 OpenAI 兼容格式的 chat/completions 请求。
 * @param {Array<{role:string,content:string}>} messages
 * @returns {Promise<{text:string,model:string,finishReason:string,usage:object}>}
 */
export async function callQwen(messages, {
  model = QWEN_DEFAULT_MODEL,
  temperature = 0.75,
  maxTokens = 1400,
  timeoutMs = 120_000,
} = {}) {
  if (!Array.isArray(messages) || !messages.length) throw new Error('千问请求缺少对话内容');
  const key = loadQwenKey();
  let response;
  try {
    response = await fetch(QWEN_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
        stream: false,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const reason = error?.name === 'TimeoutError' ? '请求超时' : (error?.cause?.code || error?.name || '网络错误');
    const wrapped = new Error(`连不上千问接口：${reason}`);
    wrapped.transient = true;
    throw wrapped;
  }
  const raw = await response.text();
  let data = null;
  try { data = JSON.parse(raw); } catch { /* handled below */ }
  if (!response.ok || data?.error) {
    const detail = data?.error?.message || data?.message || raw.slice(0, 300) || '空响应';
    const error = new Error(`千问接口 HTTP ${response.status}：${redact(detail, key)}`);
    error.status = response.status;
    error.transient = response.status >= 500 || response.status === 429;
    throw error;
  }
  const choice = data?.choices?.[0];
  const text = textOfContent(choice?.message?.content)
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim();
  if (!text) {
    const reason = choice?.finish_reason ? `（finish_reason=${choice.finish_reason}）` : '';
    throw new Error(`千问这轮没有返回可展示的正文${reason}`);
  }
  return {
    text: text.slice(0, 16_000),
    model: data?.model || model,
    finishReason: choice?.finish_reason || '',
    usage: data?.usage || {},
  };
}
