import { randomUUID } from 'node:crypto'
import { lstat, open, opendir, realpath } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, sep } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { Artifact } from '../../shared/ipc'

const mimeTypes = new Map([
  ['.pdf', 'application/pdf'], ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
  ['.md', 'text/markdown'], ['.txt', 'text/plain'], ['.csv', 'text/csv'], ['.tsv', 'text/tab-separated-values'],
  ['.json', 'application/json'], ['.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
])
const canonical = (path: string) => process.platform === 'win32' ? path.toLowerCase() : path
type FileInfo = { path: string; mime: string; size: number; createdAt: string; modifiedAt: string; stamp: string }

export async function snapshot(workspace: string) {
  const files = new Map<string, FileInfo>()
  let scanned = 0
  async function walk(directory: string, depth: number) {
    if (depth > 12) return
    for await (const entry of await opendir(directory)) {
      if (++scanned > 12000) throw new Error('成果物の検索上限に達しました。')
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || /^bob-input-[\da-f-]{36}$/i.test(entry.name)) continue
      const path = join(directory, entry.name)
      const stat = await lstat(path)
      if (stat.isSymbolicLink() || canonical(await realpath(path)) !== canonical(path)) continue
      if (stat.isDirectory()) await walk(path, depth + 1)
      const mime = mimeTypes.get(extname(entry.name).toLowerCase())
      if (!stat.isFile() || !mime) continue
      files.set(path, { path, mime, size: stat.size, createdAt: stat.birthtime.toISOString(),
        modifiedAt: stat.mtime.toISOString(), stamp: `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.ino}` })
    }
  }
  if (canonical(await realpath(workspace)) !== canonical(workspace)) throw new Error('作業フォルダを確認してください。')
  await walk(workspace, 0)
  return files
}

export class Artifacts {
  constructor(private readonly db: DatabaseSync) {}

  record(projectId: string, runId: string, before: Map<string, FileInfo>, after: Map<string, FileInfo>) {
    const insert = this.db.prepare('INSERT INTO artifacts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    for (const item of after.values()) {
      if (before.get(item.path)?.stamp !== item.stamp) {
        insert.run(randomUUID(), projectId, runId, item.path, item.mime, item.size, item.createdAt, item.modifiedAt, item.stamp)
      }
    }
  }

  private query(filter: 'a.id' | 'a.run_id', id: string) {
    return this.db.prepare(`SELECT a.*, p.root_path AS root FROM artifacts a JOIN projects p ON p.id = a.project_id
      WHERE ${filter} = ? ORDER BY a.absolute_path`).all(id)
  }

  private async inspect(row: ReturnType<Artifacts['query']>[number]) {
    const path = String(row.absolute_path)
    const root = String(row.root)
    const name = relative(root, path)
    if (!name || isAbsolute(name) || name === '..' || name.startsWith('..' + sep)) throw new Error('成果物のパスを確認してください。')
    const stat = await lstat(path)
    if (stat.isSymbolicLink() || !stat.isFile() || canonical(await realpath(path)) !== canonical(path) ||
        `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.ino}` !== row.stamp) {
      throw new Error('成果物が移動または更新されています。')
    }
    return { id: String(row.id), path, name, mime: String(row.mime), size: stat.size,
      createdAt: String(row.created_at), modifiedAt: String(row.modified_at) } satisfies Artifact
  }

  async list(runId: string) {
    const items: Artifact[] = []
    for (const row of this.query('a.run_id', runId)) {
      try { items.push(await this.inspect(row)) } catch { /* The recorded version is no longer available. */ }
    }
    return items
  }

  async get(id: string) {
    const row = this.query('a.id', id)[0]
    if (!row) throw new Error('成果物が見つかりません。')
    return this.inspect(row)
  }

  async bytes(id: string, limit: number) {
    const item = await this.get(id)
    if (item.size > limit) throw new Error('ファイルが上限を超えています。')
    const file = await open(item.path, 'r')
    try {
      const row = this.query('a.id', id)[0]
      const stat = await file.stat()
      if (!stat.isFile() || `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.ino}` !== row.stamp) {
        throw new Error('成果物が変更されました。')
      }
      const bytes = Buffer.alloc(item.size)
      let offset = 0
      while (offset < bytes.length) {
        const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead) throw new Error('成果物が変更されました。')
        offset += bytesRead
      }
      await this.get(id)
      return bytes
    } finally { await file.close() }
  }
}
