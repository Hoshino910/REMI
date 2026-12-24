import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))

describe('local DSH setup', () => {
  it('writes an absolute file URL patch and reports a missing key without printing secrets', () => {
    const dir = mkdtempSync(join(tmpdir(), 'remi-setup-'))
    try {
      const result = spawnSync(process.execPath, ['scripts/setup-dsh.mjs', '--data-dir', dir], {
        cwd: repoRoot,
        encoding: 'utf8',
        env: { ...process.env, DEEPSEEK_API_KEY: '' },
      })
      expect(result.status).toBe(0)
      const report = JSON.parse(result.stdout) as { ok: boolean; apiKeyPresent: boolean; patchPath: string }
      expect(report.ok).toBe(true)
      expect(report.apiKeyPresent).toBe(false)
      const patch = readFileSync(report.patchPath, 'utf8')
      expect(patch).toContain(pathToFileURL(join(repoRoot, 'packages/dsh-adapter/dist/index.js')).href)
      expect(patch).toContain('id: compaction-basic')
      expect(patch).toContain('disabled: true')
      expect(patch).toContain(join(dir, 'memory.sqlite'))
      expect(patch).toContain('projectRecallEnabled: true')
      expect(patch).toContain("scopeOwnerId: 'local-owner'")
      expect(patch).toContain("scopeProjectId: 'REMI'")
      expect(result.stdout).not.toMatch(/sk-/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
