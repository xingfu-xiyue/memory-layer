# FAQ 与常见坑

> 先看 [`07-接入指南.md`](07-接入指南.md) 的能力矩阵和边界；这里只回答最常卡住人的问题。每条给权威出处，方便你回去核对。

## 1. 为什么没有自动抽取、自动建链、后台 manager 或向量库？

这是项目主动划的边界，不是「还没做」。`03-记忆.md` §2 写得很清楚：

> 明确不做：自动抽取、后台 manager、自动演化旧笔记、自动建链、摘要替原文、纯向量黑盒、外部云/图库依赖、多 agent 自动共享。

要转向通用 SDK，应先改项目定位再设计架构。见 [`03-记忆.md`](03-记忆.md) §2 与 [`07-接入指南.md`](07-接入指南.md) §5。

## 2. 为什么旧版本的关键词查不到了？

召回只读**栈顶**（每本书 `top` 指向的那颗 `active` 胶囊），不会把被 `superseded` 的旧版本端出来——旧版本还在 `stack` 里，要翻可以翻，但不参与自动召回。见 [`03-记忆.md`](03-记忆.md) §1.3、[`examples/minimal/README.md`](../examples/minimal/README.md)。

## 3. 中文怎么切词？同义词、改写、单字能查吗？

参考召回是确定性的关键词匹配：查询按空白 / 标点切词，中文再补字符二元组（bigram），英文按小写比较，`score > 0` 即命中。所以：

- 共享了字的改写（例如「周报几点发」）能命中；
- 单字（例如「报」）也能命中——这是子串匹配的结果，不保证总是精准；
- **完全没有共享字的同义词**（例如只查「汇报」而标签里只有「周报」）不会命中；把常见叫法写进 `tags`，或按 [`03-记忆.md`](03-记忆.md) §5.1 自己接语义层；
- 不同语言的同义改写同理，不是内置能力。

回归用例见 [`reference/recall/fixtures/recall-cases.json`](../reference/recall/fixtures/recall-cases.json)，规则说明见 [`reference/README.md`](../reference/README.md)。

## 4. 召回预算是什么？会不会截断成半条？

`reference/recall` 的 `recall(memory, query, { topK, maxChars })`：

- `topK`：最多返回几条；
- `maxChars`：按排序逐条装入，**装不下就停**，不会返回半条，也不会跳过前面的去装后面更小的；
- 单条长度按 `what`、`feel`、`tags` 用空格拼起来的字符数算。
- `feel` 不参与关键词打分，但会展示、也计入 `maxChars`；`topK` 非整数回退默认 5，整数按值取（负数按 0），`maxChars` 非法会抛错。

不在参考实现里的截断逻辑（按 token 剪 prompt 等）要你自己的接入代码做；参考实现不替你做预算。

## 5. 同分时谁排前面？

`reference/recall`：`score` 降序 → 胶囊 `at` 降序 → `book.id` 升序 → `capsule.id` 升序。同一输入连续跑结果一致，不靠 JSON 顺序或运行环境。

## 6. 模型输出会自动写进记忆吗？

不会。`reference/model-adapter` 只返回文本 / 候选；**是否入栈由主窗 / 人决定**，见 [`03-记忆.md`](03-记忆.md) §2 和 [`reference/README.md`](../reference/README.md)。`complete()` 失败（超时、429、非 JSON、截断、空响应）时直接抛错，不会留下部分写入；异常不拼服务端响应正文，`err.message` 里的 API key 会被替换成 `[masked]`。

## 7. 删掉文件、提交到 git 就算删干净了吗？

不算。删除并提交 ≠ 从 git 历史消失；历史提交、reflog、fork、导出、备份、星图 HTML、模型服务商日志都可能还有。

完整清单见 [`03-记忆.md`](03-记忆.md) §5.5「清库操作清单」。密钥 / 密码一旦曾提交，立刻吊销并换新。

## 8. 闸门能拦住所有危险操作吗？

