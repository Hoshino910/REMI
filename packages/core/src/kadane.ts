export interface KadaneDialConfig {
  /** Gain threshold τ: how far above the mean a score must sit. */
  readonly tau?: number
  /** Stop threshold θ: minimum gain of an accepted segment. */
  readonly theta?: number
}

export interface KadaneSpan {
  readonly start: number
  readonly end: number
  readonly gain: number
}

const DEFAULT_TAU = 0.35
const DEFAULT_THETA = 0.6

/**
 * KadaneDial: treat a relevance-score sequence as a 1-D signal and iteratively
 * select contiguous maximum-gain segments. Indexes are 0-based inclusive.
 */
export function kadaneDial(scores: readonly number[], config: KadaneDialConfig = {}): KadaneSpan[] {
  const tau = config.tau ?? DEFAULT_TAU
  const theta = config.theta ?? DEFAULT_THETA
  const n = scores.length
  if (n === 0) return []

  const mu = scores.reduce((sum, value) => sum + value, 0) / n
  const variance = scores.reduce((sum, value) => sum + (value - mu) ** 2, 0) / n
  const sigma = Math.sqrt(variance)
  if (sigma < 1e-9) return [{ start: 0, end: n - 1, gain: 0 }]

  const gains = scores.map(score => ((score - mu) / sigma) - tau)
  const selected: KadaneSpan[] = []
  let bestGain = Number.POSITIVE_INFINITY

  while (bestGain >= theta) {
    let running = 0
    let best = Number.NEGATIVE_INFINITY
    let start = 0
    let end = 0
    let tempStart = 0
    for (let index = 0; index < n; index += 1) {
      const gain = gains[index] ?? Number.NEGATIVE_INFINITY
      if (running + gain > gain) {
        running += gain
      } else {
        running = gain
        tempStart = index
      }
      if (running > best) {
        best = running
        start = tempStart
        end = index
      }
    }
    if (!(best > 0) || !Number.isFinite(best)) break
    selected.push({ start, end, gain: best })
    for (let index = start; index <= end; index += 1) gains[index] = Number.NEGATIVE_INFINITY
    bestGain = best
  }
  return selected
}

export function mergeKadaneSpans(spans: readonly KadaneSpan[]): KadaneSpan[] {
  const ordered = [...spans].sort((left, right) => left.start - right.start || left.end - right.end)
  const merged: KadaneSpan[] = []
  for (const span of ordered) {
    const last = merged[merged.length - 1]
    if (last !== undefined && span.start <= last.end) {
      merged[merged.length - 1] = {
        start: last.start,
        end: Math.max(last.end, span.end),
        gain: Math.max(last.gain, span.gain),
      }
    } else {
      merged.push(span)
    }
  }
  return merged
}

export function selectKadaneIndexes(scores: readonly number[], config: KadaneDialConfig = {}): number[] {
  const spans = mergeKadaneSpans(kadaneDial(scores, config))
  const indexes: number[] = []
  for (const span of spans) {
    for (let index = span.start; index <= span.end; index += 1) indexes.push(index)
  }
  return indexes
}

export interface TemporalSegmentItem<T> {
  readonly item: T
  readonly score: number
  readonly time: number
}

/**
 * Pick contiguous high-relevance items, then restore original temporal order.
 * Isolated high scores still survive because KadaneDial can emit a 1-wide span.
 */
export function selectTemporalSegments<T>(
  items: readonly TemporalSegmentItem<T>[],
  config: KadaneDialConfig = {},
): T[] {
  if (items.length === 0) return []
  const ordered = [...items].sort((left, right) => left.time - right.time)
  const indexes = new Set(selectKadaneIndexes(ordered.map(item => item.score), config))
  if (indexes.size === 0) {
    const best = ordered.reduce((winner, current) => current.score > winner.score ? current : winner)
    return best.score > 0 ? [best.item] : []
  }
  return ordered.filter((_, index) => indexes.has(index)).map(entry => entry.item)
}
