import { describe, expect, it } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { assembleRuntimeContext, updateContinuityCard } from '@dsh-memory/core'
import { sessionEventToMemoryInput } from '../src/extract.js'
import { withTransparentMemoryWindow, withoutTransparentMemoryWindow } from '../src/window.js'
import type { PromptAssembly } from '@deepseek-ai/dsh-system-prompt'

describe('adapter provenance and tool hygiene', () => {
  it('stores user quote provenance and drops noisy tool pages', () => {
    const user = createUserMessage({ content: [{ type: 'text', text: '我喜欢浅烘咖啡。' }], source: { kind: 'user' } })
    const userEvent = { type: 'user/message', seq: 1, time: 10, data: user, surfaceOp: 'append' } as SessionEvent
    const input = sessionEventToMemoryInput('s', userEvent, 8000, { sourceTurn: 2 })
    expect(input?.metadata?.sourceQuote).toContain('浅烘')
    expect(input?.metadata?.sourceTurn).toBe(2)
    expect(input?.metadata?.personal).toBe(true)

    const tool = createUserMessage({
      content: [{ type: 'text', text: `<html>${'https://news.example/x '.repeat(12)}${'article '.repeat(80)}</html>` }],
      source: { kind: 'tool' },
    })
    const toolEvent = { type: 'tool/result', seq: 2, time: 11, data: { message: tool }, surfaceOp: 'append' } as unknown as SessionEvent
    expect(sessionEventToMemoryInput('s', toolEvent, 8000, { toolHeavy: true })).toBeUndefined()
  })

  it('reinjects continuity after compaction without changing stable framing', () => {
    const card = updateContinuityCard({
      sessionId: 's', role: 'user', timestamp: 1, content: '必须记住验收暗号是北辰。',
    })
    const assembled = assembleRuntimeContext({
      card,
      memoriesText: '',
      pinned: [{
        id: 'm1', sessionId: 's', role: 'user', sourceType: 'user/message', content: '必须记住验收暗号是北辰。',
        contentHash: 'x', embedding: [], importance: 0.9, status: 'active', validFrom: 1, createdAt: 1,
        lastAccessedAt: 1, accessCount: 0, estimatedTokens: 10, metadata: { pinned: true, personal: true },
      }],
      reinject: true,
    })
    expect(assembled.stablePrefix).toContain('continuity-card')
    expect(assembled.text).toContain('北辰')
    const assembly: PromptAssembly = { sections: [], contexts: [], tools: [], variables: {} }
    const withWindow = withTransparentMemoryWindow(assembly, assembled.text)
    expect(withoutTransparentMemoryWindow(withWindow).contexts).toEqual([])
  })
})
