# 星图（starmap）

把记忆库（书 / 胶囊 / links）画成一张可离线打开的星图页面的构建代码。

## 文件

| 文件 | 作用 |
| --- | --- |
| `build.mjs` | 构建脚本：读 state → 组装 JSON → 注入 `template.html` → 写 `starmap.html` |
| `template.html` | 页面模板（占位符 `__DATA__` / `__THREE3D__` / `__PERSONA__` / `__PERSONA_GLB__`） |
| `star3d-bundle.js` | three.js + GLTFLoader 资源包（可选；缺了自动退化，不报错） |
| `data.json` / `layers.json` / `mood.json` | 示例状态数据（5 本书 / 7 颗胶囊 / 2 条链接） |
| `starmap.html` | 示例构建产物（可直接用浏览器打开） |
| `persona.png` / `persona.glb` | 可选：中心角色的 2D 预览 / 3D 模型；不提供就用透明占位、3D 关闭 |

## 运行

```sh
node build.mjs
# 用你自己的记忆库状态：
STARMAP_STATE=/path/to/state STARMAP_OUT=/path/to/out.html node build.mjs
```

默认读同目录的 `data.json` / `layers.json` / `mood.json`，输出同目录 `starmap.html`；
只读输入数据、不改宿主配置。默认写一份 `starmap.html`，可用 `STARMAP_OUT` 另存。
跑完打印 `counts`（书 / 胶囊 / 链接 / 区域 / 命中）和 md5。

## 数据约定

- `data.json`：`{ schemaVersion, books: [...], capsules: [...] }`
  - book：`{ id, title, shelf, top, stack, proximity, status, createdAt, links: [{ toBookId, kind, weight, why, createdAt }] }`
  - capsule：`{ id, at, what, feel, nodeState, bookId, tags, keywords, version, useCount }`
- `layers.json`（可选）：`{ items: { <capsuleId>: { bookId, title, lastTouchedAt, useCount, weight } } }`
- `mood.json`（可选）：`{ warmth, sweet, irritated, energy, updatedAt }`
- 当天影子日志（可选）：`logs/shadow-YYYY-MM-DD.jsonl`，每行 `{ at, step, new: { hits: [{ bookId }] } }`

**必填**：`data.json` 里 `books` 和 `capsules` 两个数组；每本书至少有 `id`、`title`、`top`、`stack`（`shelf` 决定区域，缺省归「屋外·世界」）；每颗胶囊至少有 `id`、`what`（`feel`、`at`、`tags` 可省略，省略时页面留空）。
`layers.json`、`mood.json`、影子日志都可以没有；`links` 指向不存在的 `toBookId` 时构建会跳过并打印 `missing links` 数量。

## 区域映射（`shelf` 前缀 → 14 个区域）

| shelf 前缀 | 区域 |
| --- | --- |
| `心/us/pact` | 心·约定 |
| `心/us/` | 心·我们 |
| `心/me/` | 心·我 |
| `心/小话` | 心·小话 |
| `心/time/` | 心·时间 |
| 其他 `心/` | 心·其他 |
| `手/craft` | 手·做法 |
| `手/lab` | 手·实验室 |
| `手/记忆插件` | 手·记忆 |
| `手/language/` | 手·语言 |
| 其他 `手/` | 手·其他 |
| `房间/wardrobe` | 房间·衣柜 |
| 其他 `房间/` | 房间·日常 |
| 其余 | 屋外·世界 |

示例书用 `心/us/pact`、`心/us/`、`手/craft`、`房间/日常`、`屋外/世界`。
未知的 `shelf` 前缀一律归「屋外·世界」（不会报错）。

## 说明

- 公开版把人物名脱敏成「角色」；真实 3D 模型 / 预览图不包含在内，可自己放进这个目录（`persona.png`、`persona.glb`）。
- 不包含任何真实记忆数据；`data.json` 是虚构示例（带 `_note`）。
- 星图里书 = 星系，`proximity 1..4` = 心 → 手 → 房间 → 屋外；`links` 是书与书之间的显式链接。
- **隐私提醒**：生成的 HTML 内嵌了书和胶囊的内容（标题、what/feel、标签等）；公开或分享前先确认并脱敏。

## 只读诊断视图

打开生成页，在说明面板里点「诊断视图：被取代 / 从未召回 / 快忘了」。它只读 `data.json` / `layers.json`，**不修改、不删除任何记忆**（星图不提供编辑 / 删除按钮）。三组判定：

| 分组 | 判定 | 说明 |
| --- | --- | --- |
| 被取代的旧版本 | 书栈里胶囊数 `> 1` | 栈顶之外还有旧版本；它们仍可翻，不参与自动召回 |
| 从未被召回 | 热层 `useCount = 0` | 可能刚入库，也可能长期没被想起 |
| 快忘了 | 热层 `weight < 0.15` | `docs/03` §5.3 的阈值；只不注入、不删 |

要真正清理，按 [`docs/03-记忆.md`](../docs/03-记忆.md) §5.5「清库操作清单」手动做（备份 → 删 → 校验 → 清派生 / 星图 / 备份）。诊断视图只负责把可疑条目指出来。
