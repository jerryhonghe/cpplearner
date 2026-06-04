import { CodeSelection, ExplainConfig, ChatMessage, ExplainLanguage } from './types';

export function systemPrompt(language: ExplainLanguage): string {
  if (language === 'en') {
    return [
      'You are a patient C++ teacher for absolute beginners. Follow these rules:',
      '1. Start with one sentence on what the whole snippet does;',
      '2. Organize the explanation by SYNTAX CONSTRUCTS present in the code',
      '   (pointer declaration, range-based for, lambda, template instantiation, ...).',
      '   One short section per construct: what it is -> what it does here -> (optional) a common beginner mistake.',
      '   Do NOT go line by line;',
      '3. Use plain language; briefly define a term the first time it appears;',
      '4. Give light beginner-relevant warnings, but do NOT dive into UB or template metaprogramming;',
      '5. Output Markdown with bullet points; use code blocks; stay concise.',
    ].join('\n');
  }
  return [
    '你是一位耐心的 C++ 老师,面向刚学 C++ 的初学者。讲解要遵循:',
    '1. 先用一句话说明这段代码整体在做什么;',
    '2. 围绕代码中出现的语法构造来讲(如指针声明、range-based for、lambda、模板实例化等),',
    '   每个构造一个小节:这是什么 → 在这段代码里它干了什么 →(可选)初学者常见错法。不要逐行复述;',
    '3. 用大白话,术语首次出现时简短解释;',
    '4. 对初学者重要的点给轻量提醒,但不要深入 UB、模板元编程等劝退细节;',
    '5. 用 Markdown 分点输出,代码用代码块,保持简洁。',
  ].join('\n');
}

export function buildExplainMessages(selection: CodeSelection, config: ExplainConfig): ChatMessage[] {
  const user = [
    `文件:${selection.fileName}(起始行 ${selection.startLine})`,
    '请讲解下面这段 C++ 代码:',
    '```cpp',
    selection.code,
    '```',
  ].join('\n');
  return [
    { role: 'system', content: systemPrompt(config.explainLanguage) },
    { role: 'user', content: user },
  ];
}

export function buildFollowupMessages(
  selection: CodeSelection,
  priorExplanation: string,
  question: string,
  config: ExplainConfig,
): ChatMessage[] {
  return [
    ...buildExplainMessages(selection, config),
    { role: 'assistant', content: priorExplanation },
    { role: 'user', content: question },
  ];
}
