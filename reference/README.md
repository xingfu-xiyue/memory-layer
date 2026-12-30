# reference/ —— 可运行的参考实现

> 这一层只放**确定性、可运行**的代码：书 / 胶囊 / 栈读写与版本替代、只读召回、闸门判定（复用现有）、模型适配占位。
> 它不改变项目定位：仍是参考实现 + 模板，不是 SDK。`docs/03-记忆.md` §2 的「明确不做」（自动抽取、后台 manager、自动演化旧笔记、自动建链、纯向量黑盒、外部云/图库依赖、多 agent 自动共享）仍然不做。

## 目录

| 模块 | 内容 | 运行 |
| --- | --- | --- |
| `core/` | `memory.mjs`：`emptyMemory` / `validateMemory` / `appendCapsule`（压栈 + 旧顶 `superseded`）/ `linkBooks` / `getTopCapsule` / `proximityForShelf`；`store.mjs`：`loadMemory` / `saveMemory`（校验 + tmp → rename，坏文件不覆盖） | `node --test reference/core/core.test.mjs` |
| `recall/` | 只读栈顶关键词召回（中文二元组、英文小写、同分固定、`maxChars`）；回归集在 `fixtures/` + `regression.test.mjs` | `node reference/recall/recall.mjs 周报`（可加 `--file 你的 memory.json`）；`node --test reference/recall/regression.test.mjs` |
| `index/` | 三路索引（`three-route.mjs`）、旧馆兜底（`old-library.mjs`）、热层衰减（`hot-layer.mjs`）、永久记忆（`permanent.mjs`） | `node --test reference/index/*.test.mjs` |
| `authority/` | 候选、审计日志、回滚、单一写者/应急写权、文件锁（`candidate` / `write-log` / `rollback` / `authority` / `lock`） | `node --test reference/authority/*.test.mjs` |
| `nodes/` | 待节点、节点复查、唤醒运行时（`pending-nodes` / `node-review` / `review-runtime`） | `node --test reference/nodes/*.test.mjs` |
| `guard/` | 直接 re-export `examples/minimal/guard.mjs` 的两个纯函数 | `node --test reference/guard/guard.test.mjs` |
| `model-adapter/` | 模型配置读取 + `complete()` 请求占位（无密钥、无默认模型）；`fake-model.mjs` 是不联网的测试假实现 | `node --test reference/model-adapter/model-adapter.test.mjs` |
| `demo.mjs` | 最小走读：建书 → c1 → c2（旧顶 superseded）→ 只读栈顶召回 | `node reference/demo.mjs` |

全部测试（需要 Node 18+）：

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
```

逐概念的可执行示例（创建 / 更新 / 召回 / 替代 / 失效 / 安全写入 / 星图诊断 / 三路索引 / 旧馆兜底 / 热层 / 永久记忆 / 权限审计回滚 / 待节点与唤醒）在 [`../examples/README.md`](../examples/README.md)；`node --test examples/run-examples.test.mjs` 会跑每个 `index.mjs`，并把标准输出与对应 README 的「预期输出」逐字比对。

## core 用法

```js
import { emptyMemory, validateMemory, appendCapsule } from './core/memory.mjs';
import { saveMemory, loadMemory } from './core/store.mjs';

