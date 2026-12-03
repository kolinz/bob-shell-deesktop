import { expect, test, vi } from 'vitest'
import { NdjsonParser } from '../../src/main/bob/probe'

test('decodes split UTF-8, CRLF, multiple records and an unterminated line', () => {
  const values: unknown[] = []
  const malformed = vi.fn()
  const parser = new NdjsonParser(value => values.push(value), malformed)
  const input = Buffer.from('{"text":"日本語"}\r\nbroken\n{"ok":true}')
  for (const byte of input) parser.write(Buffer.from([byte]))
  parser.end()
  expect(values).toEqual([{ text: '日本語' }, { ok: true }])
  expect(malformed).toHaveBeenCalledTimes(1)
})

test('drops the remainder of an oversized record and reads the next record', () => {
  const receive = vi.fn()
  const malformed = vi.fn()
  const parser = new NdjsonParser(receive, malformed)
  parser.write(Buffer.alloc(1024 * 1024 + 1, 'x'))
  parser.write(Buffer.from('true\nfalse\n'))
  parser.end()
  expect(malformed).toHaveBeenCalledTimes(1)
  expect(receive.mock.calls).toEqual([[false]])
})
