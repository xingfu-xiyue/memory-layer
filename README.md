# memory-layer

一套给长期运行的 AI 助手用的「记忆层」模板：**人设分层、索引式加载、行动须知、闸门、记忆写入、星图**。

> 公开模板，已脱敏：人物名、称呼、路径、账号用占位符；例子是示例。真实数据、密钥、3D 模型不进仓库。
> **这是一份做法与规范，不是即插即用的记忆库。** 先看下面的能力矩阵。

## 能力矩阵（先看这个）

| 部分 | 状态 | 说明 |
| --- | --- | --- |
| [`starmap/`](starmap/README.md) | 可直接运行 | `cd starmap && node build.mjs`，用示例数据产出可打开的 `starmap.html` |
| [`examples/minimal/`](examples/minimal/README.md) | 可直接运行 | 最小闭环：一句话 → 胶囊 → 书栈 → 下一轮召回；`node recall.mjs 周报` |
| [`docs/00-最小闭环.md`](docs/00-最小闭环.md) | 走读示例 | 同一件事从对话到星图的完整过程与 JSON |
| `docs/01` `02` `03` `05` | 模板 / 规范 | 照着写自己的常驻块、人设、记忆与行动本子 |
| [`docs/04-闸门.md`](docs/04-闸门.md) | 判据 + 伪代码 | 需要宿主提供工具守卫；也可照 `examples/minimal/guard.mjs` 自己包一层 |
| 闸 0 危险动作审批（可选） | 规范 + 最小示例 | 默认关；按需看 [`docs/06`](docs/06-闸0-危险动作审批.md)，判据演示见 `examples/minimal/guard.mjs` 的 `guardDangerous` |
| 记忆库 / 检索 / 权限审计 / 节点机制 | 设计规范 | 只有说明和字段，**没有实现代码**，要自己搭 |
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

## 代码

- [`starmap/`](starmap/README.md) —— 星图构建代码：
  - `build.mjs`：读 state（`data.json` / `layers.json` / `mood.json`）→ 组装 JSON → 注入模板 → 输出 `starmap.html`
  - `template.html`：脱敏页面模板；`star3d-bundle.js`：three.js 资源包
  - 示例数据与示例产物都在 `starmap/` 一层；运行：`cd starmap && node build.mjs`
- [`examples/minimal/`](examples/minimal/README.md) —— 最小可运行例子（无需宿主）：`AGENTS.md` + `guide.md` + `memory.json` + `recall.mjs` + `guard.mjs`（含正反例测试）

## 骨架

```text
memory-layer/
├── README.md
├── docs/
│   ├── 00-最小闭环.md
│   ├── 01-索引机制.md
│   ├── 02-人设.md
│   ├── 03-记忆.md
│   ├── 04-闸门.md
│   ├── 05-行动须知.md
│   └── 06-闸0-危险动作审批.md
├── examples/
│   └── minimal/
│       ├── README.md
│       ├── AGENTS.md
│       ├── guide.md
│       ├── memory.json
│       ├── recall.mjs
│       ├── guard.mjs
│       └── guard.test.mjs
└── starmap/
    ├── README.md
    ├── build.mjs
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
