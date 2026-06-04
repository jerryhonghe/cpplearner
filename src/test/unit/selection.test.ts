import { describe, it, expect } from 'vitest';
import { buildSelection } from '../../selection';

describe('buildSelection', () => {
  it('非 cpp 语言返回 null', () => {
    expect(buildSelection({ languageId: 'python', fileName: 'a.py', selectedText: 'x=1', startLine: 1 })).toBeNull();
  });

  it('空白选区返回 null', () => {
    expect(buildSelection({ languageId: 'cpp', fileName: 'a.cpp', selectedText: '   \n', startLine: 1 })).toBeNull();
  });

  it('有效 cpp 选区返回 CodeSelection', () => {
    const r = buildSelection({ languageId: 'cpp', fileName: 'a.cpp', selectedText: 'int x=1;', startLine: 3 });
    expect(r).toEqual({ code: 'int x=1;', language: 'cpp', fileName: 'a.cpp', startLine: 3 });
  });
});
