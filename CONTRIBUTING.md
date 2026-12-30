# 参与贡献（CONTRIBUTING）

谢谢你来改 memory-layer。这个仓库是**模板 + 规范 + 最小示例 + 参考实现**，不是要长成 SDK。

## 动手前先读

- [`docs/07-接入指南.md`](docs/07-接入指南.md)：这套东西解决什么问题、哪些能跑、边界在哪；
- [`docs/03-记忆.md`](docs/03-记忆.md) §2：**明确不做**的八项（自动抽取、后台 manager、自动演化旧笔记、自动建链、摘要替原文、纯向量黑盒、外部云/图库依赖、多 agent 自动共享）。不要顺手把它们补成代码；
- [`reference/README.md`](reference/README.md)：现有参考实现与测试命令。

## 提交前必须跑

```sh
node --test \
  reference/core/core.test.mjs \
  reference/recall/recall.test.mjs \
  reference/recall/regression.test.mjs \
  reference/guard/guard.test.mjs \
  reference/model-adapter/model-adapter.test.mjs \
  reference/index/*.test.mjs \
  reference/authority/*.test.mjs \
  reference/nodes/*.test.mjs
node examples/minimal/guard.test.mjs
node --test examples/run-examples.test.mjs
node reference/demo.mjs
node --test starmap/build.test.mjs
node scripts/check-links.mjs
```

CI（GitHub Actions）会在 Node 18 / 20 / 22 上跑同一套。

## 改动约定

- 小步提交，一条提交只说一件事；改文档就只改文档，别夹带无关文件。
- 新增字段 / 行为时，同步改 [`docs/08-数据结构.md`](docs/08-数据结构.md) 和对应测试；改召回规则要跑 `reference/recall/regression.test.mjs`。
- 新增文档用相对链接；CI 会检查缺失链接。
- 示例数据必须明确是虚构的（加 `_note` 或在文件开头说明）；**不要提交真实记忆、密钥、API key、个人路径、真实聊天原文或未脱敏的星图 HTML**。
- 保留 `LICENSE`、`NOTICE`、`THIRD_PARTY_NOTICES.md` 的归属声明（Apache 2.0 第 4 条）。

## 隐私与问题模板

开 Issue 时请用 `.github/ISSUE_TEMPLATE/` 里的模板，**不要贴真实记忆内容、密钥、密码或能定位到你的路径**。需要贴数据时，用虚构或脱敏后的最小样例。

## 发布

版本号遵循语义化版本；`CHANGELOG.md` 记录变更。tag 只在 CI 变绿之后由维护者在 GitHub 上打，例如 `v0.2.0`。
