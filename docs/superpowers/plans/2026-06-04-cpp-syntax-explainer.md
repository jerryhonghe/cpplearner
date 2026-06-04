# C++ 语法讲解插件 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建一个 VSCode 扩展,用户选中 C++ 代码后调用 LLM,在侧边面板中按语法构造为初学者讲解代码。

**Architecture:** 纯逻辑模块(config / promptBuilder / selection / sse / llmClient)不依赖 `vscode`,用 vitest 做 TDD;依赖 `vscode` 的薄封装层(configManager / selectionCapture / explainPanel / extension)用编译检查 + 手动冒烟验证。LLM 多厂商适配藏在 `llmClient` 内,流式输出经 SSE 解析后增量渲染到 Webview。

**Tech Stack:** TypeScript、VSCode Extension API、vitest(单元测试)、@vscode/test-electron(集成冒烟)、marked@4(Markdown 渲染)。

---

## File Structure

```
cpp-explain/
├── package.json              # 扩展清单:命令、菜单、快捷键、配置项、依赖
├── tsconfig.json             # 编译到 out/(commonjs)
├── vitest.config.ts          # 单元测试只跑 src/test/unit
├── .gitignore
├── .vscodeignore
├── .vscode/launch.json       # F5 调试扩展
├── src/
│   ├── types.ts              # 共享类型:CodeSelection / ExplainConfig / ChatMessage / ConfigResult
│   ├── config.ts             # 纯函数:validateConfig / defaultModel / defaultBaseURL
│   ├── promptBuilder.ts      # 纯函数:systemPrompt / buildExplainMessages / buildFollowupMessages
│   ├── selection.ts          # 纯函数:buildSelection(过滤非 cpp / 空选区)
│   ├── sse.ts                # 纯函数:parseSSE / extractDelta
│   ├── llmClient.ts          # buildRequest / streamCompletion / LlmError / messageForStatus
│   ├── configManager.ts      # vscode 封装:读 settings + SecretStorage → validateConfig
│   ├── selectionCapture.ts   # vscode 封装:activeTextEditor → buildSelection
│   ├── explainPanel.ts       # vscode 封装:Webview 面板、流式渲染、追问
│   ├── extension.ts          # activate:注册命令、串联各模块
│   └── test/
│       ├── unit/             # vitest:config / promptBuilder / selection / sse / llmClient
│       └── integration/      # @vscode/test-electron:命令注册冒烟
├── media/
│   ├── panel.html-template   # (内联在 explainPanel.ts 的 getHtml 中,无需此文件)
│   ├── panel.js              # webview 前端:接收消息、渲染 HTML、发送追问
│   └── panel.css             # 面板样式
└── docs/superpowers/...      # spec 与本计划
```

每个纯逻辑文件单一职责且不 import `vscode`,因此能被 vitest 直接加载;vscode 封装层只做"取数据 / 展示",把逻辑委托给纯函数。

---

## Task 0: 项目脚手架

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `.vscodeignore`, `.vscode/launch.json`, `src/types.ts`

- [ ] **Step 1: 初始化 npm 与依赖**

Run:
```bash
cd ~/cpp-explain
npm init -y
npm install marked@^4.3.0
npm install -D typescript@^5.4.0 @types/node@^20 @types/vscode@^1.85.0 vitest@^1.6.0 @vscode/test-electron@^2.3.9 mocha@^10 @types/mocha@^10 glob@^10
```
Expected: `node_modules/` 生成,`package.json` 出现 dependencies/devDependencies。

- [ ] **Step 2: 写 `package.json`(覆盖生成的内容)**

