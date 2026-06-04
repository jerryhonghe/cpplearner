import { describe, it, expect } from 'vitest';
import { parseSSE, extractDelta } from '../../sse';

describe('parseSSE', () => {
  it('提取完整 data 行,保留不完整的尾行到 rest', () => {
    const r = parseSSE('data: a\ndata: b\ndata: par', '');
    expect(r.events).toEqual(['a', 'b']);
    expect(r.rest).toBe('data: par');
  });

  it('跨 chunk 拼接 buffer', () => {
    const r1 = parseSSE('data: hel', '');
    expect(r1.events).toEqual([]);
    const r2 = parseSSE('lo\n', r1.rest);
    expect(r2.events).toEqual(['hello']);
  });
});

describe('extractDelta', () => {
  it('openai 增量', () => {
    expect(extractDelta('openai', JSON.stringify({ choices: [{ delta: { content: 'Hi' } }] }))).toBe('Hi');
  });

  it('[DONE] 返回 null', () => {
    expect(extractDelta('openai', '[DONE]')).toBeNull();
  });

  it('非法 JSON 返回 null', () => {
    expect(extractDelta('openai', '{oops')).toBeNull();
  });

  it('claude content_block_delta 增量', () => {
    const data = JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Yo' } });
    expect(extractDelta('claude', data)).toBe('Yo');
  });

  it('claude 非文本事件返回 null', () => {
    const data = JSON.stringify({ type: 'message_start' });
    expect(extractDelta('claude', data)).toBeNull();
  });
});
