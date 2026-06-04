import * as vscode from 'vscode';
import { validateConfig, RawConfig } from './config';
import { ConfigResult } from './types';

const SECRET_KEY = 'cppExplain.apiKey';

export class ConfigManager {
  constructor(private readonly secrets: vscode.SecretStorage) {}

  async load(): Promise<ConfigResult> {
    const cfg = vscode.workspace.getConfiguration('cppExplain');
    const apiKey = (await this.secrets.get(SECRET_KEY)) ?? '';
    const raw: RawConfig = {
      provider: cfg.get<string>('provider'),
      baseURL: cfg.get<string>('baseURL'),
      model: cfg.get<string>('model'),
      explainLanguage: cfg.get<string>('explainLanguage'),
      apiKey,
    };
    return validateConfig(raw);
  }

  async setApiKey(key: string): Promise<void> {
    await this.secrets.store(SECRET_KEY, key);
  }
}
