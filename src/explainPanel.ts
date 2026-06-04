// src/explainPanel.ts
import * as vscode from 'vscode';
import { randomBytes } from 'crypto';
import { marked } from 'marked';
import { CodeSelection, ExplainConfig, ChatMessage, ConfigResult } from './types';
import { streamCompletion, LlmError } from './llmClient';
import { buildExplainMessages, buildFollowupMessages } from './promptBuilder';

export type ConfigProvider = () => Promise<ConfigResult>;

export class ExplainPanel {
  private static current: ExplainPanel | undefined;

  private selection?: CodeSelection;
  private config?: ExplainConfig;
  private lastExplanation = '';
  private lastMessages?: ChatMessage[];
  private abort?: AbortController;

  static createOrShow(ctx: vscode.ExtensionContext, configProvider: ConfigProvider): ExplainPanel {
    const column = vscode.ViewColumn.Beside;
    if (ExplainPanel.current) {
      ExplainPanel.current.panel.reveal(column);
      return ExplainPanel.current;
    }
    const panel = vscode.window.createWebviewPanel('cppExplain', 'C++ 讲解', column, {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, 'media')],
    });
    ExplainPanel.current = new ExplainPanel(panel, ctx, configProvider);
    return ExplainPanel.current;
  }

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    ctx: vscode.ExtensionContext,
    private readonly configProvider: ConfigProvider,
  ) {
    this.panel.webview.html = this.getHtml(ctx.extensionUri);
    this.panel.onDidDispose(() => {
      this.abort?.abort();
      ExplainPanel.current = undefined;
    });
    this.panel.webview.onDidReceiveMessage(async (msg: { type: string; question?: string }) => {
      if (msg.type === 'followup' && msg.question) {
        await this.handleFollowup(msg.question);
      } else if (msg.type === 'openSettings') {
        await vscode.commands.executeCommand('workbench.action.openSettings', 'cppExplain');
      } else if (msg.type === 'retry') {
        if (this.lastMessages) {
          await this.run(this.lastMessages);
        }
      }
    });
  }

  async explain(selection: CodeSelection): Promise<void> {
    this.selection = selection;
    this.post({ type: 'code', code: selection.code });
    const result = await this.configProvider();
    if (!result.ok) {
      this.post({ type: 'needConfig', message: result.error });
      return;
    }
    this.config = result.config;
    await this.run(buildExplainMessages(selection, this.config));
  }

  private async handleFollowup(question: string): Promise<void> {
    if (!this.selection || !this.config) return;
    await this.run(buildFollowupMessages(this.selection, this.lastExplanation, question, this.config));
  }

  private async run(messages: ChatMessage[]): Promise<void> {
    this.abort?.abort();
    const controller = new AbortController();
    this.abort = controller;
    this.lastMessages = messages;
    this.lastExplanation = '';
    this.post({ type: 'start' });
    try {
      for await (const delta of streamCompletion({
        messages,
        config: this.config!,
        signal: controller.signal,
      })) {
        this.lastExplanation += delta;
        this.post({ type: 'render', html: marked.parse(this.lastExplanation) as string });
      }
      this.post({ type: 'done' });
    } catch (e) {
      if (controller.signal.aborted) {
        return;
      }
      const message = e instanceof LlmError ? e.message : e instanceof Error ? e.message : String(e);
      this.post({ type: 'error', message });
    }
  }

  private post(msg: unknown): void {
    void this.panel.webview.postMessage(msg);
  }

  private getHtml(extensionUri: vscode.Uri): string {
    const webview = this.panel.webview;
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'panel.js'));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'panel.css'));
    const nonce = randomBytes(16).toString('hex');
    return `<!DOCTYPE html>
<html lang="zh">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
  <link href="${styleUri}" rel="stylesheet">
</head>
<body>
  <div id="code"></div>
  <div id="status" class="status"></div>
  <div id="explanation"></div>
  <button id="retry" style="display:none">重试</button>
  <div id="followup">
    <input id="question" type="text" placeholder="继续追问…" />
    <button id="ask">提问</button>
  </div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}
