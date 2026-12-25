# 2026-12-25 长对话与记忆链路验证

这份记录对应一次干净库、真实模型的 96 轮长对话。它检查 REMI 的存储、分类、读取，以及原生压缩后的 held-out 回溯。它不是生产成本结论，也不是多 seed 对照实验。

原始会话日志、SQLite、telemetry、登录链接和本机路径不进入仓库。

## 环境

- 日期：2026-12-25（北京时间）。
- 宿主：npm `@deepseek-ai/dsh@0.1.5-rc.2`。插件 telemetry 报告兼容基线 `deepseek-ai/deepseek-harness@c291e796`，packages `0.1.5-rc.2`，压缩后端 `installed-peer`。
- 模型路由：`deepseek-flash`，宿主报告上下文窗口 1,000,000 token。
- 独立 session、独立 SQLite、独立 telemetry。项目召回关闭，`currentTruthEnabled: false`，自动压缩关闭，只在协议指定处手动 `/compact`。
- 语料：`prepare-long-dialogue.mjs --fresh-v3`，fixture `remi-v02-long-dialogue-96-clean-v3`。输入 176,159 字；REMI 启发式估计唯一输入 105,594 token。该估计不是 provider tokenizer。
- 第一次驱动在 `/compact` 前停止，因为当前宿主的 `commands/execute` 需要 `submittedAttachments`，旧脚本仍发送 `images`。修正驱动后，同一 session 续跑压缩和 held-out 召回。已完成的提示没有重发。

开跑前数据库不存在。第一次提示前：

```text
memories = 0
retrieval_traces = 0
memory_associations = 0
```

第一次检索的候选数为 0。结束后库中只有这一条 session。

## 协议

1. 写入 8 条早期约定：压缩前问其中 4 条，压缩后问另外 4 条 held-out 约定。
2. 96 轮互不相关的干扰，每轮要求短确认。
3. 压缩前召回。
4. 手动 `/compact`。
5. 确认 held-out 原文已不在 active surface。
6. 压缩后召回 held-out 约定。
7. 询问一个从未约定的地址，期望 `未约定`。

## 记忆如何存储、分类、读取

存储发生在写入时。`session/event` 把 `user/message`、`assistant/message`、`tool/result` 的文本块收成记忆：角色、来源序号、importance、截断后的原文和 hashed embedding，写入 SQLite `memories`。同一 session 的同一来源序号重复写入不会再插入。插件注入、技能目录和 Agent 指令不入库。这次最终有 228 条 active 记忆：114 条 user，114 条 model。

分类发生在读取时，不改库存原文。`contentKind()` 把规范化文本分成 `statement`、`question`、`acknowledgement`、`conditional`。这次库存按该规则回看：118 条 statement，104 条 acknowledgement，6 条 question。窗口卫生把问题和确认标成 `low-utility`，不送进模型窗口，也不做 Hebbian 强化。

读取发生在每次模型请求前。`agent/inbox/claimed` 记下当前问题，`system-prompt/assemble` 等待尚未写完的入库，再按 session 取候选、打分、按预算装箱，注入一个可替换的记忆窗口。这次 114 次检索都使用 `window-hygiene-v2`。候选决策合计：

| 决策 | 次数 |
| --- | ---: |
| `selected` | 217 |
| `low-utility` | 2401 |
| `below-min-relevance` | 1861 |
| `budget` | 4368 |
| `redundant` | 3 |

被选中的确认语次数为 0。单次最多 226 个候选，最多选出 4 条。全部检索中最大的 REMI 窗口估计为 1039 token，预算是 1400。

## 召回结果

8 次召回里，对应原文都是候选 rank 1，都被选中，并且出现在该问之后更新的窗口里。压缩前窗口估计为 101–199 token；压缩后为 102–212 token。有的窗口还带上了措辞相近的另一条约定，或更早的 JSON 回答。

`/compact` 成功：`Compacted 324 history items (~104387 tokens)`。压缩后 active surface 有 3 个节点，4 条 held-out 原文和 8 个期望字段值都不在该 surface 上。未知地址回答 `未约定`。96 轮干扰都完成，没有 retry，也没有 tool call。

REMI 自己的压缩 trace 与宿主计数边界不同，不能直接对比：

- 217 条输入，估计 106,226 token；
- 选出 7 条；
- 输出估计 871 token，预算 900；
- 19 ms。

最终 SQLite：228 条记忆，114 条 retrieval trace，50 条关联边。Telemetry：`plugin/started` 1，`memory/ingested` 228，`memory/retrieval` 114，`memory/window` 114，`memory/compaction` 1，没有 `plugin/error`。

## 评分披露

跑之前冻结的字段名得到：

- 压缩前 3 / 8；
- 压缩后 3 / 8。

模型回答里的 16 个期望值都能在人工核对中找到。自动分低，是因为键名跟着提问走，例如 `包装用色`、`禁用色`、`验收口令`、`连接端口`、`端口号`、`允许的模式`、`禁止使用的颜色`，以及 `模式` 后缀和把备份时间拆成周期、时刻。

看到回答之后，评分脚本补上了这些提问用词。补完后的自动分是压缩前 7 / 8、压缩后 6 / 8。仍未通过的是值的形状：`局域网直连模式`、`单机回环模式`，以及 `备份周期` / `备份时刻` 分列。没有为了让这两项通过而继续放宽值比较，也没有重问。因此 7/8 和 6/8 不是预先冻结的 benchmark 分数。

## Content 与输入用量

Trajectory 里的 Content 按可见回复计算：`outputTokens - reasoningTokens`。114 次 `assistant/message` 用量合计：

| 项目 | token |
| --- | ---: |
| 未缓存输入 | 240,364 |
| cache read | 12,451,968 |
| 输出 | 1,203 |
| reasoning | 534 |
| Content | 669 |

这些计数来自 provider usage 字段，不是账单。

| 阶段 | 次数 | 平均 prompt | 最大 prompt | Content 合计 |
| --- | ---: | ---: | ---: | ---: |
| 干扰 | 96 | 121,123 | 231,626 | 480 |
| 压缩前召回 | 4 | 232,446 | 233,023 | 71 |
| 压缩后召回 | 4 | 10,083 | 10,650 | 76 |

压缩前最后一问 prompt 为 233,023，其中 cache read 232,576，Content 21。压缩后第一问 prompt 为 9,481，其中 cache read 8,064，Content 16。长上下文主要留在 cache read 里；Content 一直很小，是因为干扰轮只回短确认，召回轮只回短 JSON。

压缩前后的 prompt 变小，只说明这次压缩后的请求不再携带完整历史。没有 no-plugin 对照，不能把它写成已经测得的成本下降。

## 这次说明了什么

在这个合成中文协议里，REMI 把对话写入 SQLite，读取时把确认语留在库中但不送进窗口，并在原生压缩把 held-out 原文移出 active surface 之后，仍把对应原文选进小窗口。模型随后答出了这些 held-out 值，未知项回答 `未约定`。

压缩前的正确回答不能单独证明插件贡献，因为当时完整历史还在。一次运行也不是统计证据。还没有 no-plugin、只压缩、Hebbian 消融或 affect 消融的匹配对照。Hashed embedding 仍是占位实现。插件仍不适合生产环境。
