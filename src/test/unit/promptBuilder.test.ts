import { describe, it, expect } from 'vitest';
import { buildExplainMessages, buildFollowupMessages, systemPrompt } from '../../promptBuilder';
import { CodeSelection, ExplainConfig } from '../../types';

const sel: CodeSelection = { code: 'int x = 1;', language: 'cpp', fileName: 'a.cpp', startLine: 5 };
const cfg: ExplainConfig = {
  provider: 'openai', apiKey: 'k', baseURL: 'https://x', model: 'm', explainLanguage: 'zh',
};

describe('promptBuilder', () => {
  it('systemPrompt 中文版强调按语法构造、不逐行', () => {
    const p = systemPrompt('zh');
    expect(p).toContain('语法构造');
    expect(p).toContain('不要逐行');
  });

  it('buildExplainMessages 返回 system + user,user 含代码与文件名', () => {
    const msgs = buildExplainMessages(sel, cfg);
    expect(msgs).toHaveLength(2);
    expect(msgs[0].role).toBe('system');
    expect(msgs[1].role).toBe('user');
    expect(msgs[1].content).toContain('int x = 1;');
    expect(msgs[1].content).toContain('a.cpp');
  });

  it('buildFollowupMessages 在原对话后追加 assistant + 新 user', () => {
    const msgs = buildFollowupMessages(sel, '之前的讲解', '为什么用 int?', cfg);
    expect(msgs).toHaveLength(4);
    expect(msgs[2]).toEqual({ role: 'assistant', content: '之前的讲解' });
    expect(msgs[3]).toEqual({ role: 'user', content: '为什么用 int?' });
  });
});
