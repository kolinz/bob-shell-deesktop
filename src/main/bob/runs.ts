import { randomUUID } from 'node:crypto'
import { realpathSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import type { Project, Run, RunEvent, RunInput } from '../../shared/ipc'
import type { BobAdapter, BobRunResult } from './adapter'
import { redact } from './cli'
import { Artifacts, snapshot } from '../artifacts/store'
import { prepareWordLayout } from '../artifacts/word-layout'

const mode = z.enum(['ask', 'plan', 'agent'])
export const runInput = z.object({
  projectId: z.uuid(), prompt: z.string().trim().min(1).max(20000), mode,
  previousRunId: z.uuid().optional(),
  attachmentIds: z.array(z.uuid()).max(10).refine(ids => new Set(ids).size === ids.length).optional(),
  wordLayoutId: z.uuid().optional(),
  templateId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/).nullish().transform(value => value ?? undefined),
}).strict()

const runRow = runInput.extend({
  id: z.uuid(), projectName: z.string(), startedAt: z.string(), message: z.string(), step: z.string(),
  status: z.enum(['running', 'completed', 'failed', 'interrupted']),
  endedAt: z.string().nullable().transform(value => value ?? undefined),
})

export class Runs {
  private readonly active = new Map<string, { workspace: string; cancelRequested: boolean }>()

  constructor(private readonly db: DatabaseSync, private readonly adapter: BobAdapter,
              private readonly credential: () => Promise<string | undefined>,
              private readonly stage?: (ids: string[], workspace: string, runId: string) => { prompt: string; names: string[] },
              private readonly artifacts?: Artifacts,
              private readonly readWordLayout?: (id: string) => Uint8Array) {
    this.db.exec(`UPDATE runs SET status = 'interrupted', ended_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
      message = '前回の実行は中断されました。作業フォルダを確認してください。' WHERE status = 'running';
      UPDATE sessions SET status = 'interrupted' WHERE status = 'running'`)
  }

  list(): Run[] {
    return runRow.array().parse(this.db.prepare(`
      SELECT r.id, r.mode, r.status, r.started_at AS startedAt, r.ended_at AS endedAt, r.prompt, r.message, r.step, r.template_id AS templateId,
        p.name AS projectName, p.id AS projectId
      FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id
      ORDER BY (r.status = 'running') DESC, r.started_at DESC, r.rowid DESC LIMIT 200
    `).all())
  }

  events(id: string): RunEvent[] {
    return this.db.prepare(`SELECT seq, type, payload_json, created_at AS at FROM (
      SELECT * FROM run_events WHERE run_id = ? ORDER BY seq DESC LIMIT 200
    ) ORDER BY seq`).all(id).map(row => ({
      seq: Number(row.seq), type: String(row.type), text: z.string().parse(JSON.parse(String(row.payload_json))), at: String(row.at),
    }))
  }

