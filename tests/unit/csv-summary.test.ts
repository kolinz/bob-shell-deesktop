import { expect, test } from 'vitest'
import { summarizeCsv } from '../../src/shared/csv-summary'

test('uses actual numeric columns and handles UTF-8 BOM, quoted commas and multiline cells', () => {
  expect(summarizeCsv('\uFEFF品名,金額,区分\r\n"製品, A",100,"第1\n分類"\r\nB,250,2\r\nC,,3\r\n')).toEqual({
    rows: 3, columnCount: 3,
    columns: [{ label: '金額', count: 2, mean: 175, min: 100, max: 250 }],
  })
})

test('rejects malformed records and preserves an empty dataset', () => {
  expect(() => summarizeCsv('a,b\n1')).toThrow('列数')
  expect(() => summarizeCsv('a,b\n"a,2')).toThrow('引用符')
  expect(summarizeCsv('a,b\n')).toEqual({ rows: 0, columnCount: 2, columns: [] })
})
