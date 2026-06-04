import { ChatMessage, ExplainConfig } from './types';
import { parseSSE, extractDelta } from './sse';

export interface StreamOptions {
  messages: ChatMessage[];
  config: ExplainConfig;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
}

export function buildRequest(
  messages: ChatMessage[],
  config: ExplainConfig,
): { url: string; init: RequestInit } {
  if (config.provider === 'claude') {
    const system = messages.find((m) => m.role === 'system')?.content ?? '';
    const rest = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));
    return {
      url: `${config.baseURL}/v1/messages`,
      init: {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': config.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: 1024,
          system,
          messages: rest,
          stream: true,
        }),
      },
    };
  }
  // openai / compatible
  return {
    url: `${config.baseURL}/chat/completions`,
    init: {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({ model: config.model, messages, stream: true }),
    },
  };
}

export function messageForStatus(status: number, detail: string): string {
  if (status === 401 || status === 403) return 'API key 无效或没有权限,请检查配置里的 key。';
  if (status === 429) return '请求过于频繁或额度不足,请稍后重试。';
  if (status >= 500) return '模型服务暂时不可用,请稍后重试。';
  if (status === 0) return `网络错误:${detail}`;
  return `请求失败(${status}):${detail}`;
}

export class LlmError extends Error {
  constructor(public status: number, public detail: string) {
    super(messageForStatus(status, detail));
    this.name = 'LlmError';
  }
}

export async function* streamCompletion(opts: StreamOptions): AsyncIterable<string> {
  const fetchFn = opts.fetchFn ?? fetch;
  const { url, init } = buildRequest(opts.messages, opts.config);
  let res: Response;
  try {
    res = await fetchFn(url, { ...init, signal: opts.signal });
  } catch (e) {
    throw new LlmError(0, e instanceof Error ? e.message : String(e));
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new LlmError(res.status, detail);
  }
  if (!res.body) throw new LlmError(0, '响应没有 body');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    const { events, rest } = parseSSE(chunk, buffer);
    buffer = rest;
    for (const data of events) {
      const delta = extractDelta(opts.config.provider, data);
      if (delta) yield delta;
    }
  }
}
