import { z } from 'zod'

const key = z.string().regex(/^[a-z][a-zA-Z0-9_]{0,39}$/).refine(value => !['constructor', 'prototype'].includes(value))
const label = z.string().trim().min(1).max(100)
const base = { key, label, required: z.boolean().default(false) }
export const formats = ['xlsx', 'pdf', 'png', 'docx', 'md', 'csv', 'txt', 'json', 'jpg'] as const
export const templateSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/),
  name: label, description: z.string().trim().max(500), category: label,
  icon: z.enum(['chart-column', 'file-text', 'layout-grid']),
  enabled: z.boolean(),
  mode: z.enum(['ask', 'plan', 'agent']),
  inputs: z.array(z.discriminatedUnion('type', [
    z.strictObject({ ...base, type: z.literal('text') }),
    z.strictObject({ ...base, type: z.literal('textarea') }),
    z.strictObject({ ...base, type: z.literal('select'), options: z.array(label).min(1).max(30).refine(values => new Set(values).size === values.length) }),
    z.strictObject({ ...base, type: z.literal('checkbox') }),
    z.strictObject({ ...base, type: z.literal('file'),
      accept: z.array(z.enum(['.csv', '.xlsx', '.txt', '.md', '.pdf', '.docx', '.png', '.jpg', '.jpeg', '.json', '.tsv'])).min(1).max(11),
      maxBytes: z.number().int().positive().max(20 * 1024 * 1024).optional() }),
  ])).max(20),
  promptTemplate: z.string().trim().min(1).max(10000),
  outputs: z.array(z.enum(formats)).max(formats.length),
}).superRefine((template, context) => {
  const keys = new Set(template.inputs.map(input => input.key))
  if (keys.size !== template.inputs.length) context.addIssue({ code: 'custom', path: ['inputs'], message: '入力キーが重複しています。' })
  const token = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g
  for (const match of template.promptTemplate.matchAll(token)) {
    if (!keys.has(match[1])) context.addIssue({ code: 'custom', path: ['promptTemplate'], message: `未定義の入力キーです: ${match[1]}` })
  }
  if (/\{\{|\}\}/.test(template.promptTemplate.replace(token, ''))) {
    context.addIssue({ code: 'custom', path: ['promptTemplate'], message: '変数は {{入力キー}} の形式で指定してください。' })
  }
})

export type Template = z.infer<typeof templateSchema>
export type TemplateEntry = Template & { builtin: boolean }
export const valuesSchema = z.record(key, z.union([z.string().max(10000), z.boolean()]))
export type TemplateValues = z.infer<typeof valuesSchema>

export function prepareTemplate(template: Template, values: TemplateValues, resolveFile: (id: string) => { name: string; size: number } | undefined) {
  const fields = new Map<string, string>()
  const attachmentIds: string[] = []
  for (const input of template.inputs) {
    const value = values[input.key]
    if (input.type === 'checkbox') {
      if (value !== undefined && typeof value !== 'boolean' || input.required && value !== true) throw new Error(`${input.label}を確認してください。`)
      fields.set(input.key, value ? 'はい' : 'いいえ')
      continue
    }
    if (value !== undefined && typeof value !== 'string') throw new Error(`${input.label}の形式を確認してください。`)
    const text = value?.trim() ?? ''
    if (!text && input.required) throw new Error(`${input.label}を入力してください。`)
    if (text && input.type === 'select' && !input.options.includes(text)) throw new Error(`${input.label}の選択肢を確認してください。`)
    if (text && input.type === 'file') {
      const file = resolveFile(text)
      if (!file || !input.accept.some(extension => file.name.toLowerCase().endsWith(extension)) ||
          file.size > (input.maxBytes ?? 20 * 1024 * 1024)) throw new Error(`${input.label}のファイル形式または容量を確認してください。`)
      attachmentIds.push(text)
      fields.set(input.key, `添付資料 ${attachmentIds.length}`)
    } else fields.set(input.key, text)
  }
  if (Object.keys(values).some(name => !fields.has(name))) throw new Error('定義されていない入力があります。')
  const prompt = template.promptTemplate.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, name: string) => fields.get(name) ?? '')
    + (template.outputs.length ? `\n\n希望する成果物の形式: ${template.outputs.join('、')}` : '')
  if (!prompt.trim() || prompt.length > 20000) throw new Error('展開後の依頼は1〜20,000文字で入力してください。')
  return { prompt, attachmentIds, mode: template.mode }
}
