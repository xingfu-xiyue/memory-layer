# 11 · 永久记忆

**概念**：永久记忆由主人显式写入，独立 `kind = 'secret'`、不挂书栈，全部放最热层、永不自动降层 / 永不自动删；每条 `useCount` 从 `0` 起，被提起 `touch` 时 `+1` 并重置呼应时间。固定区有上限 `cap`（默认 `21`），超限拒写、不压缩、不淘汰；删除只能由主人显式调用 `remove`。排序按 `useCount` 多的在前（被先用），同次数新的在前，再按 `id` 升序；次数少的仍留在最热层保护位。永久记忆只放长期记忆，**不要用它存密码、API key 这类密钥**。

**对应代码**：`index.mjs`，调用 `reference/index/permanent.mjs` 的 `createPermanentMemory` / `add` / `touch` / `remove` / `list`。

**前置**：无。

## 运行

```sh
node index.mjs
```

## 预期输出

```text
固定区上限：3
写入 p1 / p2 / p3：3 条
再写 p4：拒绝（固定区已满，不压缩、不淘汰）
排序（次数多在前）：p3(2) > p1(1) > p2(0)
全部仍在最热层：是
显式删除 p2 后：p3 > p1，剩 2 条
```

## 对应测试

`examples/run-examples.test.mjs` 会执行本示例，并把标准输出与上面的「预期输出」逐字比对。