```json
{
  "name": "cpp-explain",
  "displayName": "C++ 语法讲解",
  "description": "选中 C++ 代码,用 LLM 为初学者讲解语法",
  "version": "0.0.1",
  "publisher": "local",
  "engines": { "vscode": "^1.85.0" },
  "main": "./out/extension.js",
  "categories": ["Education", "Other"],
  "activationEvents": [],
  "contributes": {
    "commands": [
      { "command": "cppExplain.explain", "title": "讲解这段 C++", "category": "C++ 讲解" },
      { "command": "cppExplain.setApiKey", "title": "设置 API key", "category": "C++ 讲解" }
    ],
    "menus": {
      "editor/context": [
        {
          "command": "cppExplain.explain",
          "when": "editorHasSelection && resourceLangId == cpp",
          "group": "navigation"
        }
      ]
    },
    "keybindings": [
      {
        "command": "cppExplain.explain",
        "key": "ctrl+alt+e",
        "mac": "cmd+alt+e",
        "when": "editorTextFocus && editorHasSelection && resourceLangId == cpp"
      }
    ],
    "configuration": {
      "title": "C++ 讲解",
      "properties": {
        "cppExplain.provider": {
          "type": "string",
          "enum": ["openai", "claude", "compatible"],
          "default": "openai",
          "description": "LLM 厂商"
        },
        "cppExplain.baseURL": {
          "type": "string",
          "default": "",
          "description": "API base URL(留空用厂商默认;compatible 必填)"
        },
        "cppExplain.model": {
          "type": "string",
          "default": "",
          "description": "模型名(留空用厂商默认;compatible 必填)"
        },
        "cppExplain.explainLanguage": {
          "type": "string",
          "enum": ["zh", "en"],
          "default": "zh",
          "description": "讲解语言"
        }
      }
    }
  },
  "scripts": {
    "compile": "tsc -p ./",
    "watch": "tsc -watch -p ./",
    "test:unit": "vitest run",
    "test:integration": "node ./out/test/integration/runTest.js"
  }
}
```
(保留 Step 1 安装写入的 `dependencies` / `devDependencies` 字段。)

- [ ] **Step 3: 写 `tsconfig.json`**

```json
{
  "compilerOptions": {
    "module": "commonjs",
    "moduleResolution": "node",
    "target": "ES2021",
    "lib": ["ES2021", "DOM"],
    "outDir": "out",
    "rootDir": "src",
    "sourceMap": true,
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true
  },
  "exclude": ["node_modules", "out", "src/test/unit"]
}
```

- [ ] **Step 4: 写 `vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/test/unit/**/*.test.ts'],
  },
});
```

- [ ] **Step 5: 写 `.gitignore`、`.vscodeignore`、`.vscode/launch.json`**

`.gitignore`:
```
node_modules/
out/
*.vsix
```

`.vscodeignore`:
```
src/**
.vscode/**
docs/**
**/*.map
tsconfig.json
vitest.config.ts
```

`.vscode/launch.json`:
```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "name": "Run Extension",
      "type": "extensionHost",
      "request": "launch",
      "args": ["--extensionDevelopmentPath=${workspaceFolder}"],
      "preLaunchTask": "npm: compile"
    }
  ]
}
```

- [ ] **Step 6: 写 `src/types.ts`**

```ts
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
```

- [ ] **Step 7: 提交**

```bash
cd ~/cpp-explain
git add -A
git commit -m "chore: scaffold VSCode extension project"
```

---

## Task 1: config 纯函数(校验与默认值)

