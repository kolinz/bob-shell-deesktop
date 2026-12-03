import type { Template, TemplateEntry, TemplateValues } from './templates'

export interface Status {
  credentialSource?: 'environment' | 'saved'
  teamId: string
  path: string
  version?: string
  keyConfigured: boolean
  environmentKeyConfigured: boolean
  setupComplete: boolean
  workspace: string
}

export interface Project {
  id: string
  name: string
  path: string
  updatedAt: string
}

export interface Desktop {
  getStatus(): Promise<Status>
  chooseCli(): Promise<Status>
  setKey(value: string): Promise<Status>
  testConnection(teamId?: string, source?: 'environment' | 'saved'): Promise<{ ok: boolean; message: string }>
  setTeamId(value: string): Promise<Status>
  chooseWorkspace(): Promise<Status>
  finishSetup(): Promise<Status>
  listProjects(): Promise<Project[]>
  createProject(name: string): Promise<Project[]>
  renameProject(id: string, name: string): Promise<Project[]>
  registerProject(): Promise<Project[]>
  unregisterProject(id: string): Promise<Project[]>
  openProject(id: string): Promise<void>
  startRun(input: RunInput): Promise<Run>
  listRuns(): Promise<Run[]>
  cancelRun(id: string): Promise<void>
  pickAttachments(): Promise<Attachment[]>
  addDroppedAttachments(files: File[]): Promise<Attachment[]>
  removeAttachment(id: string): Promise<void>
  getRunEvents(id: string): Promise<RunEvent[]>
  listTemplates(): Promise<TemplateEntry[]>
  saveTemplate(value: Template, update: boolean): Promise<TemplateEntry[]>
  duplicateTemplate(id: string): Promise<TemplateEntry[]>
  enableTemplate(id: string, enabled: boolean): Promise<TemplateEntry[]>
  removeTemplate(id: string): Promise<TemplateEntry[]>
  importTemplate(): Promise<TemplateEntry[]>
  exportTemplate(id: string): Promise<void>
  prepareTemplate(id: string, values: TemplateValues): Promise<Pick<RunInput, 'prompt' | 'mode'> & { attachmentIds: string[] }>
  listArtifacts(runId: string): Promise<Artifact[]>
  previewArtifact(id: string): Promise<ArtifactPreview>
  readPdfAsset(kind: 'cMapUrl' | 'standardFontDataUrl', filename: string): Promise<Uint8Array>
  saveArtifact(id: string): Promise<void>
  revealArtifact(id: string): Promise<void>
  openArtifact(id: string): Promise<void>
  exportArtifacts(runId: string): Promise<void>
}

export interface Artifact {
  id: string; path: string; name: string; mime: string; size: number; createdAt: string; modifiedAt: string
}
export type ArtifactPreview =
  | { kind: 'text'; text: string }
  | { kind: 'image'; url: string }
  | { kind: 'pdf'; bytes: Uint8Array }
  | { kind: 'external' }

export interface Attachment { id: string; name: string; size: number }
export interface RunEvent { seq: number; type: string; text: string; at: string }

export interface RunInput {
  projectId: string
  prompt: string
  mode: 'ask' | 'plan' | 'agent'
  previousRunId?: string
  attachmentIds?: string[]
  wordLayoutId?: string
  templateId?: string
}

export interface Run extends RunInput {
  id: string
  projectName: string
  status: 'running' | 'completed' | 'failed' | 'interrupted'
  startedAt: string
  endedAt?: string
  message: string
  step: string
}

declare global {
  interface Window { bobDesktop: Desktop }
}
