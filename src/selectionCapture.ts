import * as vscode from 'vscode';
import { buildSelection } from './selection';
import { CodeSelection } from './types';

export function captureSelection(editor: vscode.TextEditor | undefined): CodeSelection | null {
  if (!editor) return null;
  const doc = editor.document;
  const text = doc.getText(editor.selection);
  const baseName = doc.fileName.split(/[\\/]/).pop() ?? doc.fileName;
  return buildSelection({
    languageId: doc.languageId,
    fileName: baseName,
    selectedText: text,
    startLine: editor.selection.start.line + 1,
  });
}