**Files:**
- Create: `src/config.ts`
- Test: `src/test/unit/config.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// src/test/unit/config.test.ts
import { describe, it, expect } from 'vitest';
import { validateConfig, defaultModel, defaultBaseURL } from '../../config';

describe('validateConfig', () => {
  it('缺少 apiKey 时报错', () => {
    const r = validateConfig({ provider: 'openai' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('API key');
  });

  it('未知 provider 报错', () => {
    const r = validateConfig({ provider: 'foo', apiKey: 'k' });
    expect(r.ok).toBe(false);
  });

  it('openai 填默认 baseURL/model 并去掉末尾斜杠', () => {
    const r = validateConfig({ provider: 'openai', apiKey: 'k', baseURL: 'https://x.com/v1/' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.config.baseURL).toBe('https://x.com/v1');
      expect(r.config.model).toBe(defaultModel('openai'));
    }
  });

  it('compatible 缺 baseURL 报错', () => {
    const r = validateConfig({ provider: 'compatible', apiKey: 'k', model: 'm' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('baseURL');
  });

  it('explainLanguage 非法时回退 zh', () => {
    const r = validateConfig({ provider: 'openai', apiKey: 'k', explainLanguage: 'fr' });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.config.explainLanguage).toBe('zh');
  });

  it('defaultBaseURL 对 openai 返回官方地址', () => {
    expect(defaultBaseURL('openai')).toContain('openai.com');
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm run test:unit`
Expected: FAIL，报 `Cannot find module '../../config'` 或函数未定义。

- [ ] **Step 3: 写最小实现**

```ts
// src/config.ts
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
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npm run test:unit`
Expected: PASS（config 全部用例通过）。

- [ ] **Step 5: 提交**

```bash
git add src/config.ts src/test/unit/config.test.ts
git commit -m "feat: config validation with provider defaults"
```

---

## Task 2: promptBuilder 纯函数

**Files:**
- Create: `src/promptBuilder.ts`
- Test: `src/test/unit/promptBuilder.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// src/test/unit/promptBuilder.test.ts
import { describe, it, expect } from 'vitest';
import { buildExplainMessages, buildFollowupMessages, systemPrompt } from '../../promptBuilder';
import { CodeSelection, ExplainConfig } from '../../types';

const sel: CodeSelection = { code: 'int x = 1;', language: 'cpp', fileName: 'a.cpp', startLine: 5 };
const cfg: ExplainConfig = {
  provider: 'openai', apiKey: 'k', baseURL: 'https://x', model: 'm', explainLanguage: 'zh',
};

describe('promptBuilder', () => {
  it('systemPrompt 中文版强调按语法构造、不逐行', () => {
    const p = systemPrompt('zh');
    expect(p).toContain('语法构造');
    expect(p).toContain('不要逐行');
  });

  it('buildExplainMessages 返回 system + user,user 含代码与文件名', () => {
    const msgs = buildExplainMessages(sel, cfg);
    expect(msgs).toHaveLength(2);
    expect(msgs[0].role).toBe('system');
    expect(msgs[1].role).toBe('user');
    expect(msgs[1].content).toContain('int x = 1;');
    expect(msgs[1].content).toContain('a.cpp');
  });

  it('buildFollowupMessages 在原对话后追加 assistant + 新 user', () => {
    const msgs = buildFollowupMessages(sel, '之前的讲解', '为什么用 int?', cfg);
    expect(msgs).toHaveLength(4);
    expect(msgs[2]).toEqual({ role: 'assistant', content: '之前的讲解' });
    expect(msgs[3]).toEqual({ role: 'user', content: '为什么用 int?' });
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm run test:unit`
Expected: FAIL，`Cannot find module '../../promptBuilder'`。

- [ ] **Step 3: 写最小实现**

```ts
// src/promptBuilder.ts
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
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npm run test:unit`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add src/promptBuilder.ts src/test/unit/promptBuilder.test.ts
git commit -m "feat: prompt builder for beginner construct-based explanation"
```

---

## Task 3: selection 纯函数(过滤选区)

**Files:**
- Create: `src/selection.ts`
- Test: `src/test/unit/selection.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// src/test/unit/selection.test.ts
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm run test:unit`
Expected: FAIL，`Cannot find module '../../selection'`。

- [ ] **Step 3: 写最小实现**

```ts
// src/selection.ts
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
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npm run test:unit`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add src/selection.ts src/test/unit/selection.test.ts
git commit -m "feat: selection filtering for cpp non-empty selections"
```

---

## Task 4: sse 纯函数(流解析)

