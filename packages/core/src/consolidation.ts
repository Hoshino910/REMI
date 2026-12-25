import { retrievalView } from './ranking.js'
import { cjkNgramSimilarity } from './embedding.js'
import { lexicalSimilarity, normalizeText, stableHash } from './similarity.js'
import type { MemoryRecord } from './types.js'

export type ConsolidationKind = 'duplicate' | 'pattern' | 'conflict'
export type ConsolidationStatus = 'pending' | 'approved' | 'rejected'

export interface ConsolidationProposal {
  readonly id: string
  readonly sessionId: string
  readonly kind: ConsolidationKind
  readonly status: ConsolidationStatus
  readonly summary: string
  readonly sourceMemoryIds: readonly string[]
  readonly evidence: readonly string[]
  readonly createdAt: number
  readonly resolvedAt?: number
}

const VALUE_FACT = /(.{2,40}?)(?:是|为|is|=|:|：)\s*([^\s。.!?]{1,32})/iu

function distinctive(content: string): string {
  return retrievalView(content).toLocaleLowerCase('en-US')
}

function similar(left: string, right: string): number {
  return Math.max(lexicalSimilarity(left, right), cjkNgramSimilarity(left, right))
}

function factParts(content: string): { subject: string; value: string } | undefined {
  const match = VALUE_FACT.exec(normalizeText(content))
  if (match?.[1] === undefined || match[2] === undefined) return undefined
  return { subject: normalizeText(match[1]).toLocaleLowerCase('en-US'), value: normalizeText(match[2]) }
}

export function proposeConsolidations(
  sessionId: string,
  records: readonly MemoryRecord[],
  now = Date.now(),
): ConsolidationProposal[] {
  const active = records.filter(record => record.status === 'active' && record.role !== 'tool')
  const proposals: ConsolidationProposal[] = []
  const seen = new Set<string>()

  const add = (kind: ConsolidationKind, ids: readonly string[], summary: string, evidence: readonly string[]) => {
    const sourceMemoryIds = [...ids].sort()
    const id = `cp_${stableHash(`${sessionId}\u0000${kind}\u0000${sourceMemoryIds.join(',')}`)}`
    if (seen.has(id) || sourceMemoryIds.length < 2) return
    seen.add(id)
    proposals.push({
      id, sessionId, kind, status: 'pending', summary, sourceMemoryIds, evidence, createdAt: now,
    })
  }

  for (let left = 0; left < active.length; left += 1) {
    for (let right = left + 1; right < active.length; right += 1) {
      const a = active[left]
      const b = active[right]
      if (a === undefined || b === undefined) continue
      const score = similar(distinctive(a.content), distinctive(b.content))
      if (score >= 0.92) {
        add('duplicate', [a.id, b.id], `Review duplicate memories: ${a.content.slice(0, 80)}`, [a.content, b.content])
      } else if (score >= 0.55) {
        add('pattern', [a.id, b.id], `Recurring pattern across episodic memories: ${a.content.slice(0, 60)}`, [a.content, b.content])
      }
      const factA = factParts(a.content)
      const factB = factParts(b.content)
      if (factA && factB && factA.subject === factB.subject && factA.value !== factB.value) {
        add(
          'conflict',
          [a.id, b.id],
          `Conflicting values for "${factA.subject}": ${factA.value} vs ${factB.value}`,
          [a.content, b.content],
        )
      }
    }
  }
  return proposals
}

export function applyApprovedConsolidation(
  proposal: ConsolidationProposal,
  records: readonly MemoryRecord[],
): { readonly content: string; readonly sourceMemoryIds: readonly string[] } | undefined {
  if (proposal.status !== 'approved' && proposal.status !== 'pending') return undefined
  const sources = records.filter(record => proposal.sourceMemoryIds.includes(record.id))
  if (sources.length === 0) return undefined
  if (proposal.kind === 'conflict') {
    return {
      content: `Conflict noted, originals retained: ${proposal.summary}`,
      sourceMemoryIds: proposal.sourceMemoryIds,
    }
  }
  const canonical = [...sources].sort((left, right) => right.importance - left.importance || right.createdAt - left.createdAt)[0]
  if (canonical === undefined) return undefined
  return {
    content: proposal.kind === 'pattern'
      ? `Consolidated pattern: ${canonical.content}`
      : canonical.content,
    sourceMemoryIds: proposal.sourceMemoryIds,
  }
}
