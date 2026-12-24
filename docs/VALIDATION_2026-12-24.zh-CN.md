# REMI 验证记录：2026-12-24

基准提交：[e19ba5533666402cbd4ff1932f24aec2fb8f97da](https://github.com/Hoshino910/REMI/commit/e19ba5533666402cbd4ff1932f24aec2fb8f97da)。本记录补上 2026-10-22 审计之后能当场复现的项，并把仍缺证据的项单独列出。结构化结果见 [offline-2026-12-24.json](validation/offline-2026-12-24.json)。

## 已复现

环境：macOS arm64，Node 24.22.1，pnpm 11.19.0。

| 项目 | 结果 | 边界 |
|---|---|---|
| `pnpm validate:offline` | 构建、类型检查、14 个测试文件 / 84 项测试通过；graph fixture 五组消融命中率均为 1.0 | graph fixture 中 `full` 与 `no_hebbian` 相同，不能据此声称 Hebbian 增益 |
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

同一基线的 headless DSH 也用隔离 patch 启动过：telemetry 出现 `plugin/started`，用户句 `Reply with only REMI_LIVE_OK` 被写入记忆，独立 meter 记录了 2 次 `finish: error` 的调用，`usage` 为 null，`providerUsageReconciled` 为 false。进程随后以 `MISSING_CREDENTIAL` 停止，因为环境没有 `DEEPSEEK_API_KEY`。这次启动证明插件能被该版本宿主加载并观察会话，不能证明模型回答、压缩后回溯或成本下降。

## 仍未验证

- 成功的真实模型回答，以及压缩前后的 held-out surface。
- 成对质量与总成本矩阵。没有对账 usage、价格卡和完整 runs 时，评分只能是 `insufficient-evidence`。
- 宿主 durable log、备份和 provider 侧的语义遗忘。
- 用户本机未推送改动和已有记忆库。

Hebbian 与 affect 在完整模式中仍默认开启。关闭只用于对照实验。
