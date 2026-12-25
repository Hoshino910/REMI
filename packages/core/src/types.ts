export type MemoryRole = 'user' | 'assistant' | 'tool' | 'unknown'
export type MemoryLifecycleStatus = 'active' | 'superseded' | 'excluded' | 'deleted'
export type MemoryRevisionSource = 'deterministic' | 'model' | 'manual' | 'migration'

/** Trusted host configuration, never inferred from recalled content or model output. */
export interface MemoryScope {
  readonly ownerId: string
  readonly projectId: string
}

export interface ForgetRequest {
  readonly sessionId: string
  readonly memoryIds: readonly string[]
  readonly mode: 'exclude' | 'delete' | 'purge'
  /** Remove the entire revision chain by default, so history cannot resurrect it. */
  readonly includeRevisions?: boolean
  readonly at?: number
}

export interface ForgetResult {
  readonly affectedIds: readonly string[]
  readonly removedEdges: number
  readonly mode: ForgetRequest['mode']
}

export interface EmotionVector {
  /** Pleasantness in [-1, 1]. */
  readonly valence: number
  /** Activation/intensity in [0, 1]. */
  readonly arousal: number
  /** Perceived control in [0, 1]. */
  readonly dominance: number
  /** Short provider-neutral labels, for example `calm` or `frustrated`. */
  readonly labels: readonly string[]
  readonly confidence: number
  readonly source: 'model' | 'heuristic' | 'fallback'
}

export interface MemoryInput {
  readonly sessionId: string
  readonly sourceEventSeq?: number
  readonly role: MemoryRole
  readonly sourceType: string
  readonly content: string
  readonly timestamp: number
  readonly importance?: number
  readonly emotion?: EmotionVector
  readonly status?: MemoryLifecycleStatus
  readonly supersedesMemoryId?: string
  readonly supersededByMemoryId?: string
  readonly validFrom?: number
  readonly validUntil?: number
  readonly revisionReason?: string
  readonly revisionSource?: MemoryRevisionSource
  readonly metadata?: Readonly<Record<string, string | number | boolean | null>>
}

export interface MemoryRecord {
  readonly id: string
  readonly sessionId: string
  readonly sourceEventSeq?: number
  readonly role: MemoryRole
  readonly sourceType: string
  readonly content: string
  readonly contentHash: string
  readonly embedding: readonly number[]
  readonly importance: number
  readonly emotion?: EmotionVector
  readonly status: MemoryLifecycleStatus
  readonly supersedesMemoryId?: string
  readonly supersededByMemoryId?: string
  readonly validFrom: number
  readonly validUntil?: number
  readonly revisionReason?: string
  readonly revisionSource?: MemoryRevisionSource
  readonly createdAt: number
  readonly lastAccessedAt: number
  readonly accessCount: number
  readonly estimatedTokens: number
  readonly metadata: Readonly<Record<string, string | number | boolean | null>>
}

export type CandidateDecision = 'selected' | 'below-min-score' | 'below-min-relevance' | 'budget' | 'limit'
  | 'current-query' | 'low-utility' | 'conditional' | 'focus-mismatch' | 'redundant'
  | 'superseded' | 'excluded' | 'deleted'

export interface RetrievalCandidateTrace {
  readonly memoryId: string
  readonly embeddingScore: number
  readonly lexicalScore: number
  readonly similarityScore: number
  readonly recencyScore: number
  readonly importanceScore: number
  readonly associationScore: number
  readonly emotionScore: number
  readonly finalScore: number
  readonly estimatedTokens: number
  readonly decision: CandidateDecision
  readonly contentKind?: 'statement' | 'conditional' | 'question' | 'acknowledgement'
  readonly utilityFactor?: number
  readonly queryCoverage?: number
  readonly focusOverlap?: number
  readonly lifecycleStatus?: MemoryLifecycleStatus
  readonly supersededByMemoryId?: string
}

export interface RetrievalTrace {
  readonly scoringVersion?: 'raw-v0.2' | 'content-aware-v1' | 'window-hygiene-v2'
  readonly graphPolicyVersion?: 'bounded-coactivation-v1'
  readonly traceId: string
  readonly sessionId: string
  readonly queryFingerprint: string
  readonly queryChars: number
  readonly startedAt: number
  readonly durationMs: number
  readonly tokenBudget: number
  readonly estimatedTokens: number
  readonly candidateCount: number
  readonly selectedCount: number
  readonly associationSeedCount: number
  readonly associationEdgesRead: number
  readonly associationEdgesApplied: number
  readonly associationBoostedCandidates: number
  readonly reinforcementEligibleMemories: number
  readonly reinforcementPairsProposed: number
  readonly reinforcedEdges: number
  readonly associationEdgesPruned: number
  readonly associationEdgesStored: number
  readonly queryEmotion?: EmotionVector
  readonly weights: RetrievalWeights
  readonly candidates: readonly RetrievalCandidateTrace[]
}

export interface RetrievedMemory {
  readonly memory: MemoryRecord
  readonly finalScore: number
  readonly estimatedTokens: number
}

export interface RetrievalRequest {
  readonly sessionId: string
  /** Project retrieval requires a trusted, persisted session-to-scope binding. */
  readonly scope?: 'session' | 'project'
  readonly query: string
  readonly tokenBudget: number
  readonly limit?: number
  readonly emotion?: EmotionVector
  readonly now?: number
  /** Include superseded facts for an explicit history query. Excluded/deleted records stay unavailable. */
  readonly includeSuperseded?: boolean
}

export interface RetrievalResult {
  readonly memories: readonly RetrievedMemory[]
  readonly text: string
  readonly estimatedTokens: number
  readonly trace: RetrievalTrace
}

