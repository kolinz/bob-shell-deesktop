import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, vi } from 'vitest'
import { migrate } from '../../src/main/database/migrations'
import { Runs } from '../../src/main/bob/runs'
import { FakeBobAdapter } from '../support/fake-bob'

test('persists a run, blocks concurrent access, resumes by task ID and records interruption', async () => {
  const db = new DatabaseSync(':memory:')
  try {
    migrate(db)
    const project = { id: randomUUID(), path: realpathSync(process.cwd()), name: '分析', updatedAt: new Date().toISOString() }
    db.prepare('INSERT INTO projects VALUES (?, ?, ?, ?, ?, NULL)')
      .run(project.id, project.name, project.path, project.updatedAt, project.updatedAt)
    const adapter = new FakeBobAdapter(200)
    const execute = vi.spyOn(adapter, 'execute')
    const runs = new Runs(db, adapter, async () => 'fake-secret')
    const input = { projectId: project.id, mode: 'ask' as const, prompt: '確認 fake-secret' }
    const first = await runs.start(input, project)
    expect(first.prompt).toBe('確認 [非表示]')
    await expect(runs.start(input, project)).rejects.toThrow('実行中')
    await vi.waitFor(() => expect(runs.list()[0].status).toBe('completed'))
    const resumed = await runs.start({ ...input, previousRunId: first.id }, project)
    expect(execute.mock.calls[1][0].resumeTaskId).toBe(first.id)
    await runs.cancel(resumed.id)
    await vi.waitFor(() => expect(runs.list()[0].status).toBe('interrupted'))
    expect(runs.events(resumed.id).at(-1)?.type).toBe('run.interrupted')
  } finally { db.close() }
})
