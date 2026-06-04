# C++ 语法讲解插件 — 设计文档

- 日期:2026-06-04
- 状态:已与用户确认,待生成实现计划
- 项目目录:`~/cpp-explain`(独立 git 仓库)

## 1. 目标与定位

一个 **VSCode 扩展**,帮助 **C++ 初学者** 学习语法。用户在编辑器中用鼠标选中一行或一块 C++ 代码,触发命令后,插件调用大模型(LLM),在侧边面板中用自然语言**按语法构造**讲解这段代码。

核心体验要验证的假设:"选中 → 即时讲解" 这个交互能真正帮到 C++ 初学者学习语法。

### 范围(v1,路线 A)
- 选中 C++ 代码 → LLM 生成讲解 → 侧边 Webview 流式展示
- 讲解完成后可在面板内**追问**
- 多厂商 LLM 后端,用户自带 API key

### 明确不做(YAGNI / 后续增量)
- 本地 tree-sitter/Clang 语法解析(路线 B,等确认模型会认错语法时再加)
- C++ 知识库 / RAG grounding(路线 C)
- 逐行讲解模式(已确定采用"按语法构造"组织)
- 内置/托管的模型(只支持用户自带 key)

## 2. 架构与组件

VSCode 扩展(TypeScript),内部分为职责单一的模块:

```
extension.ts ── 注册命令/激活, 串起各模块
   ├─ SelectionCapture  读取当前编辑器选区文本 + 语言判断(只对 cpp 生效)
   ├─ PromptBuilder     选区 + 文件名/行号上下文 → 初学者讲解提示词(纯函数)
   ├─ LlmClient         多厂商适配, 流式请求(OpenAI / Claude / 兼容 OpenAI)
   ├─ ConfigManager     读取/校验 API key、模型名、baseURL、语言
   └─ ExplainPanel      Webview 侧边面板:渲染 Markdown、流式更新、追问输入框
```

### 模块边界
| 模块 | 输入 | 输出 | 职责 |
|---|---|---|---|
| SelectionCapture | VSCode editor | `{code, language, fileName, startLine}` | 只负责取选区,不懂 LLM |
| PromptBuilder | `(selection, config)` | `messages[]` | 纯函数,最易单测 |
| LlmClient | `messages[] + config` | 流式文本块(async iterator) | 把厂商差异藏在内部,对外统一接口 |
| ConfigManager | VSCode settings / SecretStorage | 校验后的配置 | 包一层配置,缺失给友好提示 |
| ExplainPanel | 文本块 / 用户追问 | 渲染 + 追问事件 | 只管展示与收集追问,通过 message 与主进程通信,不直接碰网络 |

设计收益:换模型只动 `LlmClient`,改讲解风格只动 `PromptBuilder`,各模块可独立测试。

## 3. 数据流

```
用户选中代码 → 右键菜单"讲解这段 C++"(或快捷键)
   ↓
SelectionCapture 取出 {code, language, fileName, startLine}
   ↓  (若非 cpp 或选区为空 → 状态栏提示并中止)
ConfigManager 校验 key/模型  →  缺失则引导去设置
   ↓
PromptBuilder 生成 messages[]
   ↓
ExplainPanel 打开/聚焦,显示"思考中…" + 回显选中的代码
   ↓
LlmClient 流式请求  ──每来一块──▶  ExplainPanel 增量渲染 Markdown
   ↓
讲解完成 → 面板底部出现追问输入框
   ↓
用户追问 → 带上"原代码 + 已有讲解"作为上下文,再次流式请求
```

## 4. 提示词设计(面向初学者)

System 提示基调:

> 你是一位耐心的 C++ 老师,面向**刚学 C++ 的初学者**。讲解要点:
> 1. 先一句话说"这段代码整体在做什么";
> 2. 围绕代码里出现的**语法构造**来讲(如指针声明、range-based for、lambda、模板实例化…),每个构造一个小节:这是什么 → 在这段代码里它干了什么 →(可选)初学者常见错法。**不要逐行复述**;
> 3. 用大白话,术语首次出现时简短解释;
> 4. 对初学者重要的点给轻量提醒(常见错法),但**不要**深入 UB、模板元编程等劝退细节;
> 5. 用 Markdown 分点输出,代码用代码块;保持简洁。

User 消息携带:文件名、起始行号、选中的代码块。讲解语言由配置决定,默认中文。

## 5. 配置(`cppExplain.*`)

| 配置 | 说明 | 默认 |
|---|---|---|
| `provider` | `openai` / `claude` / `compatible` | `openai` |
| `apiKey` | 用户的 key(存 SecretStorage,非 settings) | 空(必填) |
| `baseURL` | 兼容接口/代理地址 | 各厂商默认 |
| `model` | 模型名 | 各厂商一个便宜默认 |
| `explainLanguage` | 讲解语言 `zh` / `en` | `zh` |

敏感信息(API key)优先用 VSCode **SecretStorage**;settings 里只放非敏感项。

## 6. 错误处理

所有错误给初学者友好的中文提示,不抛原始堆栈:
- 非 C++ 文件 / 空选区 → 状态栏轻提示,不开面板
- 没配 key → 面板里显示"去设置"按钮,一键跳到配置
- 网络失败 / 超时 / 401 / 限流 → 面板里红字说明 + "重试"按钮,区分"key 错了"和"网断了"
- 流式中途断开 → 保留已输出内容,提示可重试

## 7. 测试策略

- **单元测试**:
  - `PromptBuilder`(纯函数,给定选区 → 断言 messages)
  - `ConfigManager`(校验逻辑)
  - `LlmClient` 厂商适配(mock HTTP,断言请求体与流解析)
- **集成测试**:VSCode Extension Test Runner —— 命令注册、选区捕获、面板开启
- **不进自动化**:LLM 真实调用(不稳定、要花钱),靠手动冒烟测试

## 8. 后续增量(确认 v1 价值后再考虑)

1. 路线 B:tree-sitter 本地识别语法构造作为提示词 hint + 面板内"钻取"某构造
2. 更多讲解模式(逐行 / 按构造 切换)
3. 路线 C:C++ 知识库 grounding
