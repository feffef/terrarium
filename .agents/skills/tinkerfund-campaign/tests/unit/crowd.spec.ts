import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

const checker = fileURLToPath(new URL('../../tools/crowd.mjs', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'crowd-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('crowd.mjs', () => {
  it('floors % funded, so a Campaign short of its goal never reads 100%', () => {
    const file = join(dir, 'nearly.md')
    writeFileSync(file, `---
campaign:
  registry: TF-TEST
  goal: 1000
  pledged: 996
  backers: 1
  launch: -3d
  end: +3d
  rewards:
    - { id: one, price: 996, claimed: 1 }
---
`)
    expect(execFileSync('node', [checker, file], { encoding: 'utf8' })).toContain(' 99% funded ')
  })
})
