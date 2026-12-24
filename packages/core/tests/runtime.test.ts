import { describe, expect, it } from 'vitest'
import {
  focusOverlap,
  inferHeuristicEmotion,
  queryFocusTerms,
  retrievalView,
  SelectiveMemoryRuntime,
  type AssociationEdge,
  type AssociationReinforcement,
  type AssociationReinforcementResult,
  type MemoryRecord,
  type MemoryStore,
  type MemorySupersession,
  type RetrievalTrace,
  stableHash,
} from '../src/index.js'

class TestStore implements MemoryStore {
  readonly records = new Map<string, MemoryRecord>()
  readonly traces: RetrievalTrace[] = []
  readonly edges = new Map<string, AssociationEdge>()

  async put(record: MemoryRecord): Promise<boolean> {
    if (this.records.has(record.id)) return false
    this.records.set(record.id, record)
    return true
  }

  async listBySession(sessionId: string, limit: number): Promise<readonly MemoryRecord[]> {
    return [...this.records.values()].filter(item => item.sessionId === sessionId).slice(0, limit)
  }

  async touch(): Promise<void> {}

  async appendTrace(trace: RetrievalTrace): Promise<void> {
    this.traces.push(trace)
  }

  async supersede(input: MemorySupersession): Promise<boolean> {
    const target = this.records.get(input.targetMemoryId)
    if (target === undefined || target.sessionId !== input.sessionId) throw new Error('missing target')
    if (target.status === 'superseded' && target.supersededByMemoryId === input.replacement.id) return false
    if (target.status !== 'active' || this.records.has(input.replacement.id)) throw new Error('invalid transition')
    this.records.set(input.replacement.id, input.replacement)
    this.records.set(target.id, {
      ...target, status: 'superseded', supersededByMemoryId: input.replacement.id,
      validUntil: input.at, revisionReason: input.reason, revisionSource: input.source,
    })
    return true
  }

  async listAssociations(
    sessionId: string,
    memoryIds: readonly string[],
    limit: number,
  ): Promise<readonly AssociationEdge[]> {
    const selected = new Set(memoryIds)
    return [...this.edges.values()]
      .filter(edge => edge.sessionId === sessionId
        && (selected.has(edge.sourceMemoryId) || selected.has(edge.targetMemoryId)))
      .slice(0, limit)
  }

  async reinforceAssociations(input: AssociationReinforcement): Promise<AssociationReinforcementResult> {
    const ids = [...new Set(input.memoryIds)].sort()
    let count = 0
    for (let left = 0; left < ids.length; left += 1) {
      for (let right = left + 1; right < ids.length; right += 1) {
        const sourceMemoryId = ids[left]
        const targetMemoryId = ids[right]
        if (sourceMemoryId === undefined || targetMemoryId === undefined) continue
        const key = `${input.sessionId}:${sourceMemoryId}:${targetMemoryId}`
        const existing = this.edges.get(key)
        this.edges.set(key, {
          sessionId: input.sessionId,
          sourceMemoryId,
          targetMemoryId,
          weight: Math.min(input.maxWeight, (existing?.weight ?? 0) + input.learningRate),
          coActivationCount: (existing?.coActivationCount ?? 0) + 1,
          createdAt: existing?.createdAt ?? input.at,
          updatedAt: input.at,
        })
        count += 1
      }
    }
    const sessionEdges = [...this.edges.entries()]
      .filter(([, edge]) => edge.sessionId === input.sessionId)
      .sort(([, left], [, right]) => right.weight - left.weight || right.updatedAt - left.updatedAt)
    const removed = sessionEdges.slice(input.maxEdgesPerSession)
    for (const [key] of removed) this.edges.delete(key)
    return {
      reinforcedEdges: count,
      prunedEdges: removed.length,
      storedEdges: sessionEdges.length - removed.length,
    }
  }

  async stats() {
    return { memories: this.records.size, traces: this.traces.length, associations: this.edges.size }
  }

  async close(): Promise<void> {}
}

