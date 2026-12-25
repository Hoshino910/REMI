import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { continuityScopeKey, proposeConsolidations, SelectiveMemoryRuntime } from '@dsh-memory/core'
import { SqliteMemoryStore } from '../src/index.js'

const stores: SqliteMemoryStore[] = []
const dirs: string[] = []

afterEach(async () => {
  await Promise.all(stores.splice(0).map(store => store.close()))
  for (const directory of dirs.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe('schema v5', () => {
  it('migrates a v4 database without losing memories and stores cards, provenance and proposals', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'remi-v4-'))
    dirs.push(directory)
    const filename = join(directory, 'memory.sqlite')
    const legacy = new DatabaseSync(filename)
    legacy.exec(`
      CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
      INSERT INTO schema_meta VALUES ('schema_version', '4');
      CREATE TABLE memories (
        id TEXT PRIMARY KEY, session_id TEXT NOT NULL, source_event_seq INTEGER,
        role TEXT NOT NULL, source_type TEXT NOT NULL, content TEXT NOT NULL,
        content_hash TEXT NOT NULL, embedding BLOB NOT NULL, importance REAL NOT NULL,
        emotion_json TEXT, status TEXT NOT NULL DEFAULT 'active',
        supersedes_memory_id TEXT, superseded_by_memory_id TEXT,
        valid_from INTEGER NOT NULL DEFAULT 0, valid_until INTEGER,
        revision_reason TEXT, revision_source TEXT,
        created_at INTEGER NOT NULL, last_accessed_at INTEGER NOT NULL,
        access_count INTEGER NOT NULL DEFAULT 0, estimated_tokens INTEGER NOT NULL,
        metadata_json TEXT NOT NULL
      ) STRICT;
    `)
    legacy.prepare('INSERT INTO memories VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      'm_keep', 's4', 1, 'user', 'user/message', 'Keep the Cedar port 8247.',
      'hash', new Uint8Array(new Float32Array([1]).buffer), 0.8, null, 'active',
      null, null, 10, null, null, null, 10, 10, 0, 8, '{}',
    )
    legacy.close()

    const store = new SqliteMemoryStore({ filename })
    stores.push(store)
    expect(await store.schemaVersion()).toBe(5)
    const kept = await store.listBySession('s4', 10)
    expect(kept[0]).toMatchObject({ id: 'm_keep', content: 'Keep the Cedar port 8247.' })
    expect(kept[0]?.metadata.sourceQuote).toContain('Cedar')

    const runtime = new SelectiveMemoryRuntime(store, { minScore: 0 })
    await runtime.ingest({
      sessionId: 's4', sourceEventSeq: 2, role: 'user', sourceType: 'user/message',
      content: '我喜欢浅烘。必须记住预算 200。', timestamp: 20, metadata: { sourceTurn: 3 },
    })
    const card = await store.getContinuityCard(continuityScopeKey('s4'))
    expect(card?.rendered.length).toBeGreaterThan(0)
    expect(card?.sourceTurn).toBe(3)

    await store.markCompaction('s4', 21)
    expect(await store.consumeCompactionReinjection('s4')).toBe(true)
    expect(await store.consumeCompactionReinjection('s4')).toBe(false)
    expect((await store.listPinnedMemories('s4', 4)).some(item => item.content.includes('预算'))).toBe(true)

    const records = await store.listBySession('s4', 20)
    for (const proposal of proposeConsolidations('s4', records, 22)) {
      await store.putConsolidationProposal(proposal)
    }
    const listed = await store.listConsolidationProposals('s4')
    if (listed[0] !== undefined) {
      expect(await store.resolveConsolidationProposal(listed[0].id, 'rejected', 23)).toBe(true)
    }
  })
})
