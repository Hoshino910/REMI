import { hashedEmbedding, normalizeText, tokenize } from './similarity.js'

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

export type EmbeddingProviderId = 'hashed' | 'offline-hybrid' | 'openai-compatible' | 'custom'

export interface EmbeddingProvider {
  readonly id: EmbeddingProviderId | string
  readonly dimensions: number
  embed(text: string): Promise<readonly number[]> | readonly number[]
}

export interface OpenAICompatibleEmbeddingConfig {
  readonly baseUrl: string
  readonly model: string
  readonly apiKey: string
  readonly dimensions?: number
  readonly timeoutMs?: number
}

function fnv1a(value: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0
  for (const char of value) {
    hash ^= char.codePointAt(0) ?? 0
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash
}

function l2normalize(vector: number[]): number[] {
  const magnitude = Math.sqrt(vector.reduce((sum, item) => sum + item * item, 0))
  if (magnitude === 0) return vector
  return vector.map(item => item / magnitude)
}

function addFeature(vector: number[], feature: string, weight: number): void {
  const bucket = fnv1a(feature) % vector.length
  const sign = (fnv1a(feature, 0x9e3779b9) & 1) === 0 ? 1 : -1
  vector[bucket] = (vector[bucket] ?? 0) + sign * weight
}

/** Character n-grams that keep CJK entities such as 耶加雪菲 recoverable offline. */
export function characterNgrams(value: string, sizes: readonly number[] = [1, 2, 3]): string[] {
  const chars = Array.from(normalizeText(value).toLocaleLowerCase('en-US'))
  const grams: string[] = []
  for (const size of sizes) {
    if (size <= 0 || chars.length < size) continue
    for (let index = 0; index <= chars.length - size; index += 1) {
      grams.push(chars.slice(index, index + size).join(''))
    }
  }
  return grams
}

export function cjkNgramSimilarity(left: string, right: string): number {
  const a = new Set(characterNgrams(left, [2, 3]))
  const b = new Set(characterNgrams(right, [2, 3]))
  if (a.size === 0 || b.size === 0) return 0
  let intersection = 0
  for (const gram of a) if (b.has(gram)) intersection += 1
  return intersection / (a.size + b.size - intersection)
}

/**
 * Offline multilingual embedding: hashed tokens plus CJK/character n-grams.
 * Deterministic, no model weights, and usable in CI without API keys.
 */
export function offlineHybridEmbedding(value: string, dimensions = 192): number[] {
  if (!Number.isSafeInteger(dimensions) || dimensions < 16) {
    throw new RangeError('embedding dimensions must be an integer >= 16')
  }
  const vector = new Array<number>(dimensions).fill(0)
  for (const token of tokenize(value)) {
    addFeature(vector, `tok:${token}`, /^\p{Script=Han}$/u.test(token) ? 0.45 : 1)
  }
  const normalized = normalizeText(value)
  const hasCjk = CJK.test(normalized)
  for (const gram of characterNgrams(normalized, hasCjk ? [2, 3, 4] : [3])) {
    addFeature(vector, `ng:${gram}`, hasCjk && gram.length >= 3 ? 1.15 : 0.7)
  }
  return l2normalize(vector)
}

export class HashedEmbeddingProvider implements EmbeddingProvider {
  readonly id = 'hashed'
  constructor(readonly dimensions = 192) {}
  embed(text: string): readonly number[] {
    return hashedEmbedding(text, this.dimensions)
  }
}

export class OfflineHybridEmbeddingProvider implements EmbeddingProvider {
  readonly id = 'offline-hybrid'
  constructor(readonly dimensions = 192) {}
  embed(text: string): readonly number[] {
    return offlineHybridEmbedding(text, this.dimensions)
  }
}

export class OpenAICompatibleEmbeddingProvider implements EmbeddingProvider {
  readonly id = 'openai-compatible'
  readonly dimensions: number
  private readonly fallback: EmbeddingProvider

  constructor(
    private readonly config: OpenAICompatibleEmbeddingConfig,
    fallback?: EmbeddingProvider,
  ) {
    this.dimensions = config.dimensions ?? 192
    this.fallback = fallback ?? new OfflineHybridEmbeddingProvider(this.dimensions)
  }

  async embed(text: string): Promise<readonly number[]> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs ?? 8_000)
    try {
      const response = await fetch(`${this.config.baseUrl.replace(/\/$/u, '')}/embeddings`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify({ model: this.config.model, input: text }),
        signal: controller.signal,
      })
      if (!response.ok) throw new Error(`embedding provider HTTP ${response.status}`)
      const payload = await response.json() as { data?: Array<{ embedding?: number[] }> }
      const vector = payload.data?.[0]?.embedding
      if (!Array.isArray(vector) || vector.length === 0) throw new Error('embedding provider returned no vector')
      return vector
    } catch {
      return this.fallback.embed(text)
    } finally {
      clearTimeout(timer)
    }
  }
}

export function createEmbeddingProvider(
  id: EmbeddingProviderId | string | undefined,
  dimensions = 192,
  openai?: Partial<OpenAICompatibleEmbeddingConfig>,
): EmbeddingProvider {
  if (id === 'hashed') return new HashedEmbeddingProvider(dimensions)
  if (id === 'openai-compatible') {
    const baseUrl = openai?.baseUrl?.trim() ?? ''
    const model = openai?.model?.trim() ?? ''
    const apiKey = openai?.apiKey?.trim() ?? ''
    if (baseUrl && model && apiKey) {
      return new OpenAICompatibleEmbeddingProvider({
        baseUrl, model, apiKey, dimensions,
        ...(openai?.timeoutMs === undefined ? {} : { timeoutMs: openai.timeoutMs }),
      })
    }
    return new OfflineHybridEmbeddingProvider(dimensions)
  }
  return new OfflineHybridEmbeddingProvider(dimensions)
}

export async function embedText(provider: EmbeddingProvider, text: string): Promise<readonly number[]> {
  return provider.embed(text)
}
