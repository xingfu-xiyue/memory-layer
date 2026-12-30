# memory-layer

一套给长期运行的 AI 助手用的「记忆层」模板：**人设分层、索引式加载、行动须知、闸门、记忆写入、星图**。

> 公开模板，已脱敏：人物名、称呼、路径、账号用占位符；例子是示例（**虚构数据，非真实记忆**）。真实数据、密钥、3D 模型不进仓库。
> **这是一份做法与规范，不是即插即用的记忆库。** 先看下面的能力矩阵。

> **它不是一个插件。** 不挂进任何宿主，也没有插件清单或注册入口；`reference/`、`examples/`、`starmap/` 都是纯 Node 代码（Node 18+），下载后 `node --test` 就能验。
>
> **要接进你自己的系统，宿主需要自己补几样接口**：模型 API（`reference/model-adapter` 只是占位，不带密钥、没有默认模型）、工具守卫的挂载点（`guard.mjs` 只是纯函数）、会话扫描、主窗唤醒通道与忙闲判断（`notify` / `isAgentBusy`）、审批 UI 与写入身份（`reference/authority/`、`reference/nodes/` 是参考实现，用注入回调接），以及触发时机（何时扫、何时叫模型、谁来写）。逐项清单见 [07-接入指南.md](docs/07-接入指南.md) §1 与 [09-FAQ.md](docs/09-FAQ.md) §13，两种宿主形态的接口点见 07-接入指南 §3。

## 第一次来，先看三件事

1. **它解决什么问题**：长期运行的助手跨会话记不住事，覆盖式存储又会丢历史。这里用「书—胶囊—栈顶」只把当前有效的一层交给模型，旧版本留在栈里，原文用 `ref` 指回。详见 [07-接入指南.md](docs/07-接入指南.md) §0。
2. **怎么接入自己的 Agent**：先把 `examples/minimal/` 跑通，再按 [`examples/`](examples/README.md) 的 01–13 逐个概念跑一遍，最后按痛点加层；两种 Agent 形态的接口点写在 [07-接入指南.md](docs/07-接入指南.md) §2–§3。
3. **哪些现成能跑、哪些只是规范**：看下面的能力矩阵（`examples/minimal/`、`starmap/`、`reference/` 能跑；模型 API 由你自己配）；字段怎么填看 [08-数据结构.md](docs/08-数据结构.md)。

## 能力矩阵（先看这个）

| 部分 | 状态 | 说明 |
| --- | --- | --- |
| [`starmap/`](starmap/README.md) | 可直接运行 | `cd starmap && node build.mjs`，用示例数据产出可打开的 `starmap.html`；页面里有只读「诊断视图」（被取代 / 从未召回 / 快忘了） |
| [`examples/minimal/`](examples/minimal/README.md) | 可直接运行 | 最小闭环：一句话 → 胶囊 → 书栈 → 下一轮召回；`node recall.mjs 周报` |
| [`examples/`](examples/README.md) | 可直接运行（示例输出 ↔ README 预期互验） | 01–13 十三个逐概念示例：创建 / 更新 / 召回 / 替代 / 失效 / 安全写入 / 星图诊断 / 三路索引 / 旧馆兜底 / 热层 / 永久记忆 / 权限审计回滚 / 待节点与唤醒；每个都有 README + `index.mjs` + 预期输出，`node --test examples/run-examples.test.mjs` 会逐字比对 |
| [`reference/`](reference/README.md) | 可直接运行（参考实现） | 确定性核心（书 / 胶囊 / 栈、版本替代、校验、JSON 存储）、只读召回、三路索引、旧馆兜底、热层、永久记忆、写入权限与审计回滚、节点机制、闸门复用、模型适配占位；含召回回归集与坏数据 / 降级测试 |
| [`docs/00-最小闭环.md`](docs/00-最小闭环.md) | 走读示例 | 同一件事从对话到星图的完整过程与 JSON |
| [`docs/07-接入指南.md`](docs/07-接入指南.md) | 接入文档 | 回答「解决什么问题、怎么接入、哪些能跑」+ 两种 Agent 的接口点 + 自检清单 |
| [`docs/08-数据结构.md`](docs/08-数据结构.md) | Schema 文档 | 书 / 胶囊 / 链接的字段、状态两层、`ref`、不变量与速查 |
| `docs/01` `02` `03` `05` | 模板 / 规范 | 照着写自己的常驻块、人设、记忆与行动本子 |
| [`docs/04-闸门.md`](docs/04-闸门.md) | 判据 + 伪代码 | 需要宿主提供工具守卫；也可照 `examples/minimal/guard.mjs` 自己包一层 |
| 闸 0 危险动作审批（可选） | 规范 + 最小示例 | 默认关；按需看 [`docs/06`](docs/06-闸0-危险动作审批.md)，判据演示见 `examples/minimal/guard.mjs` 的 `guardDangerous` |
| 三路索引 / 旧馆兜底 / 热层 / 永久记忆 / 权限审计与回滚 / 节点机制 | 参考实现（v0.3.0 新增） | 见 `reference/index/`（`three-route` / `old-library` / `hot-layer` / `permanent`）、`reference/authority/`、`reference/nodes/`；配套示例 08–13；宿主相关接口（会话扫描、唤醒通道、审批 UI）用注入回调自己接 |
| 对抗验收（外部模型复核） | 仅规范 | 见 `05-行动须知.md` §6；没有示例脚本 |

