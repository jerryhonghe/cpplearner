import { describe, it, expect } from 'vitest';
import { validateConfig, defaultModel, defaultBaseURL } from '../../config';

describe('validateConfig', () => {
  it('缺少 apiKey 时报错', () => {
    const r = validateConfig({ provider: 'openai' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('API key');
  });

  it('未知 provider 报错', () => {
    const r = validateConfig({ provider: 'foo', apiKey: 'k' });
    expect(r.ok).toBe(false);
  });

  it('openai 填默认 baseURL/model 并去掉末尾斜杠', () => {
    const r = validateConfig({ provider: 'openai', apiKey: 'k', baseURL: 'https://x.com/v1/' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.config.baseURL).toBe('https://x.com/v1');
      expect(r.config.model).toBe(defaultModel('openai'));
    }
  });

  it('compatible 缺 baseURL 报错', () => {
    const r = validateConfig({ provider: 'compatible', apiKey: 'k', model: 'm' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('baseURL');
  });

  it('explainLanguage 非法时回退 zh', () => {
    const r = validateConfig({ provider: 'openai', apiKey: 'k', explainLanguage: 'fr' });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.config.explainLanguage).toBe('zh');
  });

  it('defaultBaseURL 对 openai 返回官方地址', () => {
    expect(defaultBaseURL('openai')).toContain('openai.com');
  });
});
