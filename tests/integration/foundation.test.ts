import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { migrate } from '../../src/main/database/migrations'
import { FakeBobAdapter } from '../support/fake-bob'

test('migration is idempotent and preserves existing settings', () => {
  const db = new DatabaseSync(':memory:')
  try {
    migrate(db)
    db.prepare('INSERT INTO app_settings VALUES (?, ?)').run('cli', '"test.exe"')
    migrate(db)
    expect(db.prepare('SELECT value_json FROM app_settings').get()?.value_json).toBe('"test.exe"')
    expect(db.prepare('SELECT version FROM schema_migrations ORDER BY version').all()
      .map(row => row.version)).toEqual([1, 2, 3, 4, 5, 6])
  } finally { db.close() }
})

test('cancelling a fake run produces only observed start and interruption', async () => {
  const adapter = new FakeBobAdapter(1000)
  const events: string[] = []
  const running = adapter.execute(
    { runId: 'one', projectId: 'project', workspace: 'workspace', mode: 'ask', prompt: '確認' },
    event => events.push(event.type),
  )
  await adapter.cancel('one')
  expect(await running).toEqual({ status: 'interrupted' })
  expect(events).toEqual(['run.started', 'run.cancelled'])
})
