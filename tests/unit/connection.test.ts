import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { expect, test, vi } from 'vitest'
import { CliBobAdapter } from '../../src/main/bob/cli'
import { spawn } from 'node:child_process'

vi.mock('node:child_process', () => ({ spawn: vi.fn() }))
vi.mock('../../src/main/bob/probe', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/main/bob/probe')>(),
  locateBob: () => ({ path: 'bob.exe', command: 'bob.exe', prefix: [] }),
}))

function respond(records: object[], code = 0, stderr = '') {
  vi.mocked(spawn).mockImplementationOnce(() => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
    })
    queueMicrotask(() => {
      child.stdout.end(records.map(value => JSON.stringify(value)).join('\n'))
      child.stderr.end(stderr)
      child.emit('close', code)
    })
    return child as unknown as ReturnType<typeof spawn>
  })
}

const adapter = new CliBobAdapter(() => undefined, async () => 'test-key')

test('an explicitly blank team ID overrides the saved ID for the connection test', async () => {
  const configured = new CliBobAdapter(() => undefined, async () => 'test-key', () => 'saved-team')
  respond([{ type: 'result', status: 'success', last_message: 'OK' }])
  expect((await configured.diagnose(process.cwd(), '')).ok).toBe(true)
  expect(vi.mocked(spawn).mock.lastCall?.[1]).not.toContain('--team-id')
})

test('explains the Bob Shell 2.1.0 team-selection error without inferring key scope', async () => {
  respond([], 1, 'Team ID is required for general API keys. Please specify a team ID using `--team-id`.')
  expect(await adapter.diagnose(process.cwd())).toMatchObject({
    ok: false, errors: [expect.stringContaining('キー発行時に選んだチームのID')],
  })
})

test('accepts a streamed reply and a successful result with a non-UUID session ID', async () => {
  respond([{ type: 'message', role: 'assistant', content: 'OK' },
    { type: 'result', status: 'success', stats: { task_id: 'session-123' } }])
  expect((await adapter.diagnose(process.cwd())).ok).toBe(true)
})

test('reports a limit even when Bob follows an error with a successful final event', async () => {
  respond([{ type: 'error', message: 'The task reached the maximum of 1 turns.' },
    { type: 'result', status: 'success', last_message: 'OK' }])
  expect(await adapter.diagnose(process.cwd())).toMatchObject({ ok: false, errors: [expect.stringContaining('上限')] })
})

test('classifies local database errors without returning raw CLI output', async () => {
  respond([], 1, 'Unexpected error: unable to open database file (test-key)')
  const result = await adapter.diagnose(process.cwd())
  expect(result).toMatchObject({ ok: false, errors: [expect.stringContaining('データベース')] })
  expect(JSON.stringify(result)).not.toContain('test-key')
})

test('passes the configured team ID and the stored credential to the child process', async () => {
  respond([{ type: 'result', status: 'success', last_message: 'OK' }])
  const configured = new CliBobAdapter(() => undefined, async () => 'fixture-key', () => 'team-123')
  expect((await configured.diagnose(process.cwd())).ok).toBe(true)
  expect(spawn).toHaveBeenLastCalledWith('bob.exe', expect.arrayContaining(['--team-id', 'team-123']),
    expect.objectContaining({ env: expect.objectContaining({ BOB_API_KEY: 'fixture-key' }) }))
})
