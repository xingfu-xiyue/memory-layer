# reference/ —— 可运行的参考实现（第一批）

> 这一层只放**确定性、可运行**的代码：书 / 胶囊 / 栈读写与版本替代、只读召回、闸门判定（复用现有）、模型适配占位。
> 它不改变项目定位：仍是参考实现 + 模板，不是 SDK。`docs/03-记忆.md` §2 的「明确不做」（自动抽取、后台 manager、自动演化旧笔记、自动建链、纯向量黑盒、外部云/图库依赖、多 agent 自动共享）仍然不做。

## 目录

| 模块 | 内容 | 运行 |
| --- | --- | --- |
| `core/` | `memory.mjs`：`emptyMemory` / `validateMemory` / `appendCapsule`（压栈 + 旧顶 `superseded`）/ `linkBooks` / `getTopCapsule`；`store.mjs`：`loadMemory` / `saveMemory`（校验 + tmp → rename） | `node --test reference/core/core.test.mjs` |
| `recall/` | 只读栈顶关键词召回（不搜旧版、不搜整库） | `node reference/recall/recall.mjs 周报`（可加 `--file 你的 memory.json`） |
| `guard/` | 直接 re-export `examples/minimal/guard.mjs` 的两个纯函数 | `node --test reference/guard/guard.test.mjs` |
| `model-adapter/` | 模型配置读取 + `complete()` 请求占位（无密钥、无默认模型）；`fake-model.mjs` 是不联网的测试假实现 | `node --test reference/model-adapter/model-adapter.test.mjs` |
| `demo.mjs` | 最小走读：建书 → c1 → c2（旧顶 superseded）→ 只读栈顶召回 | `node reference/demo.mjs` |

全部测试（需要 Node 18+）：

```sh
node --test \
  reference/core/core.test.mjs \
  reference/recall/recall.test.mjs \
  reference/guard/guard.test.mjs \
  reference/model-adapter/model-adapter.test.mjs
```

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
- `saveMemory` 先按原对象校验，再按「序列化 → 解析回来」后的 JSON 校验，坏值不会覆盖旧文件。
- 对象形式的 `ref` 必须可无损 JSON 化：只接受普通对象 / 数组的数据属性；稀疏数组、Symbol 键、不可枚举属性、访问器属性、数组子类 / 额外属性和 `-0` 会被拒绝（保存后会丢或变值）；`appendCapsule` 与 `validateMemory` 都会拦。
- `reference/recall` 只读栈顶、返回命中副本；改命中结果不影响原记忆快照。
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
- 调用失败只报 HTTP 状态码，不把服务端响应正文拼进异常（避免把 prompt / 请求头回显进日志）。
- 模型输出只是文本 / 候选，不会自动写入书或胶囊——**入栈由主窗 / 人决定**（见 `docs/03` §2 的写入流程）。
- 不要把 `.env`、密钥提交到仓库；测试只用占位密钥和假 fetch，不联网。