let memory = emptyMemory();
memory = appendCapsule(memory, {
  book: { id: 'book-weekly', title: '周报发送时间', shelf: '手/craft', proximity: 2 },
  capsule: { id: 'c1', at: '2026-01-02', what: '周报改成周五发送', ref: 'session-demo#12', tags: ['周报', '周五'] },
});
memory = appendCapsule(memory, {
  book: { id: 'book-weekly' }, // 已有书只需 id
  capsule: { id: 'c2', at: '2026-01-09', what: '周报改成周四发送', ref: 'session-demo#18', tags: ['周报', '周四'] },
});
console.log(validateMemory(memory)); // { ok: true, errors: [] }
saveMemory('/tmp/memory.json', memory); // 先校验，再 tmp → rename
const again = loadMemory('/tmp/memory.json');
```

- 写操作返回新对象，不改传入的 `memory`；写后校验不通过会抛错（不会拿到半截状态）。
- `appendCapsule` 的新顶固定为 `active` + `未完成`（模板写入约定）；传 `待定` 或其它 `nodeState` 会被拒绝。入栈时 `tags` 与对象形式的 `ref` 会复制一份，之后改入参不影响快照。
- `linkBooks` 不自动生成时间：`createdAt` 由调用者给；更新时没给就保留旧值。
- `saveMemory` 先按原对象校验，再按「序列化 → 解析回来」后的 JSON 校验；写前会确认现有文件可读且校验通过，**现有文件损坏或版本过高时拒绝覆盖**（先备份并修复或移走）。`{ validate: false }` 只跳过对待写对象的校验，**不跳过目标文件保护**；空文件视同尚未填写，可直接写入。无论是否 `validate: false`，写出去的内容都必须能 JSON 解析回来——`undefined`、函数、Symbol 这类无法序列化的顶层值会被拒绝，不会写出 `undefined` 文本。
- `saveMemory` 的序列化遵循 JavaScript `JSON.stringify` 语义，**不承诺无损往返**：例如对象里值为 `undefined` 的属性会被丢弃，数组里的空位或 `undefined` 变成 `null`，`NaN` / `Infinity` 变成 `null`，`-0` 变成 `0`。`validate: true` 时，对象形式的 `ref` 另由 `validateMemory` 做无损 JSON 检查，但模板之外的未知字段仍按上述 JSON 语义处理；`{ validate: false }` 跳过 `validateMemory` 的全部检查（含 `ref`），全部字段按 JSON 语义序列化。要保证自定义字段也完整，请在调用前自己校验（无损 JSON 检查可参考 `core/memory.mjs` 里 `isJsonValue` 的做法）。
- `loadMemory` 容忍 UTF-8 BOM / CRLF；**缺少 `schemaVersion` 按旧版 v1 在内存里补上**（不会自动改原文件）；版本高于实现或非法时拒绝读取，报错带文件、规则与 `docs/08` 修法提示。坏 JSON 报错不把原文片段带进异常（避免隐私数据进日志）。
- 对象形式的 `ref` 必须可无损 JSON 化：只接受普通对象 / 数组的数据属性；稀疏数组、Symbol 键、不可枚举属性、访问器属性、数组子类 / 额外属性和 `-0` 会被拒绝（保存后会丢或变值）；`appendCapsule` 与 `validateMemory` 都会拦。
- `id` 不能是 `.` / `..`，不能含 `/`、`\` 或控制字符（防路径穿越）；书 / 胶囊 / 引用指向不存在的 id 都会被校验拒绝。
- `reference/recall` 只读栈顶、返回命中副本；改命中结果不影响原记忆快照。规则：
  - 按空白 / 标点切词，中文再补字符二元组（bigram），英文按小写比较；`score = 命中 token / 查询 token`，`score > 0` 命中；
  - 空查询返回 `[]`；排序 `score` 降序 → `at` 降序 → `book.id` 升序 → `capsule.id` 升序；
  - `topK` 非整数时回退默认 `5`；整数按值取，负数按 `0`（返回空）；`maxChars` 非法则抛错；
  - `maxChars` 预算：按排序逐条**整条**装入，装不下就停（不截断单条、不跳过前面装后面）；
  - `feel` 不参与关键词打分，但计入 `maxChars`（因为命中结果会带上它展示）；
  - 同义词完全没有共享字时不会命中，把常见叫法写进 `tags` 或自行接语义层。
- 本模块只管**入栈胶囊**的最小闭环。永久记忆、待节点队列、审计 / 回滚、多写者权限、自动抽取 / 自动建链都不在这里；`docs/03` 里的那些设计仍然只是规范。
- `nodeState = 待定` 的胶囊不能 `appendCapsule`：待定先放独立待定区，审批后再入栈。

## 模型适配（需要你自行配置 API）

- 仓库不带任何密钥，不写死厂商或模型名；不配就不调。
- 环境变量（详见 `model-adapter.mjs` 的 `MODEL_ENV`）：
  - `MEMORY_MODEL_BASE_URL`：你自己的 API 地址（如 `https://api.example.com/v1`）
  - `MEMORY_MODEL_API_KEY`：你自己的密钥
  - `MEMORY_MODEL_ID`：你自己的模型 id
- `model-adapter.mjs` 只演示 OpenAI 兼容的 `POST {baseUrl}/chat/completions` 请求形状；别家 API 形状不同，请按 `complete({ prompt, config, fetchImpl, timeoutMs })` 的签名自行适配。
- `timeoutMs` 只接受 `0..2147483647` 的整数：`0` 表示不限制超时，超过 Node.js 定时器上限或其它非法值会在发请求前报错。
- 没配置时 `complete()` 会报「模型未配置」（列出缺哪几项），不会猜默认值。
- 错误可区分：超时（`模型请求超时`）、HTTP 429（限流）、非 JSON、截断（`finish_reason=length`）、空响应、网络错误；都不返回文本，也不会写入记忆。
- 异常只报 HTTP 状态码，不把服务端响应正文拼进异常；`err.message` 里的 API key 会替换成 `[masked]`（避免把 prompt / 请求头回显进日志）。
- `baseUrl` 请用 `https://`；本实现不会阻止 `http://`，但 Bearer 密钥会明文经网络发送。
- 模型输出只是文本 / 候选，不会自动写入书或胶囊——**入栈由主窗 / 人决定**（见 `docs/03` §2 的写入流程）。
- 不要把 `.env`、密钥提交到仓库；测试只用占位密钥和假 fetch，不联网。

## 坏数据与降级测试覆盖什么

- `core`：BOM/CRLF、缺 `schemaVersion` 按 v1、版本过高拒绝读/写、损坏 JSON 不覆盖、坏文件不影响别的文件、重复 id、路径穿越、`validateMemory` 结构错误、`shelf` 的「区/架」格式与 `proximity` 继承；
- `recall`：空查询、同分稳定、预算整条、中文二元组/单字/英文大小写、应为空用例、旧版本不命中；
- `guard`：闸 0 正反例、开工闸正反例，以及「拦不住 / 会误拦 / 闸 0 fail-closed / 流程闸 fail-open」四组边界反例；
- `model-adapter`：未配置、空 prompt、非法的 `timeoutMs`、超时、429、401、非 JSON、截断、空响应、网络错误脱敏。
