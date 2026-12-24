#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs'
import { createValidationPlan, evaluateValidation, type ValidationPlan, type ValidationRun, type PriceCard } from './validation.js'

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

try {
  const [operation, ...args] = process.argv.slice(2)
  if (operation === 'plan') {
    const [seeds, repetitions, interferenceTurns] = args
    console.log(JSON.stringify(createValidationPlan({
      seeds: seeds === undefined ? 30 : Number(seeds), repetitions: repetitions === undefined ? 3 : Number(repetitions),
      interferenceTurns: interferenceTurns === undefined ? 24 : Number(interferenceTurns),
      baseCommit: process.env.REMI_BASE_COMMIT ?? 'unrecorded',
    }), null, 2))
  } else if (operation === 'score' && args[0] && args[1]) {
    const plan = readJson<ValidationPlan>(args[0])
    // A missing runs or price file is absent evidence, not a crash and not a pass.
    const runs = existsSync(args[1]) ? readJson<ValidationRun[]>(args[1]) : []
    const prices = args[2] && existsSync(args[2]) ? readJson<Record<string, PriceCard>>(args[2]) : {}
    const report = evaluateValidation(plan, runs, prices)
    console.log(JSON.stringify(report, null, 2))
    if (report.comparisons.some(item => item.status !== 'pass')) process.exitCode = 1
  } else throw new Error('Usage: validation-cli plan [seeds repetitions interferenceTurns] | score plan.json runs.json [prices.json]')
} catch (error: unknown) { console.error(error instanceof Error ? error.message : 'Validation failed'); process.exitCode = 1 }