不能。它只做**形式上的硬拦**，判据见 [`04-闸门.md`](04-闸门.md)；能力边界和反例见 [`04-闸门.md`](04-闸门.md) §6.5。要点：

- 闸 0 按工具名名单判断；危险命令藏在 `bash` 里或改名的工具不拦；
- 流程闸只管根 Agent 且用户直发的轮次；定时任务、子代理不套；
- 闸 0 自身异常时 **fail-closed**（拒绝）；流程闸异常时 **fail-open**（放行，避免锁死全部工具）；
- 待办里出现标记文字只算过了形式检查，不代表真的读过。

## 9. 缺少 `schemaVersion` 还能读吗？版本高了怎么办？

`loadMemory` 会把缺少的 `schemaVersion` 按 v1 处理（只在内存里补，不自动写盘）；版本高于参考实现支持时拒绝，并提示先按 [`08-数据结构.md`](08-数据结构.md) §8 手动迁移。仓库不提供自动迁移器。

## 10. 要装依赖吗？Node 版本？

不需要安装依赖；参考实现只用 Node 内置模块。测试要求 Node 18+，CI 在 Node 18 / 20 / 22 上跑。测试命令见 [`CONTRIBUTING.md`](../CONTRIBUTING.md) 与 [`reference/README.md`](../reference/README.md)。

## 11. 星图 HTML 可以公开分享吗？

先别。生成的 `starmap.html` **内嵌了书标题、胶囊 `what` / `feel` / 标签等**；公开或分享前先确认并脱敏，最好只用示例 / 虚构数据生成。见 [`03-记忆.md`](03-记忆.md) §5.5、§6.3 与 [`starmap/README.md`](../starmap/README.md)。

## 12. 我删掉 `starmap/` 或 `reference/model-adapter/` 后为什么测试 / 链接报错？

`starmap/`、`reference/model-adapter/` 是可选部分；删掉它们时，同时删掉对应的测试文件和 CI 行、README 里的链接。注意 `examples/minimal/` 与 `reference/` 有少量复用关系（`reference/guard` 复用 `examples/minimal/guard.mjs`，测试会读 `examples/minimal/memory.json`），不要误删。具体见 [`README.md`](../README.md) 的「改成你自己的：必留 / 可删 / 应替换」。

## 13. 这是一个插件吗？还要装别的插件吗？

不是插件，也不需要装别的插件或第三方依赖。它是纯 Node 的模板 + 示例 + 参考实现（Node 18+）：下载后 `node --test examples/run-examples.test.mjs` 就能跑，不依赖 DSH、不挂进任何宿主，也没有插件清单 / 注册入口。

但「能跑」不等于「接进你的系统就能用」。要让真实的记忆层转起来，你的宿主（或接入代码）需要自己接这几处：

- **模型 API**：`reference/model-adapter` 只是配置读取 + `complete()` 占位，不带密钥、没有默认模型；
- **工具守卫**：`examples/minimal/guard.mjs` 与 `reference/guard` 是纯函数，要挂到你的工具执行层才拦得住；
- **会话扫描**：哪些对话行要复查、怎么过滤主窗，由你接（可复用 `reference/nodes/node-review.mjs` 的 `reviewRows`）；
- **主窗唤醒通道与忙闲判断**：把「有 N 个待节点」送到主窗（`reference/nodes/review-runtime.mjs` 的 `notify` / 宿主 followup），并按宿主的 agent 状态回答 `isAgentBusy`；
- **审批流程与写入身份**：谁是主窗、session id 从哪来、list/show/mark 审批界面与 `stuck` 超时标记，由宿主/主窗接（`reference/authority/`、`reference/nodes/pending-nodes.mjs` 提供机制）。
- **触发时机**：什么时候扫、什么时候叫模型、谁来写胶囊，由你的接入代码决定。

两种宿主形态的接口点见 [`07-接入指南.md`](07-接入指南.md) §3；能力矩阵里标注了哪些可直接跑、哪些是参考实现、哪些只是规范。
