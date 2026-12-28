# Waterfall Skill · 开发与验收

2026-12-28 · 本地分支 `codex/waterfall-skill` · 基于 `main@7f1ca00`

**Phase 01 和 Phase 02 已在 Waterfall、Lyric Pool 两个项目上完成首轮验收。** 原私有 Waterfall Connector 现在包含 Waterfall Skill、任务查询和项目记忆读取。ChatGPT 与 Codex 读取同一个独立 Preview 库。正式看板保持原部署。

## 产品取舍

项目优先解决跨项目切换、中断和次日恢复。本次先用 GitHub 与 Git 做进度和开发检查，再补充两端可共用的项目记忆。已有 v2.5、[PR #16](https://github.com/Muki-Pan/muki-kanban/pull/16) 的模拟看板、[PR #15](https://github.com/Muki-Pan/muki-kanban/pull/15) 的 UI 范围和 Agent 调度逻辑保持原样。本次两阶段编号独立于历史 01B–02D。

[PR #17](https://github.com/Muki-Pan/muki-kanban/pull/17) 的 `cursor/action-stage-b-757a@ff45793` 仍是草稿。它提供 Owner Action 建议和隔离 Preview，Access、签发和远程验收在 PR 中尚未完成。Skill 从 main 独立开发，为其保留 `0002`。在临时目录验证了四个重叠文件可三方合并，组合版本通过共享记忆测试与 #17 的 3 项交互、27 项技术检查。未合并 PR。

## 直接使用

在 Codex 中用 `$waterfall`，在 ChatGPT 中选择 `@Waterfall Connector`。两端都可以问“Waterfall 和 Lyric Pool 做到哪了，各自下一步是什么？”不用选择测试插件或单独启动 Preview。

入口为 [SKILL.md](../skills/waterfall/SKILL.md)。本机版支持 Node.js 20+、Git 和已登录的 GitHub CLI。单独运行 Skill 不需要安装 npm 依赖。按 [OpenAI 的技能说明](https://learn.chatgpt.com/docs/build-skills)，可在支持本地技能的客户端加载整个 `skills/waterfall` 目录。没有本地 Git 的会话使用 [Connector 说明](../skills/waterfall/references/connector.md)。

| 用户意图 | 预期行为 |
| --- | --- |
| “看一下两个项目，先给概要” | 每个项目两行，先显示快照和时间。并行刷新后只补变化或异常 |
| “接着做 Lyric Pool 的指定 PR” | 定位工作树，核对源仓、分支、提交、目标、评审、CI 和本次允许改动的路径 |
| “只检查，不保存” | 保留所有工作树，查询带 `--no-cache`，不生成记录 |
| “先停在这里” | 在开发会话收尾时生成本机交接，说明完成项、决定、验收、风险和下一步。未测项保留 |

```sh
npm run waterfall -- dashboard
npm run waterfall -- dashboard --quick
npm run waterfall -- resume waterfall
npm run waterfall -- resume lyric-pool --dev --cwd ../lyric-pool --scope app --no-cache
npm run waterfall -- checkpoint waterfall --dry-run --done "完成本地联调" --acceptance "线上待验收" --next "复核权限"
```

最后两条是范围检查和预览示例。`--scope` 接受仓库相对路径，可重复。开发检查退出码 2 表示有提醒，1 表示输入或执行失败。`--quick --dev` 离线检查只核对本地证据。`--live` 跳过首屏缓存。`--json` 返回详细数据。Dashboard 和 Resume 均按 Git 的文件路径计数，逐个列出未跟踪目录下的文件。重命名按旧路径和新路径检查。

默认定位当前匹配的 Git 工作树，否则找 `~/Projects/Waterfall-v3` 和 `~/Projects/lyric-pool`。用 `WATERFALL_PROJECTS_DIR` 改父目录，`--cwd` 选具体工作树。缓存、交接和同步回执保存在 `~/.waterfall/<项目>/`，可用 `WATERFALL_HOME` 隔离。两端依照 Skill 在实际开发前和收尾时执行。强制关闭会话时只能从已保存的记录和工作区恢复，没有后台监听或 Git 钩子。

Lyric Pool 的仓库映射由各端私有配置提供。本机用 `WATERFALL_LYRIC_POOL_REPO` 指定已确认的 `owner/repository`，或者将 `{"repo":"owner/repository"}` 放入记忆目录的 `lyric-pool/repo.json`。前者优先。缺少配置时显示该项目未核实，Waterfall 仍可独立使用。开发前会再次比对工作树的 origin。

## 共享记忆与权限

交接是给下次会话看的短记录。例如“已完成导出，保留旧格式，回归通过，弱网待测，下一步验证断网重试”。默认留在本机。用户明确选中一条并授权共享后，才可以把这条摘要和仓库、分支、提交、PR、时间与版本等定位信息写入 Preview D1。未共享的开发过程、源码和完整对话不会随交接上传。

原 Waterfall Connector 的 `get_me` 只校验 `tasks:read`、`evidence:read`、`handoff:read`。`list_tasks` 和 `get_task_context` 保留原协议，Ready 中的旧验证任务不计入现行待办。`get_project_memory` 使用另一份只读凭证，独立校验记忆权限，无需认领任务或释放租约。

| 用途 | 接口 | 独立凭证的显式权限 |
| --- | --- | --- |
| ChatGPT Connector 和 Codex 读取 | `GET /v1/projects/{projectId}/memory` | `memory:read:{projectId}` |
| Codex 同步已选择的交接 | `POST /v1/projects/{projectId}/memory` | `memory:append:{projectId}` |

- 试点 ID 为 `proj_waterfall_v3` 和 `proj_lyric_pool`。Worker 同时核对项目归属、凭证有效性和操作范围。单项目凭证不能访问另一项目。原 readonly 和 executor 模板保持不变。禁止把记忆权限与任务权限混签。
- 项目按服务端版本排序，读取最近 10 条后按分支筛选。记录更多时，未命中某分支会提示还有更早的历史待核实。验收样本保留版本号，排除在日常行动建议之外。
- 写入包含当前版本 `baseVersion`、不可复用为其他内容的 UUID 和 [受限字段](../skills/waterfall/scripts/contract.mjs)。[D1 批处理](https://developers.cloudflare.com/d1/worker-api/d1-database/) 内执行条件插入与回查。相同凭证、ID 和内容重试返回相同版本。并发冲突或同 ID 换内容返回 409。保留原稿，Resume 核实差异后生成新记录。
- Resume 按分支恢复。共享决策以服务端版本为准，设备时间只用于比较本机记录。本机最新交接尚未同步时，保留本机进度并列出同分支的共享下一步。共享版本超出草稿基线时，先提示核对差异。
- 快照和新交接取已读缓存与本机有效回执的最高版本。同步成功即可继续记录，无需额外读取。重试旧 ID 不会降低基线。回执时间只代表对应记录已被接收，实时检查仍需重新读取。
- `checkpoint` 只保存本机。明确授权后才运行 `npm run waterfall -- sync <项目> <完整记录ID>`。只读 Connector 与无终端会话仅生成对话内交接。敏感文本检查只覆盖常见格式，写入前仍需核对内容。凭证不得进入命令参数、交接、聊天或 Git。

### 本地验证

```sh
npm ci --prefix workers/waterfall-api
npm run verify:waterfall
```

使用 Node.js 24.14.1 验证。测试自动创建临时 Git 工作树、Miniflare、隔离 D1 和临时凭证。Connector 的出站请求在测试中直达该 Worker。重启后用第二个本机目录和 Connector 分别恢复，结束时清理。可单独执行 `npm run test:waterfall` 或 `npm --prefix workers/waterfall-api run verify:memory`。

### Preview 配置与复验

1. 先确认目标、备份与项目归属。核对 `0001` 已存在，仅按需应用 [0003](../workers/waterfall-api/migrations/0003_project_checkpoints.sql)。确保 Lyric Pool 项目存在。[本地项目种子](../workers/waterfall-api/seeds/seed.memory-projects.local.sql) 仅用于本地测试。远程不要重跑 seed 或复制测试凭证。
2. 通过现有 Owner 凭证管理接口，以显式 `scopes` 分别签发所需项目的只读凭证和追加凭证。Connector 使用自己的只读凭证，Codex 的读写分开。原工具继续用旧只读凭证。
3. 保持私有 Sites 项目的访问设置、原 `WATERFALL_API_BASE` 和 `WATERFALL_READONLY_TOKEN`。按相对路径复制 [记忆扩展](../connector/lib/project-memory.mjs) 和 [数据结构](../skills/waterfall/scripts/contract.mjs)，在原 MCP 入口用 `withProjectMemory(handleMcp)` 包装现有处理函数。服务器配置 `WATERFALL_MEMORY_READ_TOKEN` 才会列出 `get_project_memory`。只允许 GET、固定 Preview 来源和项目路径，禁止重定向。启用 Lyric Pool 时，Worker 和 Connector 分别配置与本机一致的 `WATERFALL_LYRIC_POOL_REPO`。无需部署新页面。
4. 私有插件沿用原应用引用。在插件包的 `skills/waterfall/` 放入与本机一致的 Skill 并声明技能目录。上传前比对原应用引用，排除凭证、私有映射和交接内容。发布后确认同一插件下有一个应用、一个 Skill 和四个只读工具。
5. Codex 运行环境可通过安全注入配置 `WATERFALL_MEMORY_URL`、`WATERFALL_MEMORY_READ_TOKEN`，授权同步才需要 `WATERFALL_MEMORY_APPEND_TOKEN`。仅接受 `http://127.0.0.1:<端口>` 或 `https://waterfall-v3-preview.ezelxixineight.workers.dev`。
6. 在 macOS 可改用钥匙串。将单独签发的项目只读凭证放入钥匙串，`~/.waterfall/preview.json` 只保存引用，权限设为 0600。例如 `{"read":{"service":"Waterfall.Preview.ReadOnly","account":"wf_reader"}}`。此方式固定访问 Preview，未配置 `append` 时保持只读。设置独立的 `WATERFALL_HOME` 或任何显式连接变量都会禁用自动读取钥匙串。未配置时仍可用 GitHub 和本机记录。
7. 在 ChatGPT 与 Codex 开新会话，以同项目、同 UUID、同版本核对内容。实测命令行对暂时网络错误和服务端 5xx 最多重试读取一次，失败保留缓存并显示时间。写入超时先查原 ID。停用时移除配置并撤销对应凭证，保留交接历史。

## 验收记录

| 场景 | 结果 |
| --- | --- |
| 双项目概要与刷新 | 已安装的 Skill 连续三轮，两项目概要 101 / 126 / 116 ms，整轮 4645 / 4399 / 4318 ms。含 Node 启动、Git、GitHub 和 Preview 读取，不含聊天生成耗时 |
| 跨端恢复 | 两个项目各有一条标记的验收记录。Codex 从独立目录恢复，ChatGPT 在新会话仅选原插件，记录 ID、版本、验收标记与下一步一致。卸载临时插件和撤销其凭证后，原插件与本机读取仍一致 |
| 日常问法 | 不提供工具名或项目 ID，ChatGPT 能区分真实进度与样本，按项目各给两行。测试仅查插件，未查 GitHub。界面显示思考 22 秒，仍需关注对话端延迟 |
| 只读和隔离 | 未认证读取返回 401。单项目越权、读取凭证写入、追加凭证读取均返回 403。临时测试权限已撤销。正式站部署 ID 与提交未变 |
| 工作区计数 | 在提交前核对 Waterfall、Lyric Pool 两个工作树，Dashboard、Resume 与 `git status --porcelain=v2 --no-renames -uall` 的文件数分别一致。测试另覆盖带空格的嵌套目录 |
| 开发范围与异常 | 正确区分 Waterfall #17 和当前分支。用 Lyric Pool 验证工作树归属，定位到对应工作树后核实同步。窄范围检查保留并指出越界文件 |
| 设备时间相反 | 模拟 v1 记录时间 10:02、v2 记录时间 10:01，Connector、全新会话、离线恢复和看板均采用 v2 的下一步 |
| 连续交接 | 同步 A、重启、生成 B，B 自动基于 v1 并写入 v2。重试 A 后仍为 v2，读到 v3 后重试 A 也不会回退 |
| 中断与控制 | 只选 B 同步，C 保留本机。模拟另一端抢先写入，409 后本机原稿未变，恢复时展示两边下一步。只读查询不落缓存 |
| 自动化 | 仓库内覆盖 Skill 14 项、Connector 扩展 4 项、Worker + D1 7 组。私有 Connector 源码另通过原有 18 项和 3 项扩展兼容性测试。此前已通过原有凭证、JWT、MCP、GPT 只读、本地 API 和 Agent Loop 回归。历史 D5 客户端门槛仍未重新验收 |

已用 `$ux-navigator` 复验信息密度、开发前提醒、异常反馈、中断恢复与选择性同步。实测范围为 macOS 命令行、GitHub、ChatGPT 桌面浏览器和 Codex 连接到同一私有 Preview。未覆盖真机移动端、持续弱网和多人共享。
