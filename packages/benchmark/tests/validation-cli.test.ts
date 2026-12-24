import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createValidationPlan } from '../src/validation.js'

const cli = fileURLToPath(new URL('../dist/validation-cli.js', import.meta.url))

describe('validation score CLI', () => {
  it('reports insufficient evidence when the runs file is missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'remi-score-'))
    try {
      const planPath = join(dir, 'plan.json')
      writeFileSync(planPath, JSON.stringify(createValidationPlan({ seeds: 1, repetitions: 1, interferenceTurns: 1 })))
      const result = spawnSync(process.execPath, [cli, 'score', planPath, join(dir, 'missing-runs.json')], {
        encoding: 'utf8',
      })
      expect(result.status).toBe(1)
      expect(result.stderr).toBe('')
      const report = JSON.parse(result.stdout) as { comparisons: Array<{ status: string }> }
      expect(report.comparisons.length).toBeGreaterThan(0)
      expect(report.comparisons.every(item => item.status === 'insufficient-evidence')).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
