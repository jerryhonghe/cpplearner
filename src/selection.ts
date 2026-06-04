import { CodeSelection } from './types';

export interface RawSelection {
  languageId: string;
  fileName: string;
  selectedText: string;
  startLine: number; // 1-based
}

const SUPPORTED_LANGUAGES = ['cpp'];

export function buildSelection(raw: RawSelection): CodeSelection | null {
  if (!SUPPORTED_LANGUAGES.includes(raw.languageId)) return null;
  if (raw.selectedText.trim().length === 0) return null;
  return {
    code: raw.selectedText,
    language: raw.languageId,
    fileName: raw.fileName,
    startLine: raw.startLine,
  };
}