**Files:**
- Create: `src/sse.ts`
- Test: `src/test/unit/sse.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// src/test/unit/sse.test.ts
import { describe, it, expect } from 'vitest';
import { parseSSE, extractDelta } from '../../sse';

describe('parseSSE', () => {
  it('提取完整 data 行,保留不完整的尾行到 rest', () => {
    const r = parseSSE('data: a\ndata: b\ndata: par', '');
    expect(r.events).toEqual(['a', 'b']);
    expect(r.rest).toBe('data: par');
  });

  it('跨 chunk 拼接 buffer', () => {
    const r1 = parseSSE('data: hel', '');
    expect(r1.events).toEqual([]);
    const r2 = parseSSE('lo\n', r1.rest);
    expect(r2.events).toEqual(['hello']);
  });
});

describe('extractDelta', () => {
  it('openai 增量', () => {
    expect(extractDelta('openai', JSON.stringify({ choices: [{ delta: { content: 'Hi' } }] }))).toBe('Hi');
  });

  it('[DONE] 返回 null', () => {
    expect(extractDelta('openai', '[DONE]')).toBeNull();
  });

  it('非法 JSON 返回 null', () => {
    expect(extractDelta('openai', '{oops')).toBeNull();
  });

  it('claude content_block_delta 增量', () => {
    const data = JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Yo' } });
    expect(extractDelta('claude', data)).toBe('Yo');
  });

  it('claude 非文本事件返回 null', () => {
    const data = JSON.stringify({ type: 'message_start' });
    expect(extractDelta('claude', data)).toBeNull();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm run test:unit`
Expected: FAIL，`Cannot find module '../../sse'`。

- [ ] **Step 3: 写最小实现**

```ts
// src/sse.ts
import { Provider } from './types';

export interface SSEParseResult {
  events: string[]; // 每个元素是 "data:" 之后的负载字符串
  rest: string;     // 不完整的尾行,留到下一个 chunk
}

export function parseSSE(chunk: string, buffer: string): SSEParseResult {
  const combined = buffer + chunk;
  const lines = combined.split('\n');
  const rest = lines.pop() ?? '';
  const events: string[] = [];
  for (const line of lines) {
    const trimmed = line.trimEnd();
    if (trimmed.startsWith('data:')) {
      events.push(trimmed.slice('data:'.length).trim());
    }
  }
  return { events, rest };
}

export function extractDelta(provider: Provider, data: string): string | null {
  if (data === '' || data === '[DONE]') return null;
  let json: any;
  try {
    json = JSON.parse(data);
  } catch {
    return null;
  }
  if (provider === 'claude') {
    if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta') {
      return json.delta.text ?? null;
    }
    return null;
  }
  // openai / compatible
  return json.choices?.[0]?.delta?.content ?? null;
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npm run test:unit`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add src/sse.ts src/test/unit/sse.test.ts
git commit -m "feat: SSE chunk parsing and per-provider delta extraction"
```

---

## Task 5: llmClient(请求构造 + 流式调用)

**Files:**
- Create: `src/llmClient.ts`
- Test: `src/test/unit/llmClient.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
// src/test/unit/llmClient.test.ts
import { describe, it, expect } from 'vitest';
import { buildRequest, streamCompletion, messageForStatus, LlmError } from '../../llmClient';
import { ChatMessage, ExplainConfig } from '../../types';

const messages: ChatMessage[] = [
  { role: 'system', content: 'sys' },
  { role: 'user', content: 'hi' },
];

function cfg(over: Partial<ExplainConfig> = {}): ExplainConfig {
  return { provider: 'openai', apiKey: 'k', baseURL: 'https://api.test/v1', model: 'm', explainLanguage: 'zh', ...over };
}

