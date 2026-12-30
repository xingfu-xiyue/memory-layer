# 10 · 热层与衰减

**概念**：热层里只存引用记录，不存原文；遗忘曲线 `R = e^(-t/S)`，`t` 的单位为天，`S = 1 + useCount`；阈值 `0.8 / 0.4 / 0.15` 把记录分到最热层 / 热层 / 冷层 / 快忘了层（闭区间取上界）。最热层 + 热层合并上限 `hotCap` 默认 `120`，超出只降到冷层、不删记录；搜索按最热 → 热 → 冷，快忘了层只保留、不注入；被呼应 `touch` 后 `useCount + 1`、`lastTouchedAt` 重置，并回到最热层。`now` 由调用方传入（本示例用固定时刻），时间为 ISO 字符串或毫秒数。

**对应代码**：`index.mjs`，调用 `reference/index/hot-layer.mjs` 的 `buildHotLayer` / `searchRecords` / `recordsInLayer` / `touch`。

**前置**：无。

## 运行

```sh
node index.mjs
```

## 预期输出

```text
固定时刻：2026-01-10T00:00:00.000Z
c1：R=1.000｜层=最热层
c2：R=0.670｜层=热层
c3：R=0.223｜层=冷层
c4：R=0.000｜层=快忘了层
搜索顺序（热→冷，快忘了层不注入）：c1 > c2 > c3
快忘了层只保留不删：c4
呼应 c4：useCount 0 → 1，lastTouchedAt=2026-01-10T00:00:00.000Z，层=最热层
```

## 对应测试

`examples/run-examples.test.mjs` 会执行本示例，并把标准输出与上面的「预期输出」逐字比对。
