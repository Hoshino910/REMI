import { normalizeText } from './similarity.js'
import type { MemoryInput, MemoryRecord, MemoryRole } from './types.js'

export interface MemoryProvenance {
  readonly sourceQuote: string
  readonly sourceSessionId: string
  readonly sourceTurn?: number
  readonly sourceEventSeq?: number
  readonly capturedAt: number
  readonly personal: boolean
}

const TOOL_NOISE = /<\/?(?:html|head|body|script|style|div|span)\b|https?:\/\/\S+/iu
const PERSONAL_HINT = /(?:我(?:喜欢|偏好|是|叫|住|的)|记住|必须|不要|prefer|remember|my name|i live|constraint)/iu

export function quoteSnippet(content: string, maxChars = 160): string {
  const text = normalizeText(content)
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars - 1)}…`
}

export function isNoisyToolOutput(content: string): boolean {
  const text = normalizeText(content)
  if (text.length >= 1_200) return true
  const urls = text.match(/https?:\/\/\S+/giu) ?? []
  return TOOL_NOISE.test(text) && (urls.length >= 3 || text.length >= 400)
}

export function isPersonalMemory(role: MemoryRole, content: string): boolean {
  if (role !== 'user') return false
  return PERSONAL_HINT.test(content) || content.length <= 280
}

export function shouldIngestObservedMemory(input: {
  readonly role: MemoryRole
  readonly content: string
  readonly toolHeavy?: boolean
}): boolean {
  if (input.role !== 'tool') return true
  if (isNoisyToolOutput(input.content)) return false
  if (input.toolHeavy === true && input.content.length > 240) return false
  return true
}

export function provenanceFromInput(input: MemoryInput): MemoryProvenance {
  const sourceTurn = typeof input.metadata?.sourceTurn === 'number' ? input.metadata.sourceTurn : undefined
  return {
    sourceQuote: quoteSnippet(typeof input.metadata?.sourceQuote === 'string' ? input.metadata.sourceQuote : input.content),
    sourceSessionId: input.sessionId,
    ...(sourceTurn === undefined ? {} : { sourceTurn }),
    ...(input.sourceEventSeq === undefined ? {} : { sourceEventSeq: input.sourceEventSeq }),
    capturedAt: input.timestamp,
    personal: input.role === 'user' && isPersonalMemory(input.role, input.content),
  }
}

export function attachProvenanceMetadata(
  input: MemoryInput,
  provenance: MemoryProvenance = provenanceFromInput(input),
): MemoryInput['metadata'] {
  return {
    ...(input.metadata ?? {}),
    sourceQuote: provenance.sourceQuote,
    sourceSessionId: provenance.sourceSessionId,
    capturedAt: provenance.capturedAt,
    personal: provenance.personal,
    ...(provenance.sourceTurn === undefined ? {} : { sourceTurn: provenance.sourceTurn }),
  }
}

export function provenanceFromRecord(record: MemoryRecord): MemoryProvenance {
  const metadata = record.metadata
  return {
    sourceQuote: typeof metadata.sourceQuote === 'string' ? metadata.sourceQuote : quoteSnippet(record.content),
    sourceSessionId: typeof metadata.sourceSessionId === 'string' ? metadata.sourceSessionId : record.sessionId,
    ...(typeof metadata.sourceTurn === 'number' ? { sourceTurn: metadata.sourceTurn } : {}),
    ...(record.sourceEventSeq === undefined ? {} : { sourceEventSeq: record.sourceEventSeq }),
    capturedAt: typeof metadata.capturedAt === 'number' ? metadata.capturedAt : record.createdAt,
    personal: metadata.personal === true || (record.role === 'user' && metadata.personal !== false),
  }
}

export function isConstraintMemory(record: MemoryRecord): boolean {
  if (record.status !== 'active') return false
  if (record.metadata.personal === false || record.role === 'tool') return false
  return record.metadata.pinned === true
    || /(?:必须|不要|禁止|记住|must|never|constraint|remember)/iu.test(record.content)
}
