export interface CodeSelection {
  code: string;
  language: string;
  fileName: string;
  startLine: number; // 1-based
}

export type Provider = 'openai' | 'claude' | 'compatible';
export type ExplainLanguage = 'zh' | 'en';

export interface ExplainConfig {
  provider: Provider;
  apiKey: string;
  baseURL: string;
  model: string;
  explainLanguage: ExplainLanguage;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type ConfigResult =
  | { ok: true; config: ExplainConfig }
  | { ok: false; error: string };
