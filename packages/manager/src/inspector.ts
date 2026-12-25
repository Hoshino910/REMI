import type { SqliteMemoryStore } from '@dsh-memory/store-sqlite'
import { provenanceFromRecord } from '@dsh-memory/core'

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export async function renderInspectorHtml(
  store: SqliteMemoryStore,
  sessionId: string,
): Promise<string> {
  const cards = await store.listContinuityCards(sessionId)
  const memories = await store.listBySession(sessionId, 500, { includeInactive: true })
  const edges = await store.listGraphEdges(sessionId, 200)
  const proposals = await store.listConsolidationProposals(sessionId)
  const cardHtml = cards.length === 0
    ? '<p>No continuity card yet.</p>'
    : cards.map(card => `<article><h3>${escapeHtml(card.scopeKey)}</h3><pre>${escapeHtml(card.rendered)}</pre></article>`).join('')
  const memoryHtml = memories.map(record => {
    const provenance = provenanceFromRecord(record)
    return `<tr>
      <td>${escapeHtml(record.id)}</td>
      <td>${escapeHtml(record.role)}</td>
      <td>${escapeHtml(record.status)}</td>
      <td>${escapeHtml(record.content)}</td>
      <td>${escapeHtml(provenance.sourceQuote)}</td>
      <td>${escapeHtml(provenance.sourceSessionId)}</td>
      <td>${provenance.sourceTurn ?? ''}</td>
      <td>${new Date(provenance.capturedAt).toISOString()}</td>
    </tr>`
  }).join('')
  const edgeHtml = edges.map(edge => `<tr>
    <td>${escapeHtml(edge.sourceMemoryId)}</td>
    <td>${escapeHtml(edge.targetMemoryId)}</td>
    <td>${edge.weight.toFixed(3)}</td>
    <td>${edge.coActivationCount}</td>
  </tr>`).join('')
  const proposalHtml = proposals.map(proposal => `<tr>
    <td>${escapeHtml(proposal.id)}</td>
    <td>${escapeHtml(proposal.kind)}</td>
    <td>${escapeHtml(proposal.status)}</td>
    <td>${escapeHtml(proposal.summary)}</td>
    <td>${escapeHtml(proposal.sourceMemoryIds.join(', '))}</td>
  </tr>`).join('')
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>REMI inspector · ${escapeHtml(sessionId)}</title>
  <style>
    body { font-family: sans-serif; margin: 24px; color: #1b1b1b; }
    table { border-collapse: collapse; width: 100%; margin-bottom: 24px; }
    th, td { border: 1px solid #ccc; padding: 6px 8px; vertical-align: top; }
    pre { white-space: pre-wrap; background: #f6f6f6; padding: 8px; }
    .note { color: #555; }
  </style>
</head>
<body>
  <h1>REMI read-only inspector</h1>
  <p class="note">Session ${escapeHtml(sessionId)}. Approve or reject consolidation proposals through the CLI write path; this page does not mutate memory.</p>
  <h2>Continuity card</h2>
  ${cardHtml}
  <h2>Memories and provenance</h2>
  <table>
    <thead><tr><th>ID</th><th>Role</th><th>Status</th><th>Content</th><th>Quote</th><th>Source session</th><th>Turn</th><th>Captured</th></tr></thead>
    <tbody>${memoryHtml}</tbody>
  </table>
  <h2>Hebbian association graph</h2>
  <table>
    <thead><tr><th>Source</th><th>Target</th><th>Weight</th><th>Co-activations</th></tr></thead>
    <tbody>${edgeHtml}</tbody>
  </table>
  <h2>Consolidation proposals</h2>
  <table>
    <thead><tr><th>ID</th><th>Kind</th><th>Status</th><th>Summary</th><th>Sources</th></tr></thead>
    <tbody>${proposalHtml}</tbody>
  </table>
</body>
</html>`
}
