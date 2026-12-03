import Docxtemplater from 'docxtemplater'
import PizZip from 'pizzip'
import { z } from 'zod'
import { unzipSync } from 'fflate'

export const wordFields = ['title', 'summary', 'body', 'date', 'audience'] as const
const fields = z.object({
  title: z.string().trim().min(1).max(500), summary: z.string().max(5000),
  body: z.string().trim().min(1).max(40000), date: z.string().max(100), audience: z.string().max(500),
}).strict()

export function prepareWordLayout(bytes: Uint8Array) {
  try {
    let expanded = 0
    let entries = 0
    unzipSync(bytes, { filter(entry) {
      expanded += entry.originalSize
      if (++entries > 2000 || expanded > 50 * 1024 * 1024) throw new Error()
      return false
    } })
    const zip = new PizZip(bytes)
    if (!zip.file('word/document.xml') || Object.keys(zip.files).some(name =>
      /(?:vbaProject|^word\/(?:embeddings|activeX)\/)/i.test(name))) throw new Error()
    let hasBody = false
    const document = new Docxtemplater(zip, {
      delimiters: { start: '{{', end: '}}' }, linebreaks: true, errorLogging: false,
      modules: [{
        name: 'PlainWordFields',
        postparse(parts, options) {
          for (const part of parts) {
            if (part.type !== 'placeholder') continue
            if (part.module) throw new Error()
            if ('filePath' in options && options.filePath === 'word/document.xml' && part.value.trim() === 'body') hasBody = true
          }
          return parts
        },
      }],
      parser(tag) {
        const key = z.enum(wordFields).parse(tag.trim())
        return { get: scope => scope[key] }
      },
    })
    if (!hasBody) throw new Error()
    return (json: string) => document.render(fields.parse(JSON.parse(json))).toBuffer()
  } catch {
    throw new Error('Wordひな形を確認してください。{{body}} は必須です。利用できる差し込み欄は title、summary、body、date、audience です。')
  }
}
