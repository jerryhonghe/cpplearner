import { describe, it, expect } from 'vitest';
import { buildRequest, streamCompletion, messageForStatus, LlmError } from '../../llmClient';
import { ChatMessage, ExplainConfig } from '../../types';

const messages: ChatMessage[] = [
  { role: 'system', content: 'sys' },
  { role: 'user', content: 'hi' },
];

function cfg(over: Partial<ExplainConfig> = {}): ExplainConfig {
  return { provider: 'openai', apiKey: 'k', baseURL: 'https://api.test/v1', model: 'm', explainLanguage: 'zh', ...over };
}

describe('buildRequest', () => {
  it('openai 用 /chat/completions + Bearer + stream', () => {
    const { url, init } = buildRequest(messages, cfg());
    expect(url).toBe('https://api.test/v1/chat/completions');
    expect((init.headers as any).authorization).toBe('Bearer k');
    const body = JSON.parse(init.body as string);
    expect(body.stream).toBe(true);
    expect(body.messages).toHaveLength(2);
  });

  it('claude 用 /v1/messages + x-api-key,system 单独抽出', () => {
    const { url, init } = buildRequest(messages, cfg({ provider: 'claude', baseURL: 'https://api.anthropic.com' }));
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect((init.headers as any)['x-api-key']).toBe('k');
    const body = JSON.parse(init.body as string);
    expect(body.system).toBe('sys');
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].role).toBe('user');
  });
});

describe('messageForStatus', () => {
  it('401 提示 key 问题', () => expect(messageForStatus(401, '')).toContain('key'));
  it('429 提示频繁/额度', () => expect(messageForStatus(429, '')).toContain('重试'));
  it('500 提示服务不可用', () => expect(messageForStatus(500, '')).toContain('稍后'));
});

describe('streamCompletion', () => {
  function sseResponse(lines: string[]): Response {
    const body = lines.join('') ;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(body));
        controller.close();
      },
    });
    return new Response(stream, { status: 200 });
  }

  it('把 openai 流式增量拼接产出', async () => {
    const lines = [
      'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Hel' } }] }) + '\n',
      'data: ' + JSON.stringify({ choices: [{ delta: { content: 'lo' } }] }) + '\n',
      'data: [DONE]\n',
    ];
    const fetchFn = (async () => sseResponse(lines)) as unknown as typeof fetch;
    let out = '';
    for await (const d of streamCompletion({ messages, config: cfg(), fetchFn })) out += d;
    expect(out).toBe('Hello');
  });

  it('非 2xx 抛 LlmError', async () => {
    const fetchFn = (async () => new Response('bad', { status: 401 })) as unknown as typeof fetch;
    await expect(async () => {
      for await (const _ of streamCompletion({ messages, config: cfg(), fetchFn })) { /* drain */ }
    }).rejects.toBeInstanceOf(LlmError);
  });
});
