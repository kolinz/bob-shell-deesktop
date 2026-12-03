import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import analysis from '../../../assets/templates/builtin/data-analysis.json'
import report from '../../../assets/templates/builtin/report-creation.json'
import { templateSchema, type Template, type TemplateEntry } from '../../shared/templates'

const builtins = [analysis, report].map(value => templateSchema.parse(value))
export function parseTemplate(value: unknown) {
  const result = templateSchema.safeParse(value)
  if (!result.success) throw new Error(result.error.issues.map(issue => `${issue.path.join('.')} — ${issue.message}`).join('\n'))
  return result.data
}

export class TemplateLibrary {
  constructor(private readonly db: DatabaseSync) {}

  list(): TemplateEntry[] {
    const overrides = new Map(this.db.prepare('SELECT id, enabled FROM builtin_template_settings').all().map(row => [row.id, Boolean(row.enabled)]))
    return [
      ...builtins.map(item => ({ ...item, enabled: overrides.get(item.id) ?? item.enabled, builtin: true })),
      ...this.db.prepare('SELECT json, enabled FROM user_templates ORDER BY updated_at DESC, id').all()
        .map(row => ({ ...parseTemplate(JSON.parse(String(row.json))), enabled: Boolean(row.enabled), builtin: false })),
    ]
  }

  get(id: string) {
    const item = this.list().find(entry => entry.id === id)
    if (!item) throw new Error('テンプレートが見つかりません。')
    return item
  }

  save(value: unknown, update = false) {
    const item = parseTemplate(value)
    const existing = this.list().find(entry => entry.id === item.id)
    if (existing?.builtin) throw new Error('標準テンプレートと同じIDは使用できません。')
    if (update !== Boolean(existing)) throw new Error(update ? '編集するテンプレートが見つかりません。' : '同じIDのテンプレートが登録されています。')
    this.db.prepare(`INSERT INTO user_templates VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET json = excluded.json, enabled = excluded.enabled, updated_at = excluded.updated_at`)
      .run(item.id, item.schemaVersion, JSON.stringify(item), Number(item.enabled), new Date().toISOString())
    return this.list()
  }

  export(id: string): Template {
    const { builtin: _builtin, ...template } = this.get(id)
    return template
  }

  duplicate(id: string) {
    const template = this.export(id)
    return this.save({ ...template, id: randomUUID(), name: template.name.slice(0, 96) + '（複製）' })
  }

  enable(id: string, enabled: boolean) {
    const item = this.get(id)
    if (item.builtin) this.db.prepare('INSERT OR REPLACE INTO builtin_template_settings VALUES (?, ?)').run(id, Number(enabled))
    else this.db.prepare('UPDATE user_templates SET enabled = ? WHERE id = ?').run(Number(enabled), id)
    return this.list()
  }

  remove(id: string) {
    if (this.get(id).builtin) throw new Error('標準テンプレートは削除できません。')
    this.db.prepare('DELETE FROM user_templates WHERE id = ?').run(id)
    return this.list()
  }
}
