# 更新日志（CHANGELOG）

格式参照 Keep a Changelog；版本号遵循语义化版本。tag 只在 GitHub CI 变绿后打。

## [0.3.2] - 2026-12-30

### 文档

- README、`docs/07-接入指南.md`、`docs/09-FAQ.md` 补清「不是插件、不依赖别的插件；但接进宿主需要自己接模型 API、工具守卫挂载点、会话扫描、主窗唤醒通道、审批 UI 与写入身份」。
- 修正 README 两处残留的「01–07」为「01–13」。

## [0.3.1] - 2026-12-30

### 修复

- `reference/nodes/review-runtime.mjs`：主窗守卫返回 Promise 时，`await` 的结果会赋回 `guardResult`；此前 Promise 对象被当成 truthy 放行（`async () => false` 仍会扫描、调用模型），现为 fail-closed。`guardPassed` 同时把未 await 的 thenable 判为失败。
- 新增测试：异步守卫返回 `false` 或拒绝（reject）都阻止扫描、不写 `lastRunAt`；异步 `{ ok: true }` 正常放行。

## [0.3.0] - 2026-12-30

### 新增

- 逐概念可执行示例 `examples/01-create-memory` … `13-pending-nodes`（create / update / recall / supersede / invalidate / safe-write / inspect-starmap / three-route / old-library / hot-layer / permanent-memory / write-audit-rollback / pending-nodes），每个都有 `README.md`（概念 / 运行方法 / 预期输出 / 对应测试）和可独立运行的 `index.mjs`；`examples/run-examples.test.mjs` 逐字比对标准输出与 README 预期，并断言 stderr 为空。
- `reference/core/memory.mjs` 新增 `proximityForShelf`；`appendCapsule` 新建书时按 `shelf` 第一段继承 `proximity`（心 1 / 手 2 / 房间 3 / 屋外 4，新加区默认 3）。
- 新增 `reference/index/`：`three-route.mjs`（事件 / 情感 / 时间三路索引，0.6 门槛，0.15 / 0.05 权重，Asia/Shanghai）、`old-library.mjs`（旧馆兜底）、`hot-layer.mjs`（热层与衰减）、`permanent.mjs`（永久记忆）。
- 新增 `reference/authority/`：`candidate`、`write-log`、`rollback`、`authority`（单一写者 / 应急写权）、`lock`。
- 新增 `reference/nodes/`：`pending-nodes`、`node-review`、`review-runtime`。
- 新增 `docs/10-规范-对照代码.md`：规范 → 参考实现 → 示例 → 自动验证对照表。

### 变更

- `validateMemory` 要求 `shelf` 为「区/架」形式（区 / 架都非空）。
- 兼容性说明：此前 `shelf` 只检查非空；现在按 `docs/08` 既有约定检查「区/架」形式；旧数据里没有 `/` 的 `shelf` 在加载或保存时都会校验失败，需先补成 `区/架`（`loadMemory` 默认也校验）。
- `docs/03` §5.3 热层记录字段从 `capId` 统一为 `capsuleId`（与参考实现一致）。
- 文档与 CI 同步：根 README、`docs/03`、`docs/07`、`docs/08`、`reference/README.md`、`CONTRIBUTING.md`、`.github/workflows/ci.yml`。

## [0.2.2] - 2026-12-30

### 文档

- 明确 `saveMemory` 的序列化契约：遵循 JavaScript `JSON.stringify` 语义（`undefined` 属性丢弃、数组空位 / `undefined` 变 `null`、`NaN` / `Infinity` 变 `null`、`-0` 变 `0`），不承诺无损往返；`{ validate: false }` 跳过 `validateMemory` 的全部检查（含 `capsule.ref` 的无损检查），仍保留目标文件保护与「写出合法 JSON」；模板外未知字段不做无损检查（见 `reference/README.md`）。

## [0.2.1] - 2026-12-30

### 修复

- `store.saveMemory` 的 `{ validate: false }` 路径不再写出损坏文件：`JSON.stringify` 返回 `undefined`（如待写值本身是 `undefined` / 函数 / Symbol）时直接拒绝，且序列化结果始终做 JSON 可解析性检查。

## [0.2.0] - 2026-12-30

这一批做「不出事」的收尾：把使用者会踩的坑、删不干净、误提交、坏数据和协作入口补上，不改变模板定位。

### 新增

- 召回回归集：`reference/recall/fixtures/` + `regression.test.mjs`（中文改写、同义靠 tags、单字、中英混合、应为空）。
- 召回支持中文二元组（bigram）与英文小写匹配；同分固定排序；空白查询返回空；可选 `maxChars` 按整条装入。
- 清库操作清单（删一条 / 删一本 / 清空后的文件、验证方法与 git 历史提醒）写进 `docs/03` §5.5。
- `.gitignore` 挡本地真实记忆、密钥、私人物料；README 增加 fork 可见性与示例虚构提醒。
- 坏数据与降级测试：BOM/CRLF、版本缺失/过高、损坏文件不覆盖、重复 id、路径穿越、空查询、同分、预算整条、超时 / 429 / 空响应 / 截断、错误脱敏。
- `docs/08` §8：schema 版本规则与手动迁移步骤。
- `docs/04`：闸门能力边界（拦不住 / 会误拦 / 自身出错）与反例测试。
- `docs/09-FAQ.md`：常见坑与权威出处。
- 仓库卫生：GitHub Actions CI（Node 18/20/22）、相对链接检查、`CONTRIBUTING.md`、Issue 模板。
- 星图只读诊断视图：被取代的旧版本、从未被召回、快忘了的条目；不删除、不修改数据。

### 变更

- `store` 读入时容忍 BOM/CRLF；缺少 `schemaVersion` 按 v1 在内存补上；写前确认现有文件可读且校验通过，否则拒绝覆盖。
- `model-adapter` 区分超时、429、非 JSON、截断与空响应；异常里的 API key 脱敏。
- `examples/minimal/recall.mjs` 与 `reference/recall` 使用同一套打分规则。
- 星图页面去掉写死的旧馆条数。

## [0.1.0] - 2026-12-30

### 新增

- 公开模板初始版本：`docs/00`–`08`、`examples/minimal/`、`reference/`（core / recall / guard / model-adapter）、`starmap/`。
- Apache 2.0 `LICENSE`、`NOTICE` 与 `THIRD_PARTY_NOTICES.md`。
