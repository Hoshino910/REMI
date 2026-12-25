import { describe, it, expect } from 'vitest'
import { SqliteMemoryStore } from '@dsh-memory/store-sqlite'
import { MemoryManager, parseManagerRequest } from '../src/index.js'

describe('local memory manager', () => {
  it('requires explicit writes and previews retrieval without changing access, traces or graph', async () => {
    const store = new SqliteMemoryStore({ filename: ':memory:' })
    try {
      const manager = new MemoryManager(store)
      const request = { operation: 'write' as const, memory: { sessionId: 'a', sourceEventSeq: 1,
        role: 'user' as const, sourceType: 'manual', content: 'Cedar service port is 8247.', timestamp: 1 } }
      await expect(manager.execute(request)).rejects.toThrow('write')
      expect(await manager.execute(request, true)).toEqual({ inserted: true })
      const before = await store.stats()
      await manager.execute({ operation: 'recall', request: { sessionId: 'a', query: 'Cedar service port', tokenBudget: 400 } })
      expect(await store.stats()).toEqual(before)
      expect((await store.listBySession('a', 1))[0]?.accessCount).toBe(0)
    } finally { await store.close() }
  })
  it('inspects continuity, provenance and reviewable consolidation proposals', async () => {
    const store = new SqliteMemoryStore({ filename: ':memory:' })
    try {
      const manager = new MemoryManager(store)
      await manager.execute({ operation: 'write', memory: { sessionId: 'a', sourceEventSeq: 1,
        role: 'user', sourceType: 'manual', content: 'Cedar service port is 6389.', timestamp: 1 } }, true)
      await manager.execute({ operation: 'write', memory: { sessionId: 'a', sourceEventSeq: 2,
        role: 'user', sourceType: 'manual', content: 'Cedar service port is 8247.', timestamp: 2 } }, true)
      const card = await manager.execute({ operation: 'card', sessionId: 'a' }) as { card: { rendered: string } | null }
      expect(card.card?.rendered.length).toBeGreaterThan(0)
      const preview = await manager.execute({ operation: 'consolidation-preview', sessionId: 'a' }) as { applied: boolean; proposals: unknown[] }
      expect(preview.applied).toBe(false)
      const stored = await manager.execute({ operation: 'consolidate', sessionId: 'a' }, true) as { stored: number; proposals: Array<{ id: string }> }
      expect(stored.proposals.length).toBeGreaterThan(0)
      const inspect = await manager.execute({ operation: 'inspect', sessionId: 'a' }) as { html: string; memories: Array<{ provenance: { sourceQuote: string } }> }
      expect(inspect.html).toContain('REMI read-only inspector')
      expect(inspect.memories[0]?.provenance.sourceQuote.length).toBeGreaterThan(0)
      if (stored.proposals[0] !== undefined) {
        await expect(manager.execute({ operation: 'reject-proposal', sessionId: 'a', proposalId: stored.proposals[0].id })).rejects.toThrow('write')
        expect(await manager.execute({ operation: 'reject-proposal', sessionId: 'a', proposalId: stored.proposals[0].id }, true))
          .toMatchObject({ updated: true, status: 'rejected' })
      }
      expect((await store.listBySession('a', 10)).every(record => record.status === 'active')).toBe(true)
    } finally { await store.close() }
  })
  it.each([
    { operation: 'forget', request: { sessionId: 'a', memoryIds: ['x'], mode: 'oops' } },
    { operation: 'recall', request: { sessionId: 'a', query: 'q', tokenBudget: -1 } },
    { operation: 'bind', sessionId: 'a', scope: { ownerId: '', projectId: 'p' } },
    { operation: 'eval' },
  ])('rejects malformed JSON boundary %#', value => { expect(() => parseManagerRequest(value)).toThrow() })
})