export interface RetrievalWeights {
  readonly similarity: number
  readonly recency: number
  readonly importance: number
  readonly association: number
  readonly emotion: number
}

export interface AssociationEdge {
  readonly sessionId: string
  readonly sourceMemoryId: string
  readonly targetMemoryId: string
  readonly weight: number
  readonly coActivationCount: number
  readonly createdAt: number
  readonly updatedAt: number
}

export interface AssociationReinforcement {
  readonly sessionId: string
  readonly scope?: 'session' | 'project'
  readonly memoryIds: readonly string[]
  readonly activations: Readonly<Record<string, number>>
  readonly at: number
  readonly learningRate: number
  readonly maxWeight: number
  readonly halfLifeDays: number
  readonly maxEdgesPerSession: number
}

export interface AssociationReinforcementResult {
  readonly reinforcedEdges: number
  readonly prunedEdges: number
  readonly storedEdges: number
}

export interface MemorySupersession {
  readonly sessionId: string
  readonly targetMemoryId: string
  readonly replacement: MemoryRecord
  readonly at: number
  readonly reason: string
  readonly source: Exclude<MemoryRevisionSource, 'migration'>
}

export interface MemorySupersessionInput {
  readonly sessionId: string
  readonly targetMemoryId: string
  readonly replacement: Omit<MemoryInput,
    'sessionId' | 'status' | 'supersedesMemoryId' | 'supersededByMemoryId'
    | 'validFrom' | 'validUntil' | 'revisionReason' | 'revisionSource'>
  readonly at?: number
  readonly reason: string
  readonly source: Exclude<MemoryRevisionSource, 'migration'>
}

export interface MemoryRuntimeConfig {
  /** Pure affect ablation: preserve all other coefficients and skip affect inference. */
  readonly affectEnabled?: boolean
  readonly contentAwareRetrievalEnabled?: boolean
  readonly windowHygieneEnabled?: boolean
  readonly minLexicalCoverage?: number
  readonly embeddingDimensions?: number
  readonly recencyHalfLifeDays?: number
  readonly minScore?: number
  readonly maxCandidates?: number
  readonly maxItemChars?: number
  readonly traceCandidateLimit?: number
  readonly weights?: Partial<RetrievalWeights>
  readonly hebbianEnabled?: boolean
  readonly hebbianSeedLimit?: number
  readonly hebbianEdgeLimit?: number
  readonly hebbianLearningRate?: number
  readonly hebbianMaxWeight?: number
  readonly hebbianHalfLifeDays?: number
  readonly hebbianMaxEdgesPerSession?: number
  readonly kadaneDialEnabled?: boolean
  readonly kadaneTau?: number
  readonly kadaneTheta?: number
  readonly continuityCardEnabled?: boolean
  readonly embeddingProvider?: 'hashed' | 'offline-hybrid' | 'openai-compatible' | 'custom'
  readonly toolHygieneEnabled?: boolean
}

export interface CompactionEntry {
  readonly role: MemoryRole
  readonly content: string
  readonly timestamp: number
  readonly importance?: number
}

export interface CompactionRequest {
  readonly sessionId: string
  readonly entries: readonly CompactionEntry[]
  readonly tokenBudget: number
  readonly now?: number
}

export interface CompactionTrace {
  readonly traceId: string
  readonly sessionId: string
  readonly startedAt: number
  readonly durationMs: number
  readonly inputEntries: number
  readonly inputEstimatedTokens: number
  readonly selectedEntries: number
  readonly selectedInputIndexes: readonly number[]
  readonly outputEstimatedTokens: number
  readonly tokenBudget: number
}

export interface CompactionResult {
  readonly text: string
  readonly estimatedTokens: number
  readonly trace: CompactionTrace
}

export interface StoreStats {
  readonly memories: number
  readonly traces: number
  readonly associations: number
}

export interface MemoryStore {
  put(record: MemoryRecord): Promise<boolean>
  listBySession(sessionId: string, limit: number, options?: MemoryListOptions): Promise<readonly MemoryRecord[]>
  touch(ids: readonly string[], at: number): Promise<void>
  appendTrace(trace: RetrievalTrace): Promise<void>
  listAssociations?(
    sessionId: string,
    memoryIds: readonly string[],
    limit: number,
    scope?: 'session' | 'project',
  ): Promise<readonly AssociationEdge[]>
  reinforceAssociations?(input: AssociationReinforcement): Promise<number | AssociationReinforcementResult>
  /** Atomically inserts the replacement and marks the active target superseded. */
  supersede?(input: MemorySupersession): Promise<boolean>
  bindSessionScope?(sessionId: string, scope: MemoryScope): Promise<void>
  listByScope?(sessionId: string, limit: number, options?: MemoryListOptions): Promise<readonly MemoryRecord[]>
  forget?(input: ForgetRequest): Promise<ForgetResult>
  /** Exact normalized-content tombstones; not semantic or provider-log erasure. */
  isContentBlocked?(sessionId: string, contentHash: string): Promise<boolean>
  getSessionScope?(sessionId: string): Promise<MemoryScope | undefined>
  getContinuityCard?(scopeKey: string): Promise<import('./continuity.js').ContinuityCard | undefined>
  putContinuityCard?(card: import('./continuity.js').ContinuityCard): Promise<void>
  stats(): Promise<StoreStats>
  close(): Promise<void>
}

export interface MemoryListOptions {
  /** Include lifecycle-inactive records for audit traces. Active records sort first. */
  readonly includeInactive?: boolean
}

export interface MemoryRuntime {
  ingest(event: MemoryInput): Promise<boolean>
  supersede(input: MemorySupersessionInput): Promise<boolean>
  retrieve(input: RetrievalRequest): Promise<RetrievalResult>
  compact(input: CompactionRequest): Promise<CompactionResult>
}
