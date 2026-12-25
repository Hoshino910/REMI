# Changelog

## Unreleased — BILM continuity upgrade

- Add a persistent ~200-character continuity card scoped by owner/project/session, injected after a frozen policy prefix so prompt-cache framing stays stable.
- Add optional KadaneDial contiguous segment selection that prefers temporally coherent high-relevance spans, then fills remaining budget from other eligible memories.
- Re-inject the continuity card and pinned/constraint memories on the turn after compaction; store quote/session/turn provenance; drop noisy tool/web dumps from personal memory.
- Add non-destructive semantic consolidation proposals (duplicates, recurring patterns, conflicting facts) that stay pending until an operator approves or rejects them.
- Replace query-time hashed-only similarity with a pluggable embedding provider: offline CJK-aware hybrid n-grams by default, optional OpenAI-compatible vectors with offline fallback, no committed secrets or model weights.
- Extend the local manager with inspect/card/graph/proposal commands and a localhost read-only HTML inspector.
- Migrate SQLite schema v4 → v5 additively, preserving existing memories, traces, scopes and graphs.
- Add value-based frozen field scoring and paired `full` vs `no_plugin` plus `no_kadane` / `hashed_embedding` retrieval ablations.

## Unreleased — framework groundwork

- Add explicit owner/project scopes and cross-session bounded Hebbian graphs without changing full-mode Hebbian/affect defaults.
- Add schema-v4 atomic lifecycle forget, revision-chain handling, exact-content tombstones and logical row scrubbing.
- Add local MemoryManager/CLI for explicit-ID management and read-only recall/consolidation previews.
- Add frozen paired validation, independent DSH usage observation, strict answer scoring, cache-aware pricing and seed-cluster confidence intervals.
- Add pure Hebbian/affect ablations without redistributing other scoring coefficients; strengthen transparent-window clearing and compaction budget tests.
- Add offline Windows/Linux CI configuration, local DSH protocols and an evidence-based main audit. Live integration and provider cost results remain pending.

## v0.3.0-alpha.1 - 2026-09-28

### Added

- Added memory lifecycle states and additive SQLite schema v3 migration.
- Added atomic active-to-superseded replacement with replay-safe linkage and validity metadata.
- Added conservative deterministic Chinese/English correction detection behind `currentTruthEnabled` (default `false`).
- Added current/history retrieval behavior and `memory/correction` telemetry without raw fact values.
- Added a frozen current-truth fixture and regression tests for ambiguity, rollback, history access, and inactive-memory graph isolation.
- Added `window-hygiene-v2` admission rules for current-turn echoes, questions/acknowledgements, conditional statements, explicit entity mismatches, and repeated statements.
- Added privacy-preserving `focusOverlap` and admission decisions to retrieval traces plus a `no_window_hygiene` benchmark ablation.
- Normalized instruction-only clauses before duplicate comparison, recognized common DSH-rendered ACK wrappers, and restored full conditional-record utility when a query explicitly asks about a plan or possible later change.
- Added bounded per-session co-activation graph storage, deterministic weak/old-edge pruning, and privacy-preserving graph activity counters in `RetrievalTrace`.
- Added priming retrievals and an independent `no_hebbian` benchmark condition so graph mechanics can be measured without changing similarity, recency, or importance policy.

### Validation

- Build and typecheck pass; 9 test files and 53 tests pass locally.
- The three-case deterministic benchmark fixture retained a 1.0 hit rate while reducing mean selected memories from 2 to 1 and mean estimated retrieval tokens from 89 to 74 versus `no_window_hygiene`; this is a mechanics check, not a production-quality or cost claim.
- A clean-database DSH Desktop 2.0.6 run passed deterministic supersession, same-valued-neighbor isolation, current/history retrieval, ambiguity fail-safe, native compaction, and crash-restart persistence checks.
- A subsequent app-controlled Desktop restart reopened the same session and SQLite state; current and historical answers remained correct.
- A three-attempt live transparent-window validation retained the two initially failing traces, fixed wrapped-ACK/conditional-utility and instruction-aware deduplication gaps, and ended with one selected fact, one redundant duplicate, two low-utility acknowledgements, and no reinforcement edge in the final DSH trace.
- The deterministic graph fixture reports one edge read/applied, two boosted candidates, and one reinforced edge under `full`; the same counters are zero under `no_hebbian`. This verifies the ablation mechanics, not an answer-quality gain.
- A live 96-round long-context run retained both early facts before and after native DSH compaction. The post-compaction trace selected exactly those two facts from 200 candidates, injected an estimated 132 tokens, and applied the stored association edge. See [docs/V0.3_LONG_CONTEXT_TEST.md](docs/V0.3_LONG_CONTEXT_TEST.md) for the bounded evidence and limitations.

## v0.2.1 - 2026-09-19

### Changed

- Added content-aware retrieval (`content-aware-v1`) with a scoring-only normalized view, corpus-IDF lexical evidence, query coverage gating, and lower utility for questions and acknowledgement messages.
- Prevented questions from becoming Hebbian graph seeds or reinforcement targets in content-aware mode.
- Quarantined plugin-generated context, skill catalogs, and agent instructions before the SQLite candidate limit; original records remain available for audit.
- Excluded generated runtime-memory snapshots from observation and compaction while allowing clean official continuity checkpoints to be re-compacted.
- Resolved the compaction backend from the running packaged DSH Desktop host, preferring `app.asar` over potentially stale unpacked resources. Non-Desktop installations continue to use the installed peer package.
- Added retrieval scoring metadata to `RetrievalTrace` and benchmark output.
- Added a deterministic 96-round long-dialogue fixture, clean-SQLite guard, DSH execution driver, strict JSON field scorer, and read-only full-run auditor.

### Validation

- 31 unit and regression tests pass, together with build and typecheck.
- A new-session, new-database DSH Desktop run completed 114 model turns and 96 interference rounds without retry or tool-call events.
- `/compact` replaced 323 history items. Four held-out facts were absent from the active surface and were later selected at rank 1 and delivered through fresh memory windows.
- Human content review found all 8 pre-compaction and all 8 post-compaction fields present. The frozen strict scorer reported 3/8 and 2/8 because the model used unregistered JSON aliases, a generic suffix, and split schedule fields. Both measurements are retained; the human review is not presented as an automatic benchmark score.

See [docs/V0.2.1_VALIDATION.md](docs/V0.2.1_VALIDATION.md) for scope and limitations.

### Known limitations

- Early testing only; not production-ready.
- The token budget bounds only the REMI memory contribution, not the full model request.
- No validated cross-session memory, fact supersession/deletion lifecycle, provider-independent semantic embedding, or demonstrated cost reduction.
- Hebbian and affect components have not shown independent causal benefit in controlled model ablations.
- DSH is a developer preview and may introduce breaking compatibility changes.
