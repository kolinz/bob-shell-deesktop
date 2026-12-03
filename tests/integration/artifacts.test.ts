import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { expect, test, vi } from 'vitest'
import { Artifacts } from '../../src/main/artifacts/store'
import { Runs } from '../../src/main/bob/runs'
import { migrate } from '../../src/main/database/migrations'
import { FakeBobAdapter } from '../support/fake-bob'

test('records only files changed by a completed run and excludes subsequently replaced versions', async () => {
  const path = realpathSync(mkdtempSync(join(tmpdir(), 'bob-results-test-')))
  const db = new DatabaseSync(':memory:')
  try {
    migrate(db)
    const project = { id: randomUUID(), name: '分析', path, updatedAt: new Date().toISOString() }
    db.prepare('INSERT INTO projects VALUES (?, ?, ?, ?, ?, NULL)')
      .run(project.id, project.name, path, project.updatedAt, project.updatedAt)
    writeFileSync(join(path, 'existing.csv'), 'a,b')
    const adapter = new FakeBobAdapter()
    const execute = adapter.execute.bind(adapter)
    vi.spyOn(adapter, 'execute').mockImplementation((request, emit) => {
      writeFileSync(join(path, 'report.md'), '# 集計結果')
      writeFileSync(join(path, 'excluded.html'), '<h1>sample</h1>')
      return execute(request, emit)
    })
    const artifacts = new Artifacts(db)
    const runs = new Runs(db, adapter, async () => 'test-credential', undefined, artifacts)
    const run = await runs.start({ projectId: project.id, prompt: '分析', mode: 'agent', templateId: 'data-analysis' }, project)
    await vi.waitFor(() => expect(runs.list()[0].status).toBe('completed'))
    const files = await artifacts.list(run.id)
    expect(files.map(item => item.name)).toEqual(['report.md'])
    expect((await artifacts.bytes(files[0].id, 1024)).toString('utf8')).toBe('# 集計結果')
    writeFileSync(join(path, 'report.md'), 'updated after the run')
    expect(await artifacts.list(run.id)).toEqual([])
  } finally {
    db.close()
    rmSync(path, { recursive: true, force: true })
  }
})
