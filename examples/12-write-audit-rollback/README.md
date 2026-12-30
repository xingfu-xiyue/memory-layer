# 12 · 写入权限与审计回滚

**概念**：其他窗口只投候选（独立 JSONL，不写正式记忆）；默认只有主窗一个写者，急用时主人可限时开应急写权（≤120 分钟，过期自动失效，fail-closed）；每次成功的写入追加一条审计日志；回滚按日志里的 before 快照把 memory 反向恢复（create → 删书 / 删胶囊；append → 删新胶囊并恢复旧顶），不直接删文件。

**对应代码**：`index.mjs`，调用 `reference/core/memory.mjs` 的 `emptyMemory` / `appendCapsule` / `validateMemory`，`reference/authority/candidate.mjs` 的 `appendCandidate` / `readCandidates`，`reference/authority/authority.mjs` 的 `createAuthority`，`reference/authority/write-log.mjs` 的 `appendWriteLog` / `readWriteLog`，`reference/authority/rollback.mjs` 的 `findWriteLogRecord` / `rollbackMemory`，`reference/authority/lock.mjs` 的 `tryAcquireLock` / `releaseLock`。

**前置**：无。

## 运行

```sh
node index.mjs
```

## 预期输出

```text
候选投递：1 条（sessionId=win-other）
非写者写入：拒绝
写者写入：放行（master）
应急写权（限时内）：放行（emergency）
应急写权（过期）：拒绝
正式写入：新增胶囊 c2，栈顶=c2
写入审计：2 条
回滚最近一条：wl-2（append）
回滚后栈顶：c1，胶囊数：1
回滚后校验：通过
按 logId 回滚 create：书=0，胶囊=0
锁：持有中第二个获取失败；释放后可再获取
```

## 对应测试

`reference/authority/*.test.mjs` 覆盖候选、审计、回滚、授权、锁；`examples/run-examples.test.mjs` 会执行本示例，并把标准输出与上面的「预期输出」逐字比对。
