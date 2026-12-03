import PizZip from 'pizzip'
import { expect, test } from 'vitest'
import { prepareWordLayout } from '../../src/main/artifacts/word-layout'

function layout(body: string) {
  const zip = new PizZip()
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  zip.file('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgMar w:top="1234"/></w:sectPr></w:body></w:document>`)
  return zip.generate({ type: 'uint8array' })
}

test('fills split Word placeholders while keeping style and margins', () => {
  const render = prepareWordLayout(layout('<w:p><w:pPr><w:pStyle w:val="ReportBody"/></w:pPr><w:r><w:t>{{bo</w:t></w:r><w:r><w:t>dy}}</w:t></w:r></w:p>'))
  const result = render(JSON.stringify({ title: '表題', summary: '', body: '日本語 & 文\n次の行', date: '', audience: '' }))
  const xml = new PizZip(result).file('word/document.xml')!.asText()
  expect(xml).toContain('日本語 &amp; 文')
  expect(xml).toContain('次の行')
  expect(xml).toContain('ReportBody')
  expect(xml).toContain('w:top="1234"')
})

test('rejects missing body and raw XML instructions', () => {
  expect(() => prepareWordLayout(layout('<w:p><w:r><w:t>{{title}}</w:t></w:r></w:p>'))).toThrow('必須')
  expect(() => prepareWordLayout(layout('<w:p><w:r><w:t>{{body}}</w:t></w:r></w:p><w:p><w:r><w:t>{{@body}}</w:t></w:r></w:p>'))).toThrow('必須')
})
