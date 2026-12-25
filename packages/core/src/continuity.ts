import { normalizeText } from './similarity.js'
import type { EmotionVector, MemoryRecord, MemoryScope } from './types.js'

export const CONTINUITY_CARD_CHAR_BUDGET = 200

export interface ContinuityCard {
  readonly scopeKey: string
  readonly sessionId: string
  readonly ownerId?: string
  readonly projectId?: string
  readonly currentTopic: string
  readonly topicHistory: readonly string[]
  readonly preferences: readonly string[]
  readonly constraints: readonly string[]
  readonly openThreads: readonly string[]
  readonly emotionalTone: string
  readonly rendered: string
  readonly updatedAt: number
  readonly sourceSessionId: string
  readonly sourceTurn?: number
}

export interface ContinuityUpdateInput {
  readonly sessionId: string
  readonly content: string
  readonly role: MemoryRecord['role']
  readonly timestamp: number
  readonly sourceTurn?: number
  readonly emotion?: EmotionVector
  readonly scope?: MemoryScope
  readonly previous?: ContinuityCard
}

const PREFERENCE = /(?:我(?:喜欢|偏好|希望|习惯)|prefer(?:s|red)?|i (?:like|prefer|want))\s*[:：]?\s*([^。.!?\n]{2,40})/iu
const CONSTRAINT = /(?:必须|不要|禁止|不能|约束|must(?: not)?|never|do not|don't|constraint)\s*[:：]?\s*([^。.!?\n]{2,48})/iu
const OPEN_THREAD = /(?:还没|尚未|待|未完成|回头|稍后|todo|still need|not yet|open thread)\s*[:：]?\s*([^。.!?\n]{2,40})/iu
const TOPIC = /(?:关于|讨论|继续|topic|regarding)\s*[:：]?\s*([^。.!?\n]{2,32})/iu

export function continuityScopeKey(sessionId: string, scope?: MemoryScope): string {
  if (scope?.ownerId && scope.projectId) {
    return `project:${JSON.stringify([scope.ownerId, scope.projectId])}`
  }
  return `session:${JSON.stringify(sessionId)}`
}

function clip(value: string, max: number): string {
  const text = normalizeText(value)
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`
}

function pushUnique(list: readonly string[], value: string | undefined, limit: number): string[] {
  if (value === undefined) return [...list]
  const next = clip(value, 40)
  if (next.length === 0) return [...list]
  return [next, ...list.filter(item => item !== next)].slice(0, limit)
}

function capture(pattern: RegExp, content: string): string | undefined {
  const match = pattern.exec(content)
  return match?.[1] === undefined ? undefined : normalizeText(match[1])
}

function inferTopic(content: string, previous?: string): string {
  const explicit = capture(TOPIC, content)
  if (explicit) return clip(explicit, 32)
  const tokens = normalizeText(content).split(' ').filter(token => token.length >= 2).slice(0, 6)
  if (tokens.length > 0) return clip(tokens.join(' '), 32)
  return previous ?? ''
}

function toneFromEmotion(emotion: EmotionVector | undefined, content: string): string {
  if (emotion !== undefined) {
    if (emotion.labels.includes('urgent')) return 'urgent'
    if (emotion.valence <= -0.25) return 'tense'
    if (emotion.valence >= 0.25) return 'positive'
    return 'calm'
  }
  if (/(?:紧急|马上|立刻|urgent|asap|deadline)/iu.test(content)) return 'urgent'
  if (/(?:烦|生气|难过|失败|糟糕|angry|sad|fail)/iu.test(content)) return 'tense'
  if (/(?:谢谢|很好|喜欢|开心|thanks|great|happy)/iu.test(content)) return 'positive'
  return 'calm'
}

export function renderContinuityCard(card: Omit<ContinuityCard, 'rendered'>): string {
  const parts: string[] = []
  if (card.currentTopic) parts.push(`topic: ${card.currentTopic}`)
  if (card.preferences.length > 0) parts.push(`pref: ${card.preferences.slice(0, 2).join('; ')}`)
  if (card.constraints.length > 0) parts.push(`constraint: ${card.constraints.slice(0, 2).join('; ')}`)
  if (card.openThreads.length > 0) parts.push(`open: ${card.openThreads.slice(0, 2).join('; ')}`)
  if (card.emotionalTone) parts.push(`tone: ${card.emotionalTone}`)
  const rendered = parts.join(' | ')
  return clip(rendered.length === 0 ? 'topic: (none)' : rendered, CONTINUITY_CARD_CHAR_BUDGET)
}

export function updateContinuityCard(input: ContinuityUpdateInput): ContinuityCard | undefined {
  if (input.role === 'tool') return input.previous
  const content = normalizeText(input.content)
  if (content.length === 0) return input.previous
  const previous = input.previous
  const currentTopic = inferTopic(content, previous?.currentTopic)
  const topicHistory = currentTopic && currentTopic !== previous?.currentTopic
    ? [...(previous?.topicHistory ?? []), currentTopic].slice(-4)
    : [...(previous?.topicHistory ?? [])]
  const draft = {
    scopeKey: continuityScopeKey(input.sessionId, input.scope),
    sessionId: input.sessionId,
    ...(input.scope?.ownerId === undefined ? {} : { ownerId: input.scope.ownerId }),
    ...(input.scope?.projectId === undefined ? {} : { projectId: input.scope.projectId }),
    currentTopic,
    topicHistory,
    preferences: pushUnique(previous?.preferences ?? [], capture(PREFERENCE, content), 4),
    constraints: pushUnique(previous?.constraints ?? [], capture(CONSTRAINT, content), 4),
    openThreads: pushUnique(previous?.openThreads ?? [], capture(OPEN_THREAD, content), 4),
    emotionalTone: toneFromEmotion(input.emotion, content),
    updatedAt: input.timestamp,
    sourceSessionId: input.sessionId,
    ...(input.sourceTurn === undefined ? {} : { sourceTurn: input.sourceTurn }),
  }
  return { ...draft, rendered: renderContinuityCard(draft) }
}

export function emptyContinuityCard(sessionId: string, scope?: MemoryScope, now = 0): ContinuityCard {
  const draft = {
    scopeKey: continuityScopeKey(sessionId, scope),
    sessionId,
    ...(scope?.ownerId === undefined ? {} : { ownerId: scope.ownerId }),
    ...(scope?.projectId === undefined ? {} : { projectId: scope.projectId }),
    currentTopic: '',
    topicHistory: [] as string[],
    preferences: [] as string[],
    constraints: [] as string[],
    openThreads: [] as string[],
    emotionalTone: '',
    updatedAt: now,
    sourceSessionId: sessionId,
  }
  return { ...draft, rendered: renderContinuityCard(draft) }
}