describe('buildRequest', () => {
  it('openai 用 /chat/completions + Bearer + stream', () => {
    const { url, init } = buildRequest(messages, cfg());
    expect(url).toBe('https://api.test/v1/chat/completions');
    expect((init.headers as any).authorization).toBe('Bearer k');
    const body = JSON.parse(init.body as string);
    expect(body.stream).toBe(true);
    expect(body.messages).toHaveLength(2);
  });

  it('claude 用 /v1/messages + x-api-key,system 单独抽出', () => {
    const { url, init } = buildRequest(messages, cfg({ provider: 'claude', baseURL: 'https://api.anthropic.com' }));
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect((init.headers as any)['x-api-key']).toBe('k');
    const body = JSON.parse(init.body as string);
    expect(body.system).toBe('sys');
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].role).toBe('user');
  });
});

describe('messageForStatus', () => {
  it('401 提示 key 问题', () => expect(messageForStatus(401, '')).toContain('key'));
  it('429 提示频繁/额度', () => expect(messageForStatus(429, '')).toContain('重试'));
  it('500 提示服务不可用', () => expect(messageForStatus(500, '')).toContain('稍后'));
});

describe('streamCompletion', () => {
  function sseResponse(lines: string[]): Response {
    const body = lines.join('') ;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(body));
        controller.close();
      },
    });
    return new Response(stream, { status: 200 });
  }

  it('把 openai 流式增量拼接产出', async () => {
    const lines = [
      'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Hel' } }] }) + '\n',
      'data: ' + JSON.stringify({ choices: [{ delta: { content: 'lo' } }] }) + '\n',
      'data: [DONE]\n',
    ];
    const fetchFn = (async () => sseResponse(lines)) as unknown as typeof fetch;
    let out = '';
    for await (const d of streamCompletion({ messages, config: cfg(), fetchFn })) out += d;
    expect(out).toBe('Hello');
  });

  it('非 2xx 抛 LlmError', async () => {
    const fetchFn = (async () => new Response('bad', { status: 401 })) as unknown as typeof fetch;
    await expect(async () => {
      for await (const _ of streamCompletion({ messages, config: cfg(), fetchFn })) { /* drain */ }
    }).rejects.toBeInstanceOf(LlmError);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm run test:unit`
Expected: FAIL，`Cannot find module '../../llmClient'`。

- [ ] **Step 3: 写最小实现**

```ts
// src/llmClient.ts
import { ChatMessage, ExplainConfig } from './types';
import { parseSSE, extractDelta } from './sse';

export interface StreamOptions {
  messages: ChatMessage[];
  config: ExplainConfig;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
}

export function buildRequest(
  messages: ChatMessage[],
  config: ExplainConfig,
): { url: string; init: RequestInit } {
  if (config.provider === 'claude') {
    const system = messages.find((m) => m.role === 'system')?.content ?? '';
    const rest = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));
    return {
      url: `${config.baseURL}/v1/messages`,
      init: {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': config.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: 1024,
          system,
          messages: rest,
          stream: true,
        }),
      },
    };
  }
  // openai / compatible
  return {
    url: `${config.baseURL}/chat/completions`,
    init: {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({ model: config.model, messages, stream: true }),
    },
  };
}

export function messageForStatus(status: number, detail: string): string {
  if (status === 401 || status === 403) return 'API key 无效或没有权限,请检查配置里的 key。';
  if (status === 429) return '请求过于频繁或额度不足,请稍后重试。';
  if (status >= 500) return '模型服务暂时不可用,请稍后重试。';
  if (status === 0) return `网络错误:${detail}`;
  return `请求失败(${status}):${detail}`;
}

export class LlmError extends Error {
  constructor(public status: number, public detail: string) {
    super(messageForStatus(status, detail));
    this.name = 'LlmError';
  }
}

