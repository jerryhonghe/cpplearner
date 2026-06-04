// src/test/integration/suite/extension.test.ts
import * as assert from 'assert';
import * as vscode from 'vscode';

suite('extension smoke', () => {
  test('cppExplain.explain 命令已注册', async () => {
    const cmds = await vscode.commands.getCommands(true);
    assert.ok(cmds.includes('cppExplain.explain'), '缺少 cppExplain.explain');
    assert.ok(cmds.includes('cppExplain.setApiKey'), '缺少 cppExplain.setApiKey');
  });

  test('选中非 cpp 时 explain 不抛错', async () => {
    const doc = await vscode.workspace.openTextDocument({ language: 'plaintext', content: 'hello' });
    const editor = await vscode.window.showTextDocument(doc);
    editor.selection = new vscode.Selection(0, 0, 0, 5);
    await vscode.commands.executeCommand('cppExplain.explain');
    assert.ok(true); // 走到这里即未抛错
  });
});
