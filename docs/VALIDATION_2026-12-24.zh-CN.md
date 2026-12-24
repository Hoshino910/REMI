# REMI 验证记录：2026-12-24

基准提交：[e19ba5533666402cbd4ff1932f24aec2fb8f97da](https://github.com/Hoshino910/REMI/commit/e19ba5533666402cbd4ff1932f24aec2fb8f97da)。本记录补上 2026-10-22 审计之后能当场复现的项，并把仍缺证据的项单独列出。结构化结果见 [offline-2026-12-24.json](validation/offline-2026-12-24.json)。

## 已复现

环境：macOS arm64，Node 24.22.1，pnpm 11.19.0。

| 项目 | 结果 | 边界 |
|---|---|---|
| `pnpm validate:offline` | 首次复验为 14 个测试文件 / 84 项。补上宿主测试、本机 setup 和句首指令回归后，当前分支为 16 个测试文件 / 90 项，类型检查通过；graph fixture 五组消融命中率均为 1.0 | graph fixture 中 `full` 与 `no_hebbian` 相同，不能据此声称 Hebbian 增益 |
| `pnpm benchmark:affect` | `full` 命中率 1.0，`no_affect` 0.5 | 合成机制用例，不是自然对话收益 |
| `pnpm benchmark` | 3 个样例，`full` 命中率 1，平均选中 1，平均估算 token 74；`no_window_hygiene` 平均选中 2，平均估算 token 89 | 离线检索 fixture |
| 管理 CLI | 首次写入 `inserted: true`，重复写入 `false`；召回正文含 Cedar port 8247，trace `selected` | 本地 SQLite，无宿主 |
| `validate:plan` | 30 seeds × 3 repetitions × 5 variants，语料摘要 `33021d0a702bb2f264ab6e93bd2075c67f848814d6a72a7fab7a19e64371cbdd` | 只生成计划 |
| 空 runs 评分 | 四个对照的 `status` 均为 `insufficient-evidence` | 没有模型运行就不能升级为通过 |
| paired driver，未加 `--execute` | `prepared-only`，full / seed 0 / repeat 0 为 33 个 prompt，未发模型请求 | 需要本机 DSH preset 与登录后才能执行 |
| 公开 CI | [run 39802990175](https://github.com/Hoshino910/REMI/actions/runs/39802990175) 的 `ubuntu-latest` 与 `windows-latest` 均成功，完成时间 2026-10-22 23:15（北京时间） | 该次 CI 早于本次新增的宿主测试 |

## 补上的宿主检查

原测试没有用真实 Cordis / DSH `0.1.5-rc.2` 服务构造 `DshSelectiveMemory`。新增 `packages/dsh-adapter/tests/host-integration.test.ts`，在无模型调用下挂载 `llm`、`sessions`、`sessionProjections`、`tokenMeter` 和 `systemPrompt`：

1. 插件启动并注册 `dsh-selective-memory:policy`。
2. `user/message` 写入 SQLite；随后问题召回先前事实，窗口只有一份，且不含当前问题本身。
3. 下一轮无关问题选不中记忆时，旧窗口正文被清空。
4. 默认 session 作用域下，另一个 session 看不到先前事实；打开项目召回后，新 session 能召回该事实。
5. 查询以 `Do not use tools.` 开头时，项目召回仍把 Cedar 事实送进透明窗口。

同一基线的 headless DSH 也用隔离 patch 启动过：telemetry 出现 `plugin/started`，用户句 `Reply with only REMI_LIVE_OK` 被写入记忆，独立 meter 记录了 2 次 `finish: error` 的调用，`usage` 为 null，`providerUsageReconciled` 为 false。进程随后以 `MISSING_CREDENTIAL` 停止，因为环境没有 `DEEPSEEK_API_KEY`。这次启动证明插件能被该版本宿主加载并观察会话，不能证明模型回答、压缩后回溯或成本下降。

## 真实模型召回

环境：Linux x86_64，Node 22.24.0，DSH `0.1.5-rc.2`，提交 `44f676a74bbab4cd5cf89b0853310999f99e9e2b`。密钥只存在于启动环境，未写入仓库。headless `0.1.5-rc.2` 没有 `--resume` 或 `--session-id`，因此跨轮检查使用两个进程，共享同一 `DSH_HOME`、SQLite 和项目 scope。工作目录不含 sqlite。模型回答本身不算召回证据。

先排除的两次结果：

- 默认 session 作用域：第二轮回答 `8247`，但检索 `selectedCount` 为 0，meter 出现 `tool-calls`，模型读取了本地文件。这不是透明窗口召回。
- 打开项目召回、查询以 `Do not use tools.` 开头、修复前：Cedar 记忆进入候选，但 `retrievalView` 从该指令删到文本末尾，`focusOverlap` 为 0，决策为 `focus-mismatch`。第二轮回答 `I don't have that information.`。

修复后的项目召回，提示词仍保留句首工具指令：

| 轮次 | session | 退出码 | 回答 |
|---|---|---|---|
| 1 | `session-84aed96c-2d88-4b3e-82f7-a507094fb178` | 0 | `ACK` |
| 2 | `session-1db59034-b1ba-4b03-8206-aa7d2914acde` | 0 | `8247` |

第二轮检索 `selectedCount` 为 1，`candidateCount` 为 2。第一轮写入的 Cedar 记忆 `m_d52eb313edd03437` 决策为 `selected`，`focusOverlap` 为 1。窗口 `selectedCount` 为 1，估算 86 token。meter 4 次调用均为 `stop`，没有 `tool-calls`，usage 均存在，`providerUsageReconciled` 为 false。telemetry 有 `plugin/started`、入库、检索和窗口事件，没有 `plugin/error`。

负对照关闭 `projectRecallEnabled`，使用另一套 sqlite 和 `DSH_HOME`。第二轮检索 `selectedCount` 为 0，`candidateCount` 为 0，Cedar 事实未被选中。第二轮回答 `I don't know the Cedar service port.`。meter 同样 4 次 `stop`，usage 存在，`providerUsageReconciled` 为 false。

这次结果证明：在该 headless 版本上，打开项目召回后，新 session 可以通过透明窗口召回上一进程写入的事实，且模型没有靠工具读库。它不证明同一 session 的多轮续聊、压缩后回溯或成本下降。

## 仍未验证

- 同一 session 的真实多轮续聊。当前 headless 不能 resume。
- 压缩前后的 held-out surface。
- 成对质量与总成本矩阵。没有对账 usage、价格卡和完整 runs 时，评分只能是 `insufficient-evidence`。
- 宿主 durable log、备份和 provider 侧的语义遗忘。
- 用户本机未推送改动和已有记忆库。

Hebbian 与 affect 在完整模式中仍默认开启。关闭只用于对照实验。