export async function* streamCompletion(opts: StreamOptions): AsyncIterable<string> {
  const fetchFn = opts.fetchFn ?? fetch;
  const { url, init } = buildRequest(opts.messages, opts.config);
  let res: Response;
  try {
    res = await fetchFn(url, { ...init, signal: opts.signal });
  } catch (e) {
    throw new LlmError(0, e instanceof Error ? e.message : String(e));
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new LlmError(res.status, detail);
  }
  if (!res.body) throw new LlmError(0, '响应没有 body');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    const { events, rest } = parseSSE(chunk, buffer);
    buffer = rest;
    for (const data of events) {
      const delta = extractDelta(opts.config.provider, data);
      if (delta) yield delta;
    }
  }
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npm run test:unit`
Expected: PASS（buildRequest / messageForStatus / streamCompletion 全过）。

- [ ] **Step 5: 提交**

```bash
git add src/llmClient.ts src/test/unit/llmClient.test.ts
git commit -m "feat: multi-provider streaming LLM client with error mapping"
```

---

## Task 6: configManager(vscode 封装)

**Files:**
- Create: `src/configManager.ts`

无法用 vitest 单测(依赖 `vscode`),用编译检查 + 后续手动冒烟。

- [ ] **Step 1: 写实现**

```ts
// src/configManager.ts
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
```

- [ ] **Step 2: 编译确认无类型错误**

Run: `npm run compile`
Expected: 无报错(out/configManager.js 生成)。

- [ ] **Step 3: 提交**

```bash
git add src/configManager.ts
git commit -m "feat: ConfigManager wrapping settings and SecretStorage"
```

---

## Task 7: selectionCapture(vscode 封装)

**Files:**
- Create: `src/selectionCapture.ts`

- [ ] **Step 1: 写实现**

```ts
// src/selectionCapture.ts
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
```

- [ ] **Step 2: 编译确认无类型错误**

Run: `npm run compile`
Expected: 无报错。

- [ ] **Step 3: 提交**

```bash
git add src/selectionCapture.ts
git commit -m "feat: capture active editor selection into CodeSelection"
```

---

## Task 8: ExplainPanel(Webview)+ 前端资源

**Files:**
- Create: `src/explainPanel.ts`, `media/panel.js`, `media/panel.css`

- [ ] **Step 1: 写 `media/panel.css`**

```css
/* media/panel.css */
body { font-family: var(--vscode-font-family); padding: 12px; color: var(--vscode-foreground); }
#code { background: var(--vscode-textCodeBlock-background); padding: 8px; border-radius: 4px;
        white-space: pre-wrap; font-family: var(--vscode-editor-font-family); margin-bottom: 12px; }
#explanation pre { background: var(--vscode-textCodeBlock-background); padding: 8px; border-radius: 4px; overflow-x: auto; }
.status { color: var(--vscode-descriptionForeground); font-style: italic; }
.error { color: var(--vscode-errorForeground); }
button { margin-top: 8px; padding: 4px 10px; cursor: pointer;
         background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; border-radius: 3px; }
#followup { display: none; margin-top: 16px; }
#followup input { width: 70%; padding: 4px; }
```

- [ ] **Step 2: 写 `media/panel.js`**

```js
// media/panel.js
const vscode = acquireVsCodeApi();
const codeEl = document.getElementById('code');
const statusEl = document.getElementById('status');
const explanationEl = document.getElementById('explanation');
const followupEl = document.getElementById('followup');
const inputEl = document.getElementById('question');
const askBtn = document.getElementById('ask');

window.addEventListener('message', (event) => {
  const msg = event.data;
  switch (msg.type) {
    case 'code':
      codeEl.textContent = msg.code;
      explanationEl.innerHTML = '';
      followupEl.style.display = 'none';
      break;
    case 'start':
      statusEl.textContent = '思考中…';
      statusEl.className = 'status';
      break;
    case 'render':
      statusEl.textContent = '';
      explanationEl.innerHTML = msg.html;
      break;
    case 'done':
      statusEl.textContent = '';
      followupEl.style.display = 'block';
      break;
    case 'needConfig':
      statusEl.textContent = msg.message;
      statusEl.className = 'error';
      explanationEl.innerHTML = '<button id="openSettings">去设置</button>';
      document.getElementById('openSettings').onclick = () => vscode.postMessage({ type: 'openSettings' });
      break;
    case 'error':
      statusEl.textContent = msg.message;
      statusEl.className = 'error';
      break;
  }
});