## 三级路线（按需要往上加）

- **L0 起步**：一个会话 + 常驻红线（`examples/minimal/AGENTS.md`）+ 一个 `memory.json` + 关键词召回（`recall.mjs`）。先跑通「跨会话记住一件事」。
- **L1 加层**：人设分层（`02`）、书 / 胶囊 / 栈顶与写入规矩（`03`）、行动须知（`05`）。
- **L2 加固**：闸门（`04`）与敏感动作审批、索引式加载（`01`）、三路索引与热层、星图（`starmap/`）、对抗验收。
- 不必一次全上；先让 L0 跑通，再按痛点加。**对抗验收按风险定**：低风险（只读、草稿）可省；对外 / 改规则 / 动记忆库要加上。

## 文档

| 文档 | 讲什么 |
| --- | --- |
| [00-最小闭环.md](docs/00-最小闭环.md) | 一个例子走通：对话 → 胶囊 → 书栈 → 召回 → 注入 → 星图 |
| [01-索引机制.md](docs/01-索引机制.md) | 8 类索引：人设索引、行动须知索引、机制档案索引、技能目录、插件树、星图、提示词段表、记忆检索索引；以及常驻块 / 目录行 / 按需取法的模板 |
| [02-人设.md](docs/02-人设.md) | 主窗 / 工作窗 / 全人设三份怎么分工（主窗只审批记忆点、不聊天干活）；17 节索引式人设；红线与信息层级；写人设的规矩 |
| [03-记忆.md](docs/03-记忆.md) | 书 / 胶囊 / 栈顶 / 节点；写入流程与权限审计；待节点机制（记忆复查只读其他窗口、不读主窗）；三路索引与召回；热层、永久记忆；删除与隐私；星图概念 |
| [04-闸门.md](docs/04-闸门.md) | 工具执行层硬拦的框架：先拦危险动作（闸 0），再拦流程（四道流程闸）、判据、配置项、最小实现骨架 |
| [05-行动须知.md](docs/05-行动须知.md) | 行动须知框架：常驻红线 + 索引、每轮流程、凭证与对照、找老师 / 对抗验收 / 审批、错题本、收尾自查 |
| [06-闸0-危险动作审批.md](docs/06-闸0-危险动作审批.md) | **按需看**（默认不开）：危险动作审批的完整设计、配置、伪代码、取舍与开法 |
| [07-接入指南.md](docs/07-接入指南.md) | 第一次接触先看：这套方法解决什么问题、怎么接入、现成可运行 vs 只是规范、边界 |
| [08-数据结构.md](docs/08-数据结构.md) | 字段速查：Book / Capsule / Link、状态两层、`ref` 两种写法、写入校验的不变量 |
| [09-FAQ.md](docs/09-FAQ.md) | 常见坑：中文分词与单字、召回预算、同分排序、模型输出不自动入栈、删文件≠删 git 历史、闸门边界 |
| [10-规范-对照代码.md](docs/10-规范-对照代码.md) | 每个设计承诺 → 参考代码 → 可执行示例 → 自动验证的对照表 |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 怎么贡献、本地测试命令、不要提交的东西 |
| [CHANGELOG.md](CHANGELOG.md) | 版本变更记录 |

## 代码

- [`starmap/`](starmap/README.md) —— 星图构建代码：
  - `build.mjs`：读 state（`data.json` / `layers.json` / `mood.json`）→ 组装 JSON → 注入模板 → 输出 `starmap.html`
  - `template.html`：脱敏页面模板；`star3d-bundle.js`：three.js 资源包
  - 示例数据与示例产物都在 `starmap/` 一层；运行：`cd starmap && node build.mjs`
