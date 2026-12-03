import { spawn, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { BobAdapter, BobEvent, BobRequest, BobRunResult, BobTask } from './adapter'
import { locateBob, NdjsonParser, probeBob } from './probe'

const task = z.object({ id: z.uuid(), title: z.string(), workspace: z.string() })
const event = z.discriminatedUnion('type', [
  z.object({ type: z.literal('message'), role: z.string(), content: z.string(), isReasoning: z.boolean().optional() }),
  z.object({ type: z.literal('tool_use'), tool_name: z.string() }),
  z.object({ type: z.literal('tool_result'), status: z.string() }),
  z.object({ type: z.literal('result'), status: z.enum(['success', 'error']),
    last_message: z.string().optional(), stats: z.object({ task_id: z.string().optional() }).optional() }),
])

export function connectionFailure(detail: string, code: number | null) {
  if (/team id is required for general api keys/i.test(detail)) {
    return 'Bob Shellが接続先を1件に絞れませんでした。IBM Bobの管理者に、キー発行時に選んだチームのIDを確認し、設定に保存してください。'
  }
  if (/team.id|チーム\s*ID/i.test(detail)) return 'Bob ShellがチームIDを確認できませんでした。設定に保存したIDが対象チームのものか確認してください。'
  if (/max(?:imum)?(?: of)? \d+ turns|cost limit|Bobcoins|上限/i.test(detail)) return 'Bob Shellの実行上限または残高を確認してください。'
  if (/api.key|unauthorized|forbidden|authentication|\b40[13]\b|認証/i.test(detail)) return 'Bob ShellのAPIキーと利用権限を確認してください。'
  if (/license|trust|ライセンス|信頼/i.test(detail)) return 'Bob Shell側でライセンスとフォルダの信頼設定を確認してください。'
  if (/sqlite|database|データベース|EACCES|EPERM|permission denied/i.test(detail)) return 'Bob Shellのローカル設定や履歴データベースへのアクセスを確認してください。'
  if (/enotfound|econn|network|proxy|certificate|fetch failed|timeout|ネットワーク/i.test(detail)) return 'ネットワークやプロキシの設定を確認してください。'
  if (code === 0) return 'Bob Shellが接続成功を示す応答を返しませんでした。CLIの出力形式を確認してください。'
  return `Bob Shellの接続テストが失敗しました（終了コード ${code ?? '取得不可'}）。Bob Shellを端末で起動して設定を確認してください。`
}

export function redact(text: string, key?: string) {
  return (key ? text.replaceAll(key, '[非表示]') : text)
    .replace(/bob_(?:prod|test|dev)_[\w-]+/gi, '[非表示]')
    .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [非表示]')
}

export class CliBobAdapter implements BobAdapter {
  private readonly active = new Map<string, { child: ChildProcess; interrupted: boolean }>()

  constructor(private readonly selected: () => string | undefined,
              private readonly credential: () => Promise<string | undefined>,
              private readonly teamId: () => string | undefined = () => undefined) {}

  async detect() {
    const cli = locateBob(this.selected())
    if (!cli) return { found: false }
    const result = await probeBob(['--version'], cli.path)
    return { found: result.code === 0, path: cli.path, version: result.output.match(/^\d+\.\d+\.\d+/m)?.[0] }
  }

  async diagnose(workspace?: string, teamId?: string) {
    if (!workspace) return { ok: false, errors: ['接続テスト用の作業フォルダが必要です。'], capabilities: [] }
    const result = await this.execute({
      runId: randomUUID(), projectId: '', workspace, mode: 'ask',
      prompt: 'Connection test. Reply with OK. Do not use any tools or access files.',
    }, () => {}, { teamId })
    return result.status === 'completed'
      ? { ok: true, errors: [], capabilities: ['stream-json'] }
      : { ok: false, errors: [result.message ?? 'Bob Shellへの接続を確認できませんでした。'], capabilities: [] }
  }

  async listTasks(workspace: string): Promise<BobTask[]> {
    const result = await probeBob(['--list-tasks'], this.selected(), workspace)
    if (result.code !== 0) throw new Error('Bob Shellのタスク一覧を取得できませんでした。')
    const tasks: BobTask[] = []
    const parser = new NdjsonParser(value => {
      const parsed = task.safeParse(value)
      if (!parsed.success) return
      try {
        if (fileURLToPath(parsed.data.workspace).toLowerCase() === workspace.toLowerCase()) {
          tasks.push({ ...parsed.data, title: redact(parsed.data.title) })
        }
      } catch { /* Ignore unknown workspace formats. */ }
    }, () => {})
    parser.write(Buffer.from(result.output))
    parser.end()
    return tasks
  }

  async execute(request: BobRequest, onEvent: (value: BobEvent) => void, diagnostic?: { teamId?: string }): Promise<BobRunResult> {
    const cli = locateBob(this.selected())
    if (!cli) return { status: 'failed', message: '設定でBob Shellの実行ファイルを確認してください。' }
    const key = await this.credential()
    if (!key) return { status: 'failed', message: '設定でAPIキーを登録してください。' }
    const args = ['run', '--format', 'stream-json', '--mode', request.mode, '--workspace', request.workspace,
      '--command-security', '--disable-mcp', '--disable-subagents', '--max-turns', diagnostic ? '3' : '20']
    if (diagnostic) args.push('--disable-tool-groups', 'execute', '--max-cost', '1')
    const teamId = diagnostic?.teamId ?? this.teamId()
    if (teamId) args.push('--team-id', teamId)
    if (request.resumeTaskId) args.push('--resume', z.uuid().parse(request.resumeTaskId))
    return new Promise(resolve => {
      const child = spawn(cli.command, [...cli.prefix, ...args], {
        cwd: request.workspace, env: { ...process.env, BOB_API_KEY: key },
        shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      })
      const run = { child, interrupted: false }
      this.active.set(request.runId, run)
      let final: BobRunResult | undefined
      let lastMessage = ''
      let stderr = ''
      let reportedError = ''
      let receivedError = false
      let startFailed = false
      let timedOut = false
      const parser = new NdjsonParser(value => {
        if (value && typeof value === 'object' && 'type' in value && value.type === 'error') {
          receivedError = true
          if ('message' in value && typeof value.message === 'string') reportedError = value.message.slice(0, 8192)
        }
        const parsed = event.safeParse(value)
        if (!parsed.success) return
        const item = parsed.data
        if (item.type === 'message' && item.role === 'assistant' && !item.isReasoning) {
          const chunk = redact(item.content, key)
          lastMessage = (request.structuredReply ? lastMessage + chunk : chunk).slice(0, 65536)
          onEvent({ type: 'message.complete', text: lastMessage })
        }
        if (item.type === 'tool_use') onEvent({ type: 'tool.started', text: redact(item.tool_name, key).slice(0, 200) })
        if (item.type === 'tool_result') onEvent({ type: 'tool.completed' })
        if (item.type === 'result') final = {
          status: item.status === 'success' ? 'completed' : 'failed',
          taskId: z.uuid().safeParse(item.stats?.task_id).data,
          message: redact(item.last_message ?? lastMessage, key).slice(0, 65536),
        }
      }, () => onEvent({ type: 'run.warning', text: '一部の出力を読み取れませんでした。' }))
      const timer = setTimeout(() => { timedOut = true; void this.cancel(request.runId) }, diagnostic ? 45_000 : 15 * 60_000)
      child.on('spawn', () => onEvent({ type: 'run.started' }))
      child.on('error', () => { startFailed = true })
      child.stdin.on('error', () => {})
      child.stdin.end(request.prompt, 'utf8')
      child.stdout.on('data', chunk => parser.write(chunk))
      child.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(0, 8192) })
      child.on('close', code => {
        clearTimeout(timer)
        this.active.delete(request.runId)
        parser.end()
        if (diagnostic && timedOut) return resolve({ status: 'failed', message: '接続テストがタイムアウトしました。ネットワークを確認してください。' })
        if (run.interrupted) return resolve({ status: 'interrupted', message: '実行を中断しました。作業フォルダの状態を確認してください。' })
        if (startFailed) return resolve({ status: 'failed', message: 'Bob Shellを起動できませんでした。実行ファイルのパスとアクセス権を確認してください。' })
        if (code === 0 && final?.status === 'completed' && (!diagnostic || (!receivedError && final.message?.trim()))) return resolve(final)
        const detail = stderr + '\n' + reportedError
        const message = diagnostic || /team.id/i.test(detail) ? connectionFailure(detail, code)
          : /api.key|unauthorized|forbidden|\b40[13]\b/i.test(detail) ? 'Bob ShellのAPIキーと利用権限を確認してください。'
          : /license|trust/i.test(detail) ? 'Bob Shell側でライセンスとフォルダの信頼設定を確認してください。'
          : /enotfound|econn|network|proxy|certificate/i.test(detail) ? 'ネットワークやプロキシの設定を確認してください。'
          : 'Bob Shellが正常に完了しませんでした。設定を確認して再試行してください。'
        resolve({ status: 'failed', message })
      })
    })
  }

  async cancel(runId: string) {
    const run = this.active.get(runId)
    if (!run || run.interrupted) return
    run.interrupted = true
    if (process.platform === 'win32' && run.child.pid && process.env.SystemRoot) {
      await new Promise<void>(resolve => {
        const stop = spawn(join(process.env.SystemRoot!, 'System32', 'taskkill.exe'),
          ['/PID', String(run.child.pid), '/T', '/F'], { windowsHide: true, shell: false, stdio: 'ignore' })
        stop.on('error', () => resolve())
        stop.on('close', () => resolve())
      })
    }
    run.child.kill()
  }
}
