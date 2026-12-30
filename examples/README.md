# examples · 可执行示例

按顺序跑，一个概念一个目录：每个目录都有 `README.md`（概念 / 运行方法 / 预期输出 / 对应测试）和可独立运行的 `index.mjs`。

| 目录 | 概念 | 运行 | 前置 |
| --- | --- | --- | --- |
| [`01-create-memory`](01-create-memory/README.md) | 没有区 / 架 / 书就新建，`shelf` 决定 `proximity` | `node examples/01-create-memory/index.mjs` | 无 |
| [`02-update-memory`](02-update-memory/README.md) | 同一本书写新一版，旧顶 `superseded` | `node examples/02-update-memory/index.mjs` | 无 |
| [`03-recall-memory`](03-recall-memory/README.md) | 只读栈顶，旧版本不召回 | `node examples/03-recall-memory/index.mjs` | 无 |
| [`04-supersede-memory`](04-supersede-memory/README.md) | 连续替代：栈里保留历史 | `node examples/04-supersede-memory/index.mjs` | 无 |
| [`05-invalidate-memory`](05-invalidate-memory/README.md) | 原文删除后标 `invalidated`，不再召回 | `node examples/05-invalidate-memory/index.mjs` | 无 |
| [`06-safe-write`](06-safe-write/README.md) | 写前校验、坏数据不落盘、坏文件不覆盖 | `node examples/06-safe-write/index.mjs` | 无 |
| [`07-inspect-starmap`](07-inspect-starmap/README.md) | 生成星图并确认只读诊断视图 | `node examples/07-inspect-starmap/index.mjs` | 无 |
| [`08-three-route-recall`](08-three-route-recall/README.md) | 三路索引：事件门槛 0.6，情感 0.15 / 时间 0.05 只加分 | `node examples/08-three-route-recall/index.mjs` | 无 |
| [`09-old-library-fallback`](09-old-library-fallback/README.md) | 旧馆兜底：新前旧后、保守去重、旧条上限 | `node examples/09-old-library-fallback/index.mjs` | 无 |
| [`10-hot-layer`](10-hot-layer/README.md) | 热层衰减 `R=e^(-t/S)`、四层、touch 回最热 | `node examples/10-hot-layer/index.mjs` | 无 |
| [`11-permanent-memory`](11-permanent-memory/README.md) | 永久记忆：固定区上限、永不自动降层/淘汰 | `node examples/11-permanent-memory/index.mjs` | 无 |
| [`12-write-audit-rollback`](12-write-audit-rollback/README.md) | 候选、唯一写者与应急写权、审计日志、回滚、锁 | `node examples/12-write-audit-rollback/index.mjs` | 无 |
| [`13-pending-nodes`](13-pending-nodes/README.md) | 待节点复查、整批 fallback、原子认领与冷却唤醒 | `node examples/13-pending-nodes/index.mjs` | 无 |
| [`minimal`](minimal/README.md) | 最小闭环示例（读取 / 闸门） | 见该目录 README | 无 |

**示例输出和 README 预期一起验证**：

```sh
node --test examples/run-examples.test.mjs
```

这条测试会执行每个 `index.mjs`，并把标准输出与对应 `README.md` 里「预期输出」的代码块逐字比对；改了代码或文档任意一边，输出不一致就会失败。

格式约定：`README.md` 里必须有 `## 预期输出` 小节，且该小节里恰好一个 ` ```text ` 代码块；`index.mjs` 不许往 stderr 打东西（测试会断言 stderr 为空）。
