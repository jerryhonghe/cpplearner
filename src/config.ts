import { ExplainConfig, ConfigResult, Provider } from './types';

const DEFAULT_BASE_URLS: Record<Provider, string> = {
  openai: 'https://api.openai.com/v1',
  claude: 'https://api.anthropic.com',
  compatible: '',
};

const DEFAULT_MODELS: Record<Provider, string> = {
  openai: 'gpt-4o-mini',
  claude: 'claude-haiku-4-5-20251001',
  compatible: '',
};

export function defaultBaseURL(provider: Provider): string {
  return DEFAULT_BASE_URLS[provider];
}

export function defaultModel(provider: Provider): string {
  return DEFAULT_MODELS[provider];
}

export interface RawConfig {
  provider?: string;
  apiKey?: string;
  baseURL?: string;
  model?: string;
  explainLanguage?: string;
}

export function validateConfig(raw: RawConfig): ConfigResult {
  const provider = (raw.provider ?? 'openai') as Provider;
  if (!['openai', 'claude', 'compatible'].includes(provider)) {
    return { ok: false, error: `未知的 provider:${provider}` };
  }
  const apiKey = (raw.apiKey ?? '').trim();
  if (!apiKey) {
    return { ok: false, error: '尚未配置 API key,请先运行「C++ 讲解: 设置 API key」' };
  }
  const baseURL = (raw.baseURL?.trim() || defaultBaseURL(provider)).replace(/\/+$/, '');
  if (!baseURL) {
    return { ok: false, error: 'compatible 模式必须在设置中填写 baseURL' };
  }
  const model = raw.model?.trim() || defaultModel(provider);
  if (!model) {
    return { ok: false, error: 'compatible 模式必须在设置中填写 model' };
  }
  const explainLanguage = raw.explainLanguage === 'en' ? 'en' : 'zh';
  return { ok: true, config: { provider, apiKey, baseURL, model, explainLanguage } };
}
