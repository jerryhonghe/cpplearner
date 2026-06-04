// src/extension.ts
import * as vscode from 'vscode';
import { ConfigManager } from './configManager';
import { captureSelection } from './selectionCapture';
import { ExplainPanel } from './explainPanel';

export function activate(ctx: vscode.ExtensionContext): void {
  const configManager = new ConfigManager(ctx.secrets);

  ctx.subscriptions.push(
    vscode.commands.registerCommand('cppExplain.explain', async () => {
      const selection = captureSelection(vscode.window.activeTextEditor);
      if (!selection) {
        vscode.window.setStatusBarMessage('请选中一段 C++ 代码再讲解', 3000);
        return;
      }
      const panel = ExplainPanel.createOrShow(ctx, () => configManager.load());
      await panel.explain(selection);
    }),
    vscode.commands.registerCommand('cppExplain.setApiKey', async () => {
      const key = await vscode.window.showInputBox({
        prompt: '输入 API key(只存于 VSCode SecretStorage)',
        password: true,
        ignoreFocusOut: true,
      });
      if (key) {
        await configManager.setApiKey(key.trim());
        vscode.window.showInformationMessage('API key 已保存');
      }
    }),
  );
}

export function deactivate(): void {
  // 无需清理
}