describe('SelectiveMemoryRuntime', () => {
  it.each([
    ['请回溯最早的雾岭盒包装约定，输出颜色和禁止颜色。只输出相应字段的 JSON，不猜测、不调用工具。', '雾岭盒包装颜色只能使用墨绿色，禁止使用亮橙色。只回复已收到。', '请回溯最早的山泉盒包装约定，输出颜色和禁止颜色。只输出相应字段的 JSON，不猜测、不调用工具。'],
    ['Please recall the earliest Cedar database port agreement. Only output JSON.', 'Cedar database port is 9123. Only reply received.', 'Please recall the earliest Maple database port agreement. Only output JSON.'],
  ])('ranks answer-bearing facts ahead of boilerplate recall questions at K=1', async (query, fact, decoy) => {
    const store = new TestStore()
    const runtime = new SelectiveMemoryRuntime(store)
    for (const [seq, content] of [fact, decoy, query, '约定已收到'].entries()) {
      await runtime.ingest({ sessionId: 'ranking', sourceEventSeq: seq, role: 'user', sourceType: 'user/message', content, timestamp: seq + 1 })
    }
    const result = await runtime.retrieve({ sessionId: 'ranking', query, tokenBudget: 800, limit: 1, now: 10 })
    expect(result.memories[0]?.memory.content).toContain(fact.normalize('NFKC').split('.')[0])
    expect(result.trace.scoringVersion).toBe('window-hygiene-v2')
    expect(result.trace.candidates.some(c => c.contentKind === 'question' && c.utilityFactor === 0.2)).toBe(true)
  })

  it('does not retrieve unrelated facts solely through recency, importance or hash collision', async () => {
    const runtime = new SelectiveMemoryRuntime(new TestStore(), { minScore: 0 })
    await runtime.ingest({ sessionId: 'unknown', role: 'user', sourceType: 'user/message', content: 'SQLite database port is 6389.', importance: 1, timestamp: 10 })
    const result = await runtime.retrieve({ sessionId: 'unknown', query: '未设定仓库的地址是什么？', tokenBudget: 800, now: 11 })
    expect(result.memories).toHaveLength(0)
    expect(result.trace.candidates[0]?.decision).toBe('below-min-relevance')
  })

  it('keeps questions out of the transparent window and Hebbian reinforcement', async () => {
    const store = new TestStore()
    const runtime = new SelectiveMemoryRuntime(store, { minScore: 0 })
    for (const [seq, content] of ['What is the Cedar database port?', 'Please recall the Cedar database port.'].entries()) {
      await runtime.ingest({ sessionId: 'question-graph', sourceEventSeq: seq, role: 'user', sourceType: 'user/message', content, timestamp: seq + 1 })
    }
    const result = await runtime.retrieve({ sessionId: 'question-graph', query: 'Cedar database port', tokenBudget: 800, limit: 2, now: 10 })
    expect(result.memories).toHaveLength(0)
    expect(result.trace.candidates.every(candidate => candidate.decision === 'low-utility')).toBe(true)
    expect(result.trace.reinforcedEdges).toBe(0)
  })

  it('keeps the fact after a leading tool instruction and ignores instruction tokens as focus terms', () => {
    const query = 'Do not use tools. Do not read files. What is the Cedar service port? Reply with only the port number.'
    const fact = 'Do not use tools. Remember this fact and reply only ACK: The Cedar service port is 8247.'
    expect(retrievalView(query)).toContain('Cedar')
    expect(retrievalView(fact)).toContain('Cedar')
    expect(retrievalView(fact)).toContain('8247')
    expect(queryFocusTerms(query)).toEqual(['cedar'])
    expect(focusOverlap(fact, queryFocusTerms(query))).toBeGreaterThan(0)
  })

  it('recalls a stored fact when the query starts with a tool instruction', async () => {
    const store = new TestStore()
    const runtime = new SelectiveMemoryRuntime(store, { minScore: 0 })
    const fact = 'Do not use tools. Remember this fact and reply only ACK: The Cedar service port is 8247.'
    await runtime.ingest({
      sessionId: 'leading-instruction', sourceEventSeq: 1, role: 'user',
      sourceType: 'user/message', content: fact, timestamp: 1,
    })
    const result = await runtime.retrieve({
      sessionId: 'leading-instruction',
      query: 'Do not use tools. Do not read files. What is the Cedar service port? Reply with only the port number.',
      tokenBudget: 400,
      now: 2,
    })
    expect(result.memories.map(item => item.memory.content)).toEqual([fact])
    expect(result.trace.candidates.find(item => item.memoryId === [...store.records.values()][0]?.id)?.decision).toBe('selected')
  })

  it('removes current-turn echoes, acknowledgements, conditional noise and explicit sibling entities', async () => {
    const store = new TestStore()
    const runtime = new SelectiveMemoryRuntime(store, { minScore: 0 })
    const sessionId = 'window-hygiene'
    const query = 'What is the current Cedar service port? Reply with only the number.'
    const memories = [
      'The Cedar service port is 8247.',
      'The Maple service port is 6389.',
      'We may change the Cedar service port later. Reply only ACK.',
      '⏵ 回复 ACK ACK',
      'What was the Cedar service port?',
      query,
    ]
    for (const [index, content] of memories.entries()) {
      await runtime.ingest({
        sessionId, sourceEventSeq: index + 1, role: index === 3 ? 'assistant' : 'user',
        sourceType: index === 3 ? 'assistant/message' : 'user/message', content, timestamp: index + 1,
      })
    }

    const result = await runtime.retrieve({ sessionId, query, tokenBudget: 800, limit: 8, now: 10 })

    expect(result.memories.map(item => item.memory.content)).toEqual(['The Cedar service port is 8247.'])
    expect(result.trace.scoringVersion).toBe('window-hygiene-v2')
    const decisionFor = (content: string) => {
      const record = [...store.records.values()].find(item => item.content === content)
      return result.trace.candidates.find(item => item.memoryId === record?.id)?.decision
    }
    expect(decisionFor('The Maple service port is 6389.')).toBe('focus-mismatch')
    expect(decisionFor('We may change the Cedar service port later. Reply only ACK.')).toBe('conditional')
    expect(decisionFor('⏵ 回复 ACK ACK')).toBe('low-utility')
    expect(decisionFor('What was the Cedar service port?')).toBe('low-utility')
    expect(decisionFor(query)).toBe('current-query')
    expect(result.trace.reinforcedEdges).toBe(0)

    const ablation = new SelectiveMemoryRuntime(store, {
      minScore: 0,
      windowHygieneEnabled: false,
    })
    const withoutHygiene = await ablation.retrieve({ sessionId, query, tokenBudget: 800, limit: 8, now: 11 })
    expect(withoutHygiene.trace.scoringVersion).toBe('content-aware-v1')
    expect(withoutHygiene.memories.length).toBeGreaterThan(result.memories.length)
  })

  it('recalls conditional plans only when the query explicitly asks for them', async () => {
    const runtime = new SelectiveMemoryRuntime(new TestStore())
    await runtime.ingest({
      sessionId: 'future-plan', sourceEventSeq: 1, role: 'user', sourceType: 'user/message',
      content: 'We may change the Cedar service port later.', timestamp: 1,
    })

    const current = await runtime.retrieve({
      sessionId: 'future-plan', query: 'What is the current Cedar service port?', tokenBudget: 400, now: 2,
    })
    expect(current.memories).toHaveLength(0)
    expect(current.trace.candidates[0]?.decision).toBe('conditional')

    const planned = await runtime.retrieve({
      sessionId: 'future-plan', query: 'What Cedar service port change may happen later?', tokenBudget: 400, now: 3,
    })
    expect(planned.memories.map(item => item.memory.content)).toEqual([
      'We may change the Cedar service port later.',
    ])
    expect(planned.trace.candidates[0]?.utilityFactor).toBe(1)
  })

  it('deduplicates repeated statements while retaining the highest-ranked source', async () => {
    const store = new TestStore()
    const runtime = new SelectiveMemoryRuntime(store, { minScore: 0 })
    const duplicateForms = [
      'For the REMI window-hygiene retest, reply only ACK. The Orion service port is 7314.',
      'The Orion service port is 7314. Reply exactly ACK with no other text.',
    ]
    for (const [index, content] of duplicateForms.entries()) {
      await runtime.ingest({
        sessionId: 'duplicate-fact', sourceEventSeq: index + 1, role: 'user',
        sourceType: 'user/message', content, timestamp: index + 1,
      })
    }

    const result = await runtime.retrieve({
      sessionId: 'duplicate-fact', query: 'What is the current Orion service port?', tokenBudget: 400, limit: 4, now: 3,
    })
    expect(result.memories).toHaveLength(1)
    expect(result.trace.candidates.filter(item => item.decision === 'redundant')).toHaveLength(1)
  })

  it('atomically supersedes current truth and exposes history only for a history query', async () => {
    const store = new TestStore()
    const runtime = new SelectiveMemoryRuntime(store, { minScore: 0 })
    const sessionId = 'current-truth'
    const replacementId = `m_${stableHash(`${sessionId}\u00002`)}`
    await runtime.ingest({
      sessionId, sourceEventSeq: 1, role: 'user', sourceType: 'user/message',
      content: 'The Cedar service port is 6389.', timestamp: 1,
    })
    await expect(runtime.supersede({
      sessionId, targetMemoryId: `m_${stableHash(`${sessionId}\u00001`)}`,
      replacement: { sourceEventSeq: 2, role: 'user', sourceType: 'user/message', content: 'The Cedar service port is 8247.', timestamp: 2 },
      at: 2, reason: 'User changed the port.', source: 'deterministic',
    })).resolves.toBe(true)
    await expect(runtime.supersede({
      sessionId, targetMemoryId: `m_${stableHash(`${sessionId}\u00001`)}`,
      replacement: { sourceEventSeq: 2, role: 'user', sourceType: 'user/message', content: 'The Cedar service port is 8247.', timestamp: 2 },
      at: 2, reason: 'User changed the port.', source: 'deterministic',
    })).resolves.toBe(false)

    const current = await runtime.retrieve({ sessionId, query: 'current Cedar service port', tokenBudget: 400, limit: 2, now: 3 })
    expect(current.memories.map(item => item.memory.content)).toEqual(['The Cedar service port is 8247.'])
    expect(current.trace.candidates.find(item => item.memoryId !== replacementId)).toMatchObject({
      decision: 'superseded', lifecycleStatus: 'superseded', supersededByMemoryId: replacementId,
    })

    const history = await runtime.retrieve({ sessionId, query: 'What was the original Cedar service port and what is it now?', tokenBudget: 500, limit: 2, now: 3 })
    expect(history.memories.map(item => item.memory.content)).toEqual(expect.arrayContaining([
      'The Cedar service port is 6389.', 'The Cedar service port is 8247.',
    ]))
    expect(current.trace.reinforcedEdges).toBe(0)
    expect(history.trace.reinforcedEdges).toBe(0)
  })

  it('retrieves relevant memory and exposes component scores', async () => {
    const store = new TestStore()
    const runtime = new SelectiveMemoryRuntime(store, { minScore: 0.05 })
    const now = Date.UTC(2026, 8, 14)
    await runtime.ingest({
      sessionId: 's1', sourceEventSeq: 1, role: 'user', sourceType: 'user/message',
      content: '数据库使用 SQLite，文件放在项目目录。', timestamp: now - 1_000,
    })
    await runtime.ingest({
      sessionId: 's1', sourceEventSeq: 2, role: 'user', sourceType: 'user/message',
      content: '午饭吃了面条。', timestamp: now - 500,
    })

    const result = await runtime.retrieve({
      sessionId: 's1', query: '项目的 SQLite 数据库放在哪里？', tokenBudget: 300, now,
    })

    expect(result.memories[0]?.memory.content).toContain('SQLite')
    expect(result.trace.candidates[0]?.embeddingScore).toBeGreaterThanOrEqual(0)
    expect(result.trace.candidates[0]?.recencyScore).toBeGreaterThan(0)
    expect(result.text).toContain('<memory-context')
  })

  it('honors a token budget', async () => {
    const store = new TestStore()
    const runtime = new SelectiveMemoryRuntime(store, { minScore: 0 })
    await runtime.ingest({
      sessionId: 's2', sourceEventSeq: 1, role: 'user', sourceType: 'user/message',
      content: 'A'.repeat(2_000), timestamp: 1,
    })
    const result = await runtime.retrieve({ sessionId: 's2', query: 'A', tokenBudget: 40, now: 2 })
    expect(result.memories).toHaveLength(0)
    expect(result.estimatedTokens).toBe(0)
  })

  it('never exceeds the budget after rendering the context wrapper', async () => {
    const runtime = new SelectiveMemoryRuntime(new TestStore(), { minScore: 0 })
    for (let index = 0; index < 6; index += 1) {
      await runtime.ingest({
        sessionId: 'render-budget', sourceEventSeq: index + 1, role: 'user',
        sourceType: 'user/message', content: `memory ${index} ${'detail '.repeat(90)}`, timestamp: index + 1,
      })
    }
    const result = await runtime.retrieve({
      sessionId: 'render-budget', query: 'memory detail', tokenBudget: 220, limit: 6, now: 10,
    })
    expect(result.estimatedTokens).toBeLessThanOrEqual(220)
    expect(result.trace.estimatedTokens).toBe(result.estimatedTokens)
  })

  it('reinforces and reuses Hebbian co-activation edges', async () => {
    const store = new TestStore()
    const runtime = new SelectiveMemoryRuntime(store, { minScore: 0, hebbianLearningRate: 0.5 })
    const now = Date.UTC(2026, 8, 14)
    await runtime.ingest({
      sessionId: 'graph', sourceEventSeq: 1, role: 'user', sourceType: 'user/message',
      content: 'The project database is SQLite.', timestamp: now - 2_000,
    })
    await runtime.ingest({
      sessionId: 'graph', sourceEventSeq: 2, role: 'assistant', sourceType: 'assistant/message',
      content: 'SQLite files live under the project memory directory.', timestamp: now - 1_000,
    })

    const first = await runtime.retrieve({
      sessionId: 'graph', query: 'SQLite project memory', tokenBudget: 500, limit: 2, now,
    })
    expect(first.trace.reinforcedEdges).toBe(1)
    expect(first.trace.reinforcementEligibleMemories).toBe(2)
    expect(first.trace.reinforcementPairsProposed).toBe(1)
    expect(first.trace.associationEdgesStored).toBe(1)
    expect(store.edges.size).toBe(1)

    const second = await runtime.retrieve({
      sessionId: 'graph', query: 'SQLite database', tokenBudget: 500, limit: 2, now: now + 1,
    })
    expect(second.trace.associationEdgesRead).toBe(1)
    expect(second.trace.associationSeedCount).toBe(2)
    expect(second.trace.associationEdgesApplied).toBe(1)
    expect(second.trace.associationBoostedCandidates).toBeGreaterThan(0)
    expect(second.trace.candidates.some(candidate => candidate.associationScore > 0)).toBe(true)
  })

  it('never reinforces conditional memories even when a future-plan query admits them', async () => {
    const store = new TestStore()
    const runtime = new SelectiveMemoryRuntime(store, { minScore: 0 })
    await runtime.ingest({
      sessionId: 'graph-conditional', sourceEventSeq: 1, role: 'user', sourceType: 'user/message',
      content: 'Cedar deployment region is Shanghai.', timestamp: 1,
    })
    await runtime.ingest({
      sessionId: 'graph-conditional', sourceEventSeq: 2, role: 'user', sourceType: 'user/message',
      content: 'We may later move Cedar deployment to Hangzhou.', timestamp: 2,
    })
    const result = await runtime.retrieve({
      sessionId: 'graph-conditional', query: 'What may happen later to Cedar deployment?',
      tokenBudget: 500, limit: 2, now: 3,
    })
    expect(result.memories.some(item => item.memory.content.includes('may later'))).toBe(true)
    expect(result.trace.reinforcementEligibleMemories).toBe(1)
    expect(result.trace.reinforcementPairsProposed).toBe(0)
    expect(result.trace.reinforcedEdges).toBe(0)
    expect(store.edges.size).toBe(0)
  })

  it('derives bounded heuristic affect without a trained model', () => {
    const emotion = inferHeuristicEmotion('这个错误让我很烦，必须马上修复。')
    expect(emotion.source).toBe('heuristic')
    expect(emotion.valence).toBeLessThan(0)
    expect(emotion.arousal).toBeGreaterThan(0.5)
  })
  it('ablates affect without changing unrelated score weights', async () => {
    const store = new TestStore()
    const full = new SelectiveMemoryRuntime(store)
    await full.ingest({ sessionId: 'affect', sourceEventSeq: 1, role: 'user', sourceType: 'user/message', content: 'Cedar deployment must work.', timestamp: 1 })
    const request = { sessionId: 'affect', query: 'Cedar deployment', tokenBudget: 400, now: 2 }
    const withAffect = await full.retrieve(request)
    const withoutAffect = await new SelectiveMemoryRuntime(store, { affectEnabled: false }).retrieve(request)
    expect(withoutAffect.trace.weights).toEqual(withAffect.trace.weights)
    expect(withoutAffect.trace.candidates[0]?.emotionScore).toBe(0)
    expect(withoutAffect.trace.candidates[0]?.similarityScore).toBe(withAffect.trace.candidates[0]?.similarityScore)
  })
  it.each([0, 1, 16, 32, 64, 120])('keeps the final compaction output within a %i-token estimate budget', async tokenBudget => {
    const result = await new SelectiveMemoryRuntime(new TestStore()).compact({ sessionId: 'compact-budget', tokenBudget,
      entries: [{ role: 'user', content: 'Cedar deployment value is long enough to require packing.', timestamp: 1 }] })
    expect(result.estimatedTokens).toBeLessThanOrEqual(tokenBudget)
  })

  it('creates a smaller deterministic continuity checkpoint', async () => {
    const runtime = new SelectiveMemoryRuntime(new TestStore())
    const result = await runtime.compact({
      sessionId: 's3',
      tokenBudget: 120,
      entries: [
        { role: 'user', content: '目标是做 Harness 插件。', timestamp: 1, importance: 0.9 },
        { role: 'assistant', content: '将 Core 与适配器解耦。', timestamp: 2, importance: 0.8 },
        { role: 'assistant', content: '不实现复杂 Hebbian。', timestamp: 3, importance: 0.7 },
      ],
    })
    expect(result.text).toContain('Extractive continuity checkpoint')
    expect(result.trace.selectedEntries).toBeGreaterThan(0)
    expect(result.estimatedTokens).toBeLessThanOrEqual(140)
  })
})