  async start(input: RunInput, project: Project): Promise<Run> {
    const credential = await this.credential()
    const layout = input.wordLayoutId && this.readWordLayout ? prepareWordLayout(this.readWordLayout(input.wordLayoutId)) : undefined
    if (input.wordLayoutId && (!layout || !credential || input.attachmentIds?.includes(input.wordLayoutId))) {
      throw new Error('APIキーを設定し、ひな形と資料を別々に選んでください。')
    }
    if (input.attachmentIds?.length && !credential) throw new Error('添付付きの依頼にはAPIキーの設定が必要です。')
    let workspace: string
    try {
      workspace = realpathSync(project.path)
      if (workspace.toLowerCase() !== project.path.toLowerCase() || !statSync(workspace).isDirectory()) throw new Error()
    } catch { throw new Error('登録済みの作業フォルダを確認してください。') }
    const normalized = workspace.toLowerCase()
    const directoryPrefix = (path: string) => path.replace(/[\\/]+$/, '') + '\\'
    if ([...this.active.values()].some(run => run.workspace === normalized ||
        run.workspace.startsWith(directoryPrefix(normalized)) || normalized.startsWith(directoryPrefix(run.workspace)))) {
      throw new Error('この作業フォルダで別の依頼が実行中です。')
    }
    const previous = input.previousRunId ? this.db.prepare(`
      SELECT s.id, s.bob_task_id FROM runs r JOIN sessions s ON s.id = r.session_id
      WHERE r.id = ? AND r.status = 'completed' AND s.project_id = ?
    `).get(input.previousRunId, project.id) : undefined
    if (input.previousRunId && !previous) throw new Error('このプロジェクトの完了済み依頼を選択してください。')
    const sessionId = previous ? String(previous.id) : randomUUID()
    const resumeTaskId = previous?.bob_task_id ? String(previous.bob_task_id) : undefined
    if (previous && !resumeTaskId) throw new Error('Bob ShellのタスクIDを確認できません。新しい依頼を作成してください。')
    const id = randomUUID()
    const startedAt = new Date().toISOString()
    const prompt = redact(input.prompt, credential)
    const attachments = credential ? this.stage?.(input.attachmentIds ?? [], workspace, id) : undefined
    let sequence = 0
    const record = (type: string, text = '') => {
      this.db.prepare('INSERT INTO run_events (run_id, seq, type, payload_json, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, ++sequence, type, JSON.stringify(text), new Date().toISOString())
    }
    const state = { workspace: normalized, cancelRequested: false }
    this.db.exec('BEGIN')
    try {
      if (!previous) this.db.prepare('INSERT INTO sessions VALUES (?, ?, NULL, ?, ?, ?, ?, ?)')
        .run(sessionId, project.id, prompt.slice(0, 80), input.mode, 'running', startedAt, startedAt)
      else this.db.prepare("UPDATE sessions SET status = 'running', updated_at = ? WHERE id = ?").run(startedAt, sessionId)
      this.db.prepare("INSERT INTO runs (id, session_id, mode, status, started_at, prompt, template_id) VALUES (?, ?, ?, 'running', ?, ?, ?)")
        .run(id, sessionId, input.mode, startedAt, prompt, input.templateId ?? null)
      for (const name of attachments?.names ?? []) record('attachment.staged', redact(name, credential))
      this.db.exec('COMMIT')
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
    this.active.set(id, state)
    const baseline = this.artifacts && credential ? snapshot(workspace).catch(() => {
      record('run.warning', '作業フォルダの一覧を取得できず、成果物の自動検出を利用できません。')
      return undefined
    }) : Promise.resolve(undefined)
    const running = baseline.then((): Promise<BobRunResult> | BobRunResult => {
      if (state.cancelRequested) return { status: 'interrupted' }
      const layoutInstruction = layout ? '\n\n固定Wordレイアウト用の文章を作成してください。ファイルは生成せず、title、summary、body、date、audience の5キーを持つJSONオブジェクトだけを返してください。値はすべて文字列です。本文は body に記載し、分からない日付や対象読者は空文字にしてください。Markdownのコード囲みは不要です。' : ''
      return this.adapter.execute({ ...input, prompt: prompt + (attachments?.prompt ?? '') + layoutInstruction,
        structuredReply: Boolean(layout), runId: id, workspace, resumeTaskId }, event => {
        if (state.cancelRequested) { void this.adapter.cancel(id); return }
        const text = redact(event.text ?? '', credential).slice(0, 65536)
        if (sequence < 999) record(event.type, event.type === 'message.complete' ? '' : text)
        if (event.text) {
          const column = event.type === 'message.complete' ? 'message' : 'step'
          this.db.prepare(`UPDATE runs SET ${column} = ? WHERE id = ?`).run(text, id)
        }
      })
    })
    void running.catch((): BobRunResult => ({ status: 'failed', message: 'Bob Shellを実行できませんでした。' }))
      .then(async result => {
        if (layout && result.status === 'completed' && !state.cancelRequested) {
          try {
            const content = layout((result.message ?? '').trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/gi, ''))
            writeFileSync(join(workspace, `報告書-${id}.docx`), content, { flag: 'wx' })
            result.message = 'Wordひな形に報告書の文章を差し込みました。'
          } catch {
            result = { status: 'failed', message: 'Word報告書を作成できませんでした。ひな形とBob Shellの応答形式を確認して、再度実行してください。' }
          }
        }
        const before = await baseline
        const after = before && !state.cancelRequested && result.status === 'completed' ? await snapshot(workspace).catch(() => {
          record('run.warning', '成果物の一覧を取得できませんでした。')
          return undefined
        }) : undefined
        const endedAt = new Date().toISOString()
        const status = state.cancelRequested ? 'interrupted' : result.status
        this.db.exec('BEGIN')
        try {
          this.db.prepare("UPDATE runs SET status = ?, ended_at = ?, message = COALESCE(?, message), step = '' WHERE id = ?")
            .run(status, endedAt, result.message ? redact(result.message, credential) : null, id)
          this.db.prepare('UPDATE sessions SET status = ?, updated_at = ?, bob_task_id = COALESCE(?, bob_task_id) WHERE id = ?')
            .run(status, endedAt, result.taskId ?? null, sessionId)
          record(`run.${status}`, status === 'completed' ? '' : redact(result.message ?? '', credential))
          if (status === 'completed' && before && after) this.artifacts?.record(project.id, id, before, after)
          this.db.exec('COMMIT')
        } catch {
          this.db.exec('ROLLBACK')
          console.error('実行結果を保存できませんでした。')
        } finally { this.active.delete(id) }
      })
    return { projectId: project.id, mode: input.mode, templateId: input.templateId, prompt, id, projectName: project.name, status: 'running', startedAt, message: '', step: '' }
  }

  async cancel(id: string) {
    const state = this.active.get(id)
    if (!state) return
    state.cancelRequested = true
    await this.adapter.cancel(id)
  }
}
