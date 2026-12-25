#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { SqliteMemoryStore } from '@dsh-memory/store-sqlite'
import { MemoryManager, parseManagerRequest, renderInspectorHtml } from './index.js'

const args = process.argv.slice(2)
const databaseIndex = args.indexOf('--db')
const filename = args[databaseIndex + 1]
const command = args.find(arg => !arg.startsWith('--') && arg !== filename)

function usage(): never {
  console.error(`Usage:
  remi-memory --db <sqlite-path> [--create] [--write] < request.json
  remi-memory inspect --db <sqlite-path> --session <id> [--html out.html]
  remi-memory serve --db <sqlite-path> --session <id> [--port 8765]
JSON requests: status, bind, list, recall, write, revise, forget, export, consolidation-preview, inspect, card, graph, proposals, consolidate, approve-proposal, reject-proposal`)
  process.exit(args.includes('--help') ? 0 : 2)
}

if (databaseIndex < 0 || !filename || args.includes('--help')) usage()

const sessionIndex = args.indexOf('--session')
const sessionId = sessionIndex >= 0 ? args[sessionIndex + 1] : undefined

if (!existsSync(filename) && !args.includes('--create') && command !== 'inspect' && command !== 'serve') {
  console.error(JSON.stringify({ error: 'Database does not exist; pass --create to initialize explicitly' }))
  process.exit(1)
}

const store = new SqliteMemoryStore({ filename })
try {
  if (command === 'inspect') {
    if (!sessionId) throw new Error('--session is required')
    const html = await renderInspectorHtml(store, sessionId)
    const htmlIndex = args.indexOf('--html')
    if (htmlIndex >= 0 && args[htmlIndex + 1]) writeFileSync(args[htmlIndex + 1]!, html, 'utf8')
    else process.stdout.write(html)
  } else if (command === 'serve') {
    if (!sessionId) throw new Error('--session is required')
    const portIndex = args.indexOf('--port')
    const port = portIndex >= 0 ? Number(args[portIndex + 1]) : 8765
    const server = createServer(async (_request, response) => {
      try {
        const html = await renderInspectorHtml(store, sessionId)
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        response.end(html)
      } catch (error: unknown) {
        response.writeHead(500, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ error: error instanceof Error ? error.message : 'inspector failed' }))
      }
    })
    await new Promise<void>(resolve => server.listen(port, '127.0.0.1', () => resolve()))
    console.error(JSON.stringify({ serving: true, host: '127.0.0.1', port, sessionId, readOnly: true }))
    await new Promise(() => {})
  } else {
    const request = parseManagerRequest(JSON.parse(readFileSync(0, 'utf8')))
    console.log(JSON.stringify(await new MemoryManager(store).execute(request, args.includes('--write')), null, 2))
  }
} catch (error: unknown) {
  console.error(JSON.stringify({ error: error instanceof Error ? error.message : 'Manager request failed' }))
  process.exitCode = 1
} finally {
  if (command !== 'serve') await store.close()
}
