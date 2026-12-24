import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import LlmRuntime, { MessageId, type UserMessage } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId, type Session } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import TokenMeter from '@deepseek-ai/dsh-token-meter'
import plugin, { inject } from '../src/index.js'
import { TRANSPARENT_WINDOW_CONTEXT_NAME } from '../src/window.js'

interface Host {
  readonly ctx: Context
  readonly session: Session
  readonly agent: Agent
  readonly telemetryPath: string
  dispose(): Promise<void>
}

const hosts: Host[] = []

afterEach(async () => {
  while (hosts.length > 0) await hosts.pop()?.dispose()
})

function userMessage(id: string, text: string): UserMessage {
  return {
    id: MessageId(id),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'user' },
  }
}

async function mountHost(config: Record<string, unknown> = {}): Promise<Host> {
  const dir = mkdtempSync(join(tmpdir(), 'remi-host-'))
  const telemetryPath = join(dir, 'telemetry.jsonl')
  const ctx = new Context()
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(SessionStore)
  await ctx.plugin(SystemPrompt, {})
  await ctx.plugin(TokenMeter)
  const fiber = await ctx.plugin(plugin, {
    databasePath: join(dir, 'memory.sqlite'),
    telemetryPath,
    telemetryEnabled: true,
    autoCompaction: false,
    emotionAnalysisEnabled: false,
    ...config,
  })
  const session = ctx.sessions.create(SessionId('session-host-integration'))
  const host: Host = {
    ctx,
    session,
    agent: { session } as Agent,
    telemetryPath,
    async dispose() {
      await fiber.dispose()
      rmSync(dir, { recursive: true, force: true })
    },
  }
  hosts.push(host)
  return host
}