- [`examples/minimal/`](examples/minimal/README.md) —— 最小可运行例子（无需宿主）：`AGENTS.md` + `guide.md` + `memory.json` + `recall.mjs` + `guard.mjs`（含正反例测试）
- [`examples/`](examples/README.md) —— 逐概念可执行示例（01–13）：每个目录都有 `README.md`（概念 / 运行方法 / 预期输出 / 对应测试）和 `index.mjs`；`node --test examples/run-examples.test.mjs` 会跑每一个并与 README 的「预期输出」逐字比对
- [`reference/`](reference/README.md) —— 第一批可运行参考实现：
  - `core/`：书 / 胶囊 / 栈读写、`appendCapsule` 压栈与旧顶 `superseded`、`validateMemory`、JSON 存储（先校验再 tmp → rename）
  - `recall/`：只读栈顶的关键词召回（中文二元组、英文小写匹配、同分固定排序、可选 `maxChars` 按整条装入）；`fixtures/` + `regression.test.mjs` 是召回回归集
  - `guard/`：直接复用 `examples/minimal/guard.mjs` 的纯函数
  - `model-adapter/`：模型配置接口 + `complete()` 占位 + 不联网假实现；**API 由使用者自行配置**，仓库不带密钥、不指定默认模型；模型输出不自动入栈
  - 测试：`reference/README.md` 里的 `node --test ...` 命令；演示：`node reference/demo.mjs`

## 改成你自己的：必留 / 可删 / 应替换

| 类别 | 内容 |
| --- | --- |
| **必留**（照搬或保留归属） | `LICENSE` / `NOTICE` / `THIRD_PARTY_NOTICES.md`；`docs/03-记忆.md` §2 的八项「不做」与 `docs/08` 的字段约定；如果你要硬闸，`docs/04` 的判据与 `examples/minimal/guard.mjs` 红线；`examples/minimal/AGENTS.md` 的常驻红线 |
| **可删**（不接这两块时） | `starmap/` 整块（含生成 HTML 与 3D 资源包）；`reference/model-adapter/` 整块。删的时候同时删掉对应测试、CI 行和 README / 文档里的链接，其余测试仍通过 |
| **应替换** | `examples/minimal/memory.json`、`reference/recall/fixtures/`、`starmap/data.json` / `layers.json` / `mood.json`；区域映射与 `shelf` 命名；文档里的占位符；模型配置环境变量（`MEMORY_MODEL_*`） |

复用关系（删之前先看）：

- `reference/guard/guard.mjs` 直接 re-export `examples/minimal/guard.mjs` 的两个纯函数——删了 `examples/minimal/guard.mjs`，`reference/guard` 会失效；
- `reference/core/core.test.mjs` 与 `reference/recall` 的测试会读 `examples/minimal/memory.json` 作样例；
- `examples/minimal/recall.mjs` 与 `reference/recall` 使用同一套打分规则；
- 删掉任何文档后跑 `node scripts/check-links.mjs`，免得留下断链。

## 隐私与防误提交

- 示例数据全部是**虚构**的（`examples/minimal/memory.json`、`reference/recall/fixtures/`、`starmap/data.json` 用 `_note` 标明）；不要把自己的真实记忆写进示例再提交；
- **fork 也是公开的**：要存真实记忆、私人星图或带个人信息的模型配置，建**私有**仓库，别在公开 fork 里放真实 `memory.json`、`.env`、密钥、聊天原文或未脱敏的星图 HTML；
- 仓库自带 `.gitignore` 挡常见本地路径（根目录 `memory.json`、`state/`、`data/`、`logs/`、`.env*`、`*.key`、`*.pem`、`starmap/persona.*` 等），但它只是便利，不是保险——提交前看 `git status`；
- 密钥一旦进过 git 历史要**立刻吊销换新**，删文件不等于删历史；清库步骤见 [`docs/03-记忆.md`](docs/03-记忆.md) §5.5。

## 测试与检查

不需要安装依赖；只需要 Node 18+。完整命令见 [`CONTRIBUTING.md`](CONTRIBUTING.md)：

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

## 骨架

