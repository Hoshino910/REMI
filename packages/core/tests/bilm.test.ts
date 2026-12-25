import { describe, expect, it } from 'vitest'
import {
  assembleRuntimeContext,
  cjkNgramSimilarity,
  kadaneDial,
  offlineHybridEmbedding,
  proposeConsolidations,
  hashedEmbedding,
  cosineSimilarity,
  selectTemporalSegments,
  SelectiveMemoryRuntime,
  updateContinuityCard,
  type MemoryRecord,
  type MemoryStore,
  type RetrievalTrace,
} from '../src/index.js'

class TestStore implements MemoryStore {
  readonly records = new Map<string, MemoryRecord>()
  async put(record: MemoryRecord): Promise<boolean> {
    if (this.records.has(record.id)) return false
    this.records.set(record.id, record)
    return true
  }
  async listBySession(sessionId: string, limit: number): Promise<readonly MemoryRecord[]> {
    return [...this.records.values()].filter(item => item.sessionId === sessionId).slice(0, limit)
  }
  async touch(): Promise<void> {}
  async appendTrace(_trace: RetrievalTrace): Promise<void> {}
  async stats() { return { memories: this.records.size, traces: 0, associations: 0 } }
  async close(): Promise<void> {}
}

describe('KadaneDial', () => {
  it('selects contiguous high-relevance spans and keeps temporal order', () => {
    const scores = [0.1, 0.2, 0.9, 0.85, 0.88, 0.1, 0.05, 0.7, 0.75, 0.1]
    const spans = kadaneDial(scores, { tau: 0.3, theta: 0.5 })
    const covered = new Set(spans.flatMap(span => Array.from({ length: span.end - span.start + 1 }, (_, i) => span.start + i)))
    expect(covered.has(2) && covered.has(3)).toBe(true)
    const selected = selectTemporalSegments(scores.map((score, index) => ({ item: index, score, time: index })), { tau: 0.3, theta: 0.5 })
    expect(selected).toEqual([...selected].sort((a, b) => a - b))
  })
})

describe('continuity card and assembler', () => {
  it('renders a compact card and keeps the stable framing identical across turns', () => {
    const first = updateContinuityCard({
      sessionId: 's', role: 'user', timestamp: 1,
      content: '我喜欢浅烘咖啡。必须记住预算是 200。还没决定买哪款。',
    })
    const second = updateContinuityCard({
      sessionId: 's', role: 'user', timestamp: 2,
      content: '回到咖啡选购，耶加雪菲怎么样？',
      previous: first,
    })
    expect(first?.rendered.length).toBeLessThanOrEqual(200)
    expect(first?.preferences.join(' ')).toContain('浅烘')
    expect(first?.constraints.join(' ')).toMatch(/200|预算/)
    const left = assembleRuntimeContext({ card: first, memoriesText: '<memory-context>a</memory-context>' })
    const right = assembleRuntimeContext({ card: second, memoriesText: '<memory-context>b</memory-context>' })
    expect(left.stablePrefix).toBe(right.stablePrefix)
    expect(left.variableRegion).not.toBe(right.variableRegion)
    expect(left.text).toContain('<continuity-card')
  })
})

describe('offline CJK hybrid retrieval', () => {
  it('scores related Chinese entities above unrelated hashed collisions', () => {
    const query = '耶加雪菲什么风味'
    const related = '推荐埃塞俄比亚耶加雪菲，果酸明亮。'
    const unrelated = '午饭吃了面条。'
    expect(cjkNgramSimilarity(query, related)).toBeGreaterThan(cjkNgramSimilarity(query, unrelated))
    expect(cosineSimilarity(offlineHybridEmbedding(query), offlineHybridEmbedding(related)))
      .toBeGreaterThan(cosineSimilarity(hashedEmbedding(query), hashedEmbedding(unrelated)))
  })

  it('recalls a Chinese coffee fact offline without API keys', async () => {
    const runtime = new SelectiveMemoryRuntime(new TestStore(), { minScore: 0.05 })
    await runtime.ingest({ sessionId: 'zh', sourceEventSeq: 1, role: 'user', sourceType: 'user/message', content: '推荐埃塞俄比亚耶加雪菲，果酸明亮。', timestamp: 1 })
    await runtime.ingest({ sessionId: 'zh', sourceEventSeq: 2, role: 'user', sourceType: 'user/message', content: '午饭吃了面条。', timestamp: 2 })
    const result = await runtime.retrieve({ sessionId: 'zh', query: '耶加雪菲什么风味', tokenBudget: 400, now: 3 })
    expect(result.memories[0]?.memory.content).toContain('耶加雪菲')
    expect(result.memories[0]?.memory.metadata.sourceQuote).toContain('耶加雪菲')
  })
})

describe('tool hygiene and consolidation', () => {
  it('does not ingest noisy tool dumps as personal memories', async () => {
    const store = new TestStore()
    const runtime = new SelectiveMemoryRuntime(store)
    await expect(runtime.ingest({
      sessionId: 'tools', role: 'tool', sourceType: 'tool/result', timestamp: 1,
      content: `<html><body>${'https://example.com/a '.repeat(20)}${'page '.repeat(300)}</body></html>`,
    })).resolves.toBe(false)
    await expect(runtime.ingest({
      sessionId: 'tools', role: 'user', sourceType: 'user/message', timestamp: 2,
      content: '我喜欢浅烘咖啡。',
    })).resolves.toBe(true)
  })

  it('proposes conflicts without mutating originals', () => {
    const records: MemoryRecord[] = [
      {
        id: 'a', sessionId: 'c', role: 'user', sourceType: 'user/message', content: 'Cedar service port is 6389.',
        contentHash: 'a', embedding: [], importance: 0.7, status: 'active', validFrom: 1, createdAt: 1,
        lastAccessedAt: 1, accessCount: 0, estimatedTokens: 8, metadata: {},
      },
      {
        id: 'b', sessionId: 'c', role: 'user', sourceType: 'user/message', content: 'Cedar service port is 8247.',
        contentHash: 'b', embedding: [], importance: 0.7, status: 'active', validFrom: 2, createdAt: 2,
        lastAccessedAt: 2, accessCount: 0, estimatedTokens: 8, metadata: {},
      },
    ]
    const proposals = proposeConsolidations('c', records, 3)
    expect(proposals.some(item => item.kind === 'conflict')).toBe(true)
    expect(records.every(item => item.status === 'active')).toBe(true)
  })
})
