import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { Attachments } from '../../src/main/bob/attachments'

test('copies an explicitly selected file without changing the source and rejects unsupported types', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bob-attachment-test-'))
  try {
    const source = join(workspace, '会議メモ.txt')
    const blocked = join(workspace, 'script.cmd')
    writeFileSync(source, '議事録')
    writeFileSync(blocked, 'fixture')
    const attachments = new Attachments()
    expect(() => attachments.add([blocked])).toThrow('対応形式')
    const [file] = attachments.add([source])
    const id = randomUUID()
    const staged = attachments.stage([file.id], workspace, id)
    expect(staged.prompt).toContain(`添付資料 1: @bob-input-${id}/input-1.txt`)
    expect(staged.names).toEqual(['会議メモ.txt'])
    expect(readFileSync(join(workspace, 'bob-input-' + id, 'input-1.txt'), 'utf8')).toBe('議事録')
    expect(readFileSync(source, 'utf8')).toBe('議事録')
    expect(() => attachments.stage([file.id], workspace, randomUUID())).toThrow('選び直')
  } finally {
    rmSync(workspace, { recursive: true, force: true })
  }
})