function telemetry(path: string): string {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

async function waitForTelemetry(path: string, snippet: string): Promise<void> {
  const deadline = Date.now() + 2_000
  while (!telemetry(path).includes(snippet)) {
    if (Date.now() > deadline) throw new Error(`telemetry missing ${snippet}`)
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

function windowText(contexts: readonly { name: string; text: string }[]): string {
  const windows = contexts.filter(context => context.name === TRANSPARENT_WINDOW_CONTEXT_NAME)
  expect(windows).toHaveLength(1)
  return windows[0]?.text ?? ''
}

describe('DSH host integration', () => {
  it('loads on the pinned DSH services and records plugin startup', async () => {
    const host = await mountHost()
    await waitForTelemetry(host.telemetryPath, '"type":"plugin/started"')
    const assembly = await host.ctx.systemPrompt.assemble({ agent: host.agent })
    expect(assembly.sections.some(section => section.name === 'dsh-selective-memory:policy')).toBe(true)
    expect(telemetry(host.telemetryPath)).toContain('deepseek-ai/deepseek-harness@c291e796 (packages 0.1.5-rc.2)')
    expect(inject).toEqual(['llm', 'tokenMeter', 'sessions', 'systemPrompt'])
  })

  it('ingests a durable user event and recalls it into one transparent window', async () => {
    const host = await mountHost()
    host.session.append('user/message', userMessage('msg-fact', 'Cedar service port is 8247.'), { surfaceOp: 'append' })
    await waitForTelemetry(host.telemetryPath, '"type":"memory/ingested"')

    const query = userMessage('msg-query', 'What is the Cedar service port?')
    host.session.append('user/message', query, { surfaceOp: 'append' })
    await waitForTelemetry(host.telemetryPath, '"sourceEventSeq":1')
    host.ctx.emit('agent/inbox/claimed', { agent: host.agent, message: query, turn: 2 })

    const assembly = await host.ctx.systemPrompt.assemble({ agent: host.agent })
    const text = windowText(assembly.contexts)
    expect(text).toContain('Cedar service port is 8247.')
    expect(text).not.toContain('What is the Cedar service port?')
    expect(telemetry(host.telemetryPath)).toContain('"delivery":"runtime-context-snapshot"')
  })

  it('clears the previous window when the next query selects nothing', async () => {
    const host = await mountHost()
    host.session.append('user/message', userMessage('msg-fact', 'Cedar service port is 8247.'), { surfaceOp: 'append' })
    await waitForTelemetry(host.telemetryPath, '"type":"memory/ingested"')

    const recall = userMessage('msg-recall', 'What is the Cedar service port?')
    host.ctx.emit('agent/inbox/claimed', { agent: host.agent, message: recall, turn: 2 })
    const recalled = await host.ctx.systemPrompt.assemble({ agent: host.agent })
    expect(windowText(recalled.contexts)).toContain('8247')

    const unrelated = userMessage('msg-unrelated', 'What is the Orion deployment seal?')
    host.ctx.emit('agent/inbox/claimed', { agent: host.agent, message: unrelated, turn: 3 })
    const cleared = await host.ctx.systemPrompt.assemble({ agent: host.agent })
    const text = windowText(cleared.contexts)
    expect(text).toBe('')
    expect(text).not.toContain('8247')
  })

  it('recalls a prior session only when project recall is enabled', async () => {
    const sessionHost = await mountHost()
    sessionHost.session.append('user/message', userMessage('msg-fact-a', 'Cedar service port is 8247.'), { surfaceOp: 'append' })
    await waitForTelemetry(sessionHost.telemetryPath, '"type":"memory/ingested"')
    const otherSession = sessionHost.ctx.sessions.create(SessionId('session-host-other'))
    const otherAgent = { session: otherSession } as Agent
    const query = userMessage('msg-query-b', 'What is the Cedar service port?')
    sessionHost.ctx.emit('agent/inbox/claimed', { agent: otherAgent, message: query, turn: 1 })
    const isolated = await sessionHost.ctx.systemPrompt.assemble({ agent: otherAgent })
    expect(windowText(isolated.contexts)).not.toContain('8247')

    const projectHost = await mountHost({
      projectRecallEnabled: true,
      scopeOwnerId: 'local-owner',
      scopeProjectId: 'REMI',
    })
    projectHost.session.append('user/message', userMessage('msg-fact-project', 'Cedar service port is 8247.'), { surfaceOp: 'append' })
    await waitForTelemetry(projectHost.telemetryPath, '"type":"memory/ingested"')
    const projectSession = projectHost.ctx.sessions.create(SessionId('session-host-project-b'))
    const projectAgent = { session: projectSession } as Agent
    projectHost.ctx.emit('agent/inbox/claimed', {
      agent: projectAgent,
      message: userMessage('msg-query-project', 'What is the Cedar service port?'),
      turn: 1,
    })
    const recalled = await projectHost.ctx.systemPrompt.assemble({ agent: projectAgent })
    expect(windowText(recalled.contexts)).toContain('Cedar service port is 8247.')
  })

  it('recalls a project fact when the query starts with a tool instruction', async () => {
    const host = await mountHost({
      projectRecallEnabled: true,
      scopeOwnerId: 'local-owner',
      scopeProjectId: 'REMI',
    })
    host.session.append(
      'user/message',
      userMessage('msg-fact-instruction', 'Do not use tools. Remember this fact and reply only ACK: The Cedar service port is 8247.'),
      { surfaceOp: 'append' },
    )
    await waitForTelemetry(host.telemetryPath, '"type":"memory/ingested"')
    const otherSession = host.ctx.sessions.create(SessionId('session-host-instruction-b'))
    const otherAgent = { session: otherSession } as Agent
    host.ctx.emit('agent/inbox/claimed', {
      agent: otherAgent,
      message: userMessage(
        'msg-query-instruction',
        'Do not use tools. Do not read files. What is the Cedar service port? Reply with only the port number.',
      ),
      turn: 1,
    })
    const recalled = await host.ctx.systemPrompt.assemble({ agent: otherAgent })
    expect(windowText(recalled.contexts)).toContain('Cedar service port is 8247.')
  })
})