askBtn.onclick = () => {
  const q = inputEl.value.trim();
  if (q) { vscode.postMessage({ type: 'followup', question: q }); inputEl.value = ''; }
};
```

- [ ] **Step 3: 写 `src/explainPanel.ts`**

```ts
// src/explainPanel.ts
import * as vscode from 'vscode';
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
    this.abort = new AbortController();
    this.lastExplanation = '';
    this.post({ type: 'start' });
    try {
      for await (const delta of streamCompletion({
        messages,
        config: this.config!,
        signal: this.abort.signal,
      })) {
        this.lastExplanation += delta;
        this.post({ type: 'render', html: marked.parse(this.lastExplanation) as string });
      }
      this.post({ type: 'done' });
    } catch (e) {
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
    const nonce = String(Date.now());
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
  <div id="followup">
    <input id="question" type="text" placeholder="继续追问…" />
    <button id="ask">提问</button>
  </div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}
```

- [ ] **Step 4: 编译确认无类型错误**

Run: `npm run compile`
Expected: 无报错。

- [ ] **Step 5: 提交**

```bash
git add src/explainPanel.ts media/panel.js media/panel.css
git commit -m "feat: webview panel with streaming markdown render and followup"
```

---

## Task 9: extension.ts(激活 + 命令串联)

**Files:**
- Create: `src/extension.ts`

- [ ] **Step 1: 写实现**

```ts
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
```

- [ ] **Step 2: 编译确认无类型错误**

Run: `npm run compile`
Expected: 无报错,`out/extension.js` 生成。

- [ ] **Step 3: 提交**

```bash
git add src/extension.ts
git commit -m "feat: activate extension, register explain and setApiKey commands"
```

---

## Task 10: 集成冒烟测试(命令注册)

**Files:**
- Create: `src/test/integration/runTest.ts`, `src/test/integration/suite/index.ts`, `src/test/integration/suite/extension.test.ts`

- [ ] **Step 1: 写 `src/test/integration/runTest.ts`**

```ts
// src/test/integration/runTest.ts
import * as path from 'path';
import { runTests } from '@vscode/test-electron';

async function main() {
  try {
    const extensionDevelopmentPath = path.resolve(__dirname, '../../../');
    const extensionTestsPath = path.resolve(__dirname, './suite/index');
    await runTests({ extensionDevelopmentPath, extensionTestsPath });
  } catch (err) {
    console.error('集成测试失败', err);
    process.exit(1);
  }
}

main();
```

- [ ] **Step 2: 写 `src/test/integration/suite/index.ts`**

```ts
// src/test/integration/suite/index.ts
import * as path from 'path';
import Mocha from 'mocha';
import { glob } from 'glob';

export async function run(): Promise<void> {
  const mocha = new Mocha({ ui: 'tdd', color: true });
  const testsRoot = path.resolve(__dirname, '.');
  const files = await glob('**/*.test.js', { cwd: testsRoot });
  files.forEach((f) => mocha.addFile(path.resolve(testsRoot, f)));
  await new Promise<void>((resolve, reject) => {
    mocha.run((failures) => (failures > 0 ? reject(new Error(`${failures} 个用例失败`)) : resolve()));
  });
}
```

- [ ] **Step 3: 写 `src/test/integration/suite/extension.test.ts`**

```ts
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
```

- [ ] **Step 4: 编译并运行集成测试**

Run:
```bash
npm run compile
npm run test:integration
```
Expected: 下载 VSCode 测试宿主后,2 个用例 PASS。
(注:首次运行会下载 VSCode;若环境无显示器/网络受限,改为 Task 11 的手动冒烟验证,并在提交信息中注明。)

- [ ] **Step 5: 提交**

```bash
git add src/test/integration
git commit -m "test: integration smoke for command registration"
```

---

## Task 11: README + 手动冒烟清单

**Files:**
- Create: `README.md`

- [ ] **Step 1: 写 `README.md`**

```markdown
# C++ 语法讲解(cpp-explain)

