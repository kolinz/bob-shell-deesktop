import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { migrate } from '../../src/main/database/migrations'
import { TemplateLibrary } from '../../src/main/templates/library'
import { prepareTemplate } from '../../src/shared/templates'

test('template definitions and builtin overrides survive reopening SQLite', () => {
  const folder = mkdtempSync(join(tmpdir(), 'bob-templates-test-'))
  const file = join(folder, 'db.sqlite')
  let db = new DatabaseSync(file)
  try {
    migrate(db)
    let library = new TemplateLibrary(db)
    expect(library.list().map(item => item.id)).toEqual(['data-analysis', 'report-creation'])
    library.enable('data-analysis', false)
    const duplicate = library.duplicate('data-analysis').find(item => !item.builtin)!
    const definition = { ...library.export(duplicate.id), name: '月次分析', enabled: true }
    library.save(definition, true)
    expect(() => library.save(definition)).toThrow('同じID')
    expect(() => library.save({ ...definition, id: 'another', executable: true })).toThrow('executable')
    expect(() => library.remove('data-analysis')).toThrow('標準')
    db.close()
    db = new DatabaseSync(file)
    migrate(db)
    library = new TemplateLibrary(db)
    expect(library.export(duplicate.id)).toEqual(definition)
    expect(library.get('data-analysis').enabled).toBe(false)
    library.remove(duplicate.id)
    library.save(JSON.parse(JSON.stringify(definition)))
    expect(library.export(duplicate.id)).toEqual(definition)
  } finally {
    db.close()
    rmSync(folder, { recursive: true, force: true })
  }
})

test('validates required fields and attachments before expanding literal input', () => {
  const db = new DatabaseSync(':memory:')
  try {
    migrate(db)
    const library = new TemplateLibrary(db)
    const template = library.get('data-analysis')
    const file = (id: string) => ({ name: id, size: 100 })
    expect(() => prepareTemplate(template, {}, file)).toThrow('分析対象ファイル')
    expect(() => prepareTemplate(template, { dataFile: 'source.txt', instruction: '集計' }, file)).toThrow('ファイル形式')
    expect(() => prepareTemplate(template, { dataFile: 'source.csv', instruction: '集計', format: 'Word' }, file)).toThrow('選択肢')
    const result = prepareTemplate(template, { dataFile: 'source.csv', instruction: '集計 {{format}}', format: 'PDF' }, file)
    expect(result.attachmentIds).toEqual(['source.csv'])
    expect(result.prompt).toContain('集計 {{format}}')
    expect(result.prompt).toContain('希望する出力: PDF')
    expect(() => library.save({ ...library.export(template.id), id: 'invalid', promptTemplate: '{{missing}}' })).toThrow('未定義')
  } finally { db.close() }
})
