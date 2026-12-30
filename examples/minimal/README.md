# examples/minimal —— 最小可运行例子

不依赖任何宿主：一个文件装记忆，一条命令召回，一道最小闸门。

> **这里的数据都是虚构示例**（`memory.json` 的 `_note` 也标了）：人物、事件、时间只为演示，不含真实记忆、密钥或个人路径。

## 文件

- `AGENTS.md`：常驻块（红线 + 索引）
- `guide.md`：按需正文（开工与收尾 / 写记忆 / 找谁复核）
- `memory.json`：1 本书 + 2 颗胶囊（`c1` 旧的、`c2` 栈顶）
- `recall.mjs`：只查栈顶的关键词召回（与 `reference/recall` 同一套打分规则：中文二元组、英文小写、同分固定排序）
- `guard.mjs`：纯函数闸门示例（闸 0 危险动作 + 开工闸）
- `guard.test.mjs`：正反例测试

## 跑一下

```sh
node recall.mjs 周报
# 期望：命中「周报发送时间」栈顶 c2：周报改成周四发送

node guard.test.mjs
# 期望：guard.test: 7/7 通过
```

说明：`recall.mjs` 只是演示「只看栈顶」，不是生产检索；完整走读见 [`docs/00-最小闭环.md`](../../docs/00-最小闭环.md)。