选中一段 C++ 代码,用 LLM 为初学者按语法构造讲解。

## 使用
1. F5 启动扩展开发宿主(或打包安装)。
2. 运行命令面板 → 「C++ 讲解: 设置 API key」填入 key。
3. 在设置中按需配置 `cppExplain.provider` / `baseURL` / `model` / `explainLanguage`。
4. 在 `.cpp` 文件中选中代码 → 右键「讲解这段 C++」或按 Ctrl/Cmd+Alt+E。
5. 侧边面板流式显示讲解,底部可继续追问。

## 配置
| 配置 | 说明 | 默认 |
|---|---|---|
| `cppExplain.provider` | openai / claude / compatible | openai |
| `cppExplain.baseURL` | API 地址(留空用默认;compatible 必填) | 空 |
| `cppExplain.model` | 模型名(留空用默认;compatible 必填) | 空 |
| `cppExplain.explainLanguage` | zh / en | zh |

API key 存于 VSCode SecretStorage,不写入 settings。

## 开发
- `npm run test:unit` 单元测试
- `npm run compile` 编译
- `npm run test:integration` 集成冒烟

## 手动冒烟清单
- [ ] 未设 key 时讲解 → 面板显示「去设置」按钮,点击跳转设置
- [ ] 设置错误 key → 面板红字提示 key 无效
- [ ] 选中正确 key 下的 cpp 代码 → 流式出现讲解
- [ ] 讲解完成后追问 → 基于上下文回答
- [ ] 选中非 cpp / 空选区 → 状态栏轻提示,不开面板
```

- [ ] **Step 2: 运行完整单元测试确认全绿**

Run: `npm run test:unit`
Expected: config / promptBuilder / selection / sse / llmClient 全部 PASS。

- [ ] **Step 3: 提交**

```bash
git add README.md
git commit -m "docs: README with usage, config, and manual smoke checklist"
```

---

## Self-Review

**Spec coverage:**
- VSCode 插件 → Task 0/9 ✓
- LLM 多厂商 + 用户自带 key → Task 5(buildRequest)、Task 6(SecretStorage)✓
- 按语法构造讲解、面向初学者 → Task 2(systemPrompt)✓
- 侧边 Webview 流式 + 追问 → Task 8 ✓
- 选区捕获、只对 cpp 生效 → Task 3/7 ✓
- 配置项 provider/baseURL/model/explainLanguage + key 入 SecretStorage → Task 0(package.json)/Task 6 ✓
- 错误处理(非 cpp/空选区、缺 key、网络/401/429/5xx、流断)→ Task 9(状态栏)、Task 8(needConfig/error)、Task 5(messageForStatus + 0 状态)✓
- 测试:单元(PromptBuilder/ConfigManager 校验/LlmClient mock)+ 集成(命令注册)→ Task 1–5、Task 10 ✓
  - 注:ConfigManager 的校验逻辑落在纯函数 `validateConfig`(Task 1)中被单测,vscode 封装层(Task 6)仅做读取,符合 spec"ConfigManager 校验逻辑"的意图。

**Placeholder scan:** 无 TBD/TODO;每个代码步骤含完整代码;每个命令含预期输出。✓

**Type consistency:** `CodeSelection` / `ExplainConfig` / `ChatMessage` / `ConfigResult`(Task 0)在各任务中字段一致;`buildSelection` / `buildExplainMessages` / `buildFollowupMessages` / `buildRequest` / `streamCompletion` / `extractDelta` / `parseSSE` / `messageForStatus` / `LlmError` 的签名在定义处(Task 1–5)与调用处(Task 8/9)一致;webview 消息协议(code/start/render/done/needConfig/error/followup/openSettings)在 `explainPanel.ts` 与 `panel.js` 两侧一致。✓
