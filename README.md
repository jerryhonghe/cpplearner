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
- `npm run test:integration` 集成冒烟(首次会下载 VSCode 测试宿主)

## 手动冒烟清单
- [ ] 未设 key 时讲解 → 面板显示「去设置」按钮,点击跳转设置
- [ ] 设置错误 key → 面板红字提示 key 无效
- [ ] 选中正确 key 下的 cpp 代码 → 流式出现讲解
- [ ] 讲解完成后追问 → 基于上下文回答
- [ ] 选中非 cpp / 空选区 → 状态栏轻提示,不开面板