```text
memory-layer/
├── README.md
├── CONTRIBUTING.md
├── CHANGELOG.md
├── .gitignore
├── .github/
│   ├── workflows/ci.yml
│   └── ISSUE_TEMPLATE/（bug_report.md、feature_request.md）
├── docs/
│   ├── 00-最小闭环.md
│   ├── 01-索引机制.md
│   ├── 02-人设.md
│   ├── 03-记忆.md
│   ├── 04-闸门.md
│   ├── 05-行动须知.md
│   ├── 06-闸0-危险动作审批.md
│   ├── 07-接入指南.md
│   ├── 08-数据结构.md
│   └── 09-FAQ.md
├── examples/
│   └── minimal/
│       ├── README.md
│       ├── AGENTS.md
│       ├── guide.md
│       ├── memory.json
│       ├── recall.mjs
│       ├── guard.mjs
│       └── guard.test.mjs
├── reference/
│   ├── README.md
│   ├── demo.mjs
│   ├── core/
│   │   ├── memory.mjs
│   │   ├── store.mjs
│   │   └── core.test.mjs
│   ├── recall/
│   │   ├── recall.mjs
│   │   ├── recall.test.mjs
│   │   ├── regression.test.mjs
│   │   └── fixtures/（recall-memory.json、recall-cases.json）
│   ├── guard/
│   │   ├── guard.mjs
│   │   └── guard.test.mjs
│   └── model-adapter/
│       ├── model-adapter.mjs
│       ├── fake-model.mjs
│       └── model-adapter.test.mjs
├── scripts/
│   └── check-links.mjs
└── starmap/
    ├── README.md
    ├── build.mjs
    ├── build.test.mjs
    ├── template.html
    ├── star3d-bundle.js
    ├── data.json / layers.json / mood.json
    └── starmap.html
```

## 怎么用（先跑最小闭环）

1. `cd examples/minimal && node recall.mjs 周报`，看它只返回「周四」那条栈顶；
2. 读 `docs/00-最小闭环.md`，知道这个例子里对话、胶囊、书、检索、星图各是什么；
3. 再按需要读 `01`（索引）→ `02`（人设）→ `03`（记忆）→ `05`（行动须知）→ `04`（闸门）；
4. 星图：`cd starmap && node build.mjs`（默认示例 → `starmap.html`）；换数据用 `STARMAP_STATE` / `STARMAP_OUT`。
5. 可运行的参考实现：读 `reference/README.md`，跑 `node reference/demo.mjs` 或全部测试（命令在 README）。

## 命令名说明

文档里的 `brief`、`guide <节名>`、`dtodo`、`tasklist`、`session-goal`、`book_write`、`skill <名字>` 都是示例工具名，来自我们自己的宿主。没有同名工具时，照下表替换：

| 示例命令 | 作用 | 没有它时怎么替代 |
| --- | --- | --- |
| `guide <节名>` | 取行动须知里某一节正文 | 打开你的指南文件，读对应标题 |
| `brief` | 每轮给出短经验清单 + 当次凭证 | 自己读常驻块 / 清单；凭证可省或用随机数 |
| `dtodo add / done / list` | 记本轮待办、收尾、查逾期 | 任何待办工具，或一个 `TODO.md` |
| `tasklist new` | 给活建一份档案 | 一个 `tasks/<日期>.md` |
| `session-goal open` | 给会话立目标文档 | 一个 `GOAL.md` |
| `book_write` | 写书 / 胶囊 | 直接改 `memory.json` 或你自己的库 |
| `skill <名字>` | 读某技能全文 | 读你的技能文件 |
| `delegate`（示例） | 请外部模型复核 | 任意模型 API 或人工复核 |

## 约定

- 占位符：`<主人>`、`<名字>`、`<路径>`、`<称呼>`；
- 易过期内容（模型 / 价格 / 版本 / 接口）写日期 + 来源；
- 红线先写，正文按需取；
- 「节点」指记忆里的待节点机制（写在 `03-记忆.md`）；网络节点不在本仓库范围。

## License

原项目：Memory Layer（https://github.com/xingfu-xiyue/memory-layer），作者 xingfu-xiyue。

本仓库的原创代码与文档采用 [Apache License 2.0](LICENSE)，版权归 xingfu-xiyue（2026）所有。再分发时请保留 [LICENSE](LICENSE) 与 [NOTICE](NOTICE) 中的归属声明；修改过的文件请注明改动（见许可证第 4 条）。

`starmap/star3d-bundle.js` 内打包的 three.js（含 GLTFLoader）仍按 MIT 许可证分发，版权归 Three.js Authors 所有；全文见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
