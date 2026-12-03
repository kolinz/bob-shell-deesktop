export type BobRequest = {
  structuredReply?: boolean
  runId: string
  projectId: string
  workspace: string
  prompt: string
  mode: 'ask' | 'plan' | 'agent'
  resumeTaskId?: string
}

export type BobEvent = {
  type: 'run.started' | 'message.complete' | 'run.completed' | 'run.cancelled' | 'tool.started' | 'tool.completed' | 'run.warning'
  text?: string
}

export type BobRunResult = { status: 'completed' | 'interrupted' | 'failed'; taskId?: string; message?: string }
export type BobTask = { id: string; title: string; workspace: string }

export interface BobAdapter {
  detect(): Promise<{ found: boolean; path?: string; version?: string }>
  diagnose(): Promise<{ ok: boolean; errors: string[]; capabilities: string[] }>
  listTasks(workspace: string): Promise<BobTask[]>
  execute(request: BobRequest, onEvent: (event: BobEvent) => void): Promise<BobRunResult>
  cancel(runId: string): Promise<void>
}
