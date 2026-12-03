import type { BobAdapter, BobEvent, BobRequest, BobRunResult } from '../../src/main/bob/adapter'

export class FakeBobAdapter implements BobAdapter {
  private active = new Map<string, AbortController>()

  constructor(private readonly delay = 0) {}

  async detect() { return { found: true } }
  async diagnose() { return { ok: true, errors: [], capabilities: ['fake'] } }
  async listTasks() { return [] }

  async execute(request: BobRequest, onEvent: (event: BobEvent) => void): Promise<BobRunResult> {
    if (this.active.has(request.runId)) throw new Error('Duplicate run ID')
    const controller = new AbortController()
    this.active.set(request.runId, controller)
    try {
      onEvent({ type: 'run.started' })
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, this.delay)
        if (controller.signal.aborted) {
          clearTimeout(timer)
          resolve()
        } else {
          controller.signal.addEventListener('abort', () => { clearTimeout(timer); resolve() }, { once: true })
        }
      })
      if (controller.signal.aborted) {
        onEvent({ type: 'run.cancelled' })
        return { status: 'interrupted' }
      }
      onEvent({ type: 'message.complete', text: 'テスト応答' })
      onEvent({ type: 'run.completed' })
      return { status: 'completed', taskId: request.resumeTaskId ?? request.runId }
    } finally {
      this.active.delete(request.runId)
    }
  }

  async cancel(runId: string) { this.active.get(runId)?.abort() }
}
