import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmdirSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'
import { mkdtemp, readFile, rmdir, writeFile } from 'node:fs/promises'
import { zipSync } from 'fflate'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import { locateBob, probeBob } from './bob/probe'
import { CliBobAdapter } from './bob/cli'
import { Runs, runInput } from './bob/runs'
import { Attachments } from './bob/attachments'
import { TemplateLibrary } from './templates/library'
import { prepareTemplate, valuesSchema } from '../shared/templates'
import { Artifacts } from './artifacts/store'
import { migrate } from './database/migrations'
import type { Project, Status } from '../shared/ipc'

const page = join(__dirname, '../renderer/index.html')
const primaryInstance = app.requestSingleInstanceLock()
if (!primaryInstance) app.quit()

void app.whenReady().then(async () => {
  if (!primaryInstance) return
  const data = app.getPath('userData')
  const db = new DatabaseSync(join(data, 'desktop.sqlite'))
  migrate(db)
  const keyFile = join(data, 'bob-key.bin')
  const defaultWorkspace = join(data, 'workspaces')
  const readSetting = (key: string) => {
    const row = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get(key)
    return row ? z.string().parse(JSON.parse(String(row.value_json))) : undefined
  }
  const writeSetting = (key: string, value: string) => {
    db.prepare('INSERT OR REPLACE INTO app_settings VALUES (?, ?)').run(key, JSON.stringify(value))
  }
  const environmentKey = () => process.env.BOB_API_KEY?.trim() || undefined
  const configuredSource = () => z.enum(['environment', 'saved']).safeParse(readSetting('credentialSource')).data
  const defaultSource = () => environmentKey() ? 'environment' : 'saved'
  const savedCredential = async () => {
    if (!existsSync(keyFile)) return undefined
    try { return (await safeStorage.decryptStringAsync(readFileSync(keyFile))).result }
    catch { throw new Error('保存済みのAPIキーを読み取れません。設定で再登録してください。') }
  }
  const readCredential = async (source: 'environment' | 'saved') => source === 'environment' ? environmentKey() : savedCredential()
  const credential = () => readCredential(configuredSource() ?? defaultSource())
  let connectionRevision = 0
  const attachments = new Attachments()
  const templates = new TemplateLibrary(db)
  const artifacts = new Artifacts(db)
  const adapter = new CliBobAdapter(() => readSetting('cli'), credential, () => readSetting('teamId'))
  const runs = new Runs(db, adapter, credential,
    (ids, workspace, id) => attachments.stage(ids, workspace, id), artifacts, id => attachments.readWordLayout(id))
  const win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 640,
    backgroundColor: '#f7f6fd', autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', event => event.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  win.webContents.session.setPermissionCheckHandler(() => false)
  const getStatus = async (): Promise<Status> => {
    const path = readSetting('cli') ?? locateBob()?.path
    const result = path ? await probeBob(['--version'], path) : undefined
    return {
      credentialSource: configuredSource(),
      teamId: readSetting('teamId') ?? '',
      path: path ?? '',
      version: result?.code === 0 ? result.output.match(/^\d+\.\d+\.\d+/m)?.[0] : undefined,
      keyConfigured: existsSync(keyFile),
      environmentKeyConfigured: Boolean(environmentKey()),
      setupComplete: readSetting('setupComplete') === 'yes',
      workspace: readSetting('workspace') ?? defaultWorkspace,
    }
  }
  const handle = <T, R>(channel: string, schema: z.ZodType<T>, action: (value: T) => R) => {
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      const frame = event.senderFrame
      if (event.sender !== win.webContents || frame !== win.webContents.mainFrame || frame?.url !== pathToFileURL(page).href) {
        throw new Error('アクセスが許可されていません。')
      }
      const parsed = schema.safeParse(args)
      if (!parsed.success) throw new Error('入力形式を確認してください。')
      return action(parsed.data)
    })
  }
  handle('system:status', z.tuple([]), getStatus)
  const teamIdInput = z.string().trim().max(128).regex(/^(?:[a-zA-Z0-9][a-zA-Z0-9_.:-]*)?$/)
  handle('system:set-team-id', z.tuple([teamIdInput]), ([id]) => {
    connectionRevision++
    writeSetting('teamId', id)
    return getStatus()
  })
  let testingConnection = false
  handle('system:test-connection', z.tuple([teamIdInput.optional(), z.enum(['environment', 'saved']).optional()]), async ([teamId, source]) => {
    if (testingConnection) return { ok: false, message: '接続テストを実行中です。' }
    testingConnection = true
    const revision = connectionRevision
    const testedSource = source ?? configuredSource() ?? defaultSource()
    const testedTeam = teamId ?? readSetting('teamId') ?? ''
    const testedCli = readSetting('cli')
    let workspace: string | undefined
    try {
      workspace = await mkdtemp(join(data, 'connection-test-'))
      const diagnosticAdapter = new CliBobAdapter(() => testedCli, () => readCredential(testedSource))
      const result = await diagnosticAdapter.diagnose(workspace, testedTeam)
      if (!result.ok) return { ok: false, message: result.errors.join(' ') }
      if (revision !== connectionRevision) return { ok: false, message: '接続設定が変更されました。もう一度テストしてください。' }
      db.exec('BEGIN')
      try {
        writeSetting('teamId', testedTeam)
        writeSetting('credentialSource', testedSource)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      return { ok: true, message: 'Bob Shellに接続できました。この設定を依頼にも使います。' }
    } finally {
      if (workspace) await rmdir(workspace).catch(() => {})
      testingConnection = false
    }
  })
  handle('system:choose-cli', z.tuple([]), async () => {
    const { filePaths, canceled } = await dialog.showOpenDialog(win, {
      properties: ['openFile'], filters: [{ name: 'Bob Shell', extensions: ['exe', 'cmd'] }],
    })
    if (canceled) return getStatus()
    const cli = locateBob(filePaths[0])
    if (!cli) throw new Error('対応するBob Shell実行ファイルを選択してください。')
    connectionRevision++
    writeSetting('cli', cli.path)
    return getStatus()
  })
  handle('system:choose-workspace', z.tuple([]), async () => {
    const { filePaths, canceled } = await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
    if (!canceled) writeSetting('workspace', realpathSync(filePaths[0]))
    return getStatus()
  })
  handle('system:finish-setup', z.tuple([]), async () => {
    if (!readSetting('workspace')) mkdirSync(defaultWorkspace, { recursive: true })
    writeSetting('setupComplete', 'yes')
    return getStatus()
  })
  handle('system:set-key', z.tuple([z.string().trim().min(1).max(4096)]), async ([key]) => {
    if (!await safeStorage.isAsyncEncryptionAvailable()) throw new Error('Windowsの暗号化機能を利用できません。')
    const encrypted = await safeStorage.encryptStringAsync(key)
    const temporary = keyFile + '.' + randomUUID()
    writeFileSync(temporary, encrypted, { mode: 0o600 })
    renameSync(temporary, keyFile)
    connectionRevision++
    return getStatus()
  })
  const projectSchema = z.object({ id: z.uuid(), name: z.string(), path: z.string(), updatedAt: z.string() })
  const listProjects = (): Project[] => projectSchema.array().parse(db.prepare(`
    SELECT id, name, root_path AS path, updated_at AS updatedAt
    FROM projects WHERE archived_at IS NULL ORDER BY updated_at DESC, name
  `).all())
  handle('projects:list', z.tuple([]), listProjects)
  const projectName = z.string().trim().min(1).max(100)
  handle('projects:create', z.tuple([projectName]), ([name]) => {
    const workspace = readSetting('workspace')
    if (!workspace) mkdirSync(defaultWorkspace, { recursive: true })
    const id = randomUUID()
    let path: string
    try {
      path = join(realpathSync(workspace ?? defaultWorkspace), id)
      mkdirSync(path)
    } catch {
      throw new Error('作業フォルダにプロジェクトを作成できません。設定で保存先を確認してください。')
    }
    const now = new Date().toISOString()
    try {
      db.prepare('INSERT INTO projects VALUES (?, ?, ?, ?, ?, NULL)').run(id, name, path, now, now)
    } catch {
      try { rmdirSync(path) } catch { /* Keep a folder if it is already in use. */ }
      throw new Error('プロジェクトを登録できませんでした。')
    }
    return listProjects()
  })
  handle('projects:rename', z.tuple([z.uuid(), projectName]), ([id, name]) => {
    const result = db.prepare('UPDATE projects SET name = ?, updated_at = ? WHERE id = ? AND archived_at IS NULL')
      .run(name, new Date().toISOString(), id)
    if (!result.changes) throw new Error('プロジェクトが見つかりません。')
    return listProjects()
  })
  handle('projects:register', z.tuple([]), async () => {
    const { filePaths, canceled } = await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
    if (canceled) return listProjects()
    const path = realpathSync(filePaths[0])
    const now = new Date().toISOString()
    db.prepare(`INSERT INTO projects VALUES (?, ?, ?, ?, ?, NULL)
      ON CONFLICT(root_path) DO UPDATE SET archived_at = NULL, updated_at = excluded.updated_at
      WHERE projects.archived_at IS NOT NULL`).run(randomUUID(), basename(path) || path, path, now, now)
    return listProjects()
  })
  handle('projects:unregister', z.tuple([z.uuid()]), ([id]) => {
    db.prepare('UPDATE projects SET archived_at = ? WHERE id = ? AND archived_at IS NULL')
      .run(new Date().toISOString(), id)
    return listProjects()
  })
  handle('projects:open', z.tuple([z.uuid()]), async ([id]) => {
    const project = listProjects().find(item => item.id === id)
    if (!project || !existsSync(project.path)) throw new Error('作業フォルダが見つかりません。')
    if (await shell.openPath(project.path)) throw new Error('作業フォルダを開けませんでした。')
  })
  handle('runs:list', z.tuple([]), () => runs.list())
  handle('runs:events', z.tuple([z.uuid()]), ([id]) => runs.events(id))
  handle('artifacts:list', z.tuple([z.uuid()]), ([id]) => artifacts.list(id))
  handle('artifacts:pdf-asset', z.tuple([z.enum(['cMapUrl', 'standardFontDataUrl']),
    z.string().max(100).regex(/^[a-zA-Z0-9_-]+\.(?:bcmap|ttf|pfb)$/)]), async ([kind, filename]) => {
    const folder = kind === 'cMapUrl' ? 'cmaps' : 'standard_fonts'
    return new Uint8Array(await readFile(join(__dirname, 'pdf-assets', folder, filename)))
  })
  handle('artifacts:preview', z.tuple([z.uuid()]), async ([id]) => {
    const item = await artifacts.get(id)
    if (item.mime === 'application/pdf') return { kind: 'pdf', bytes: new Uint8Array(await artifacts.bytes(id, 25 * 1024 * 1024)) }
    if (item.mime.startsWith('image/')) return { kind: 'image', url: `data:${item.mime};base64,${(await artifacts.bytes(id, 15 * 1024 * 1024)).toString('base64')}` }
    if (item.mime.startsWith('text/') || item.mime === 'application/json') {
      return { kind: 'text', text: (await artifacts.bytes(id, 1024 * 1024)).toString('utf8') }
    }
    return { kind: 'external' }
  })
  const chooseDestination = async (name: string) => {
    const result = await dialog.showSaveDialog(win, { defaultPath: name })
    if (result.canceled || !result.filePath) return
    const path = result.filePath
    if (!existsSync(path)) return { path, flag: 'wx' }
    const choice = await dialog.showMessageBox(win, { type: 'warning', message: '既存のファイルを上書きしますか？',
      buttons: ['キャンセル', '上書き'], defaultId: 0, cancelId: 0 })
    if (choice.response === 1) return { path, flag: 'w' }
  }
  handle('artifacts:save', z.tuple([z.uuid()]), async ([id]) => {
    const item = await artifacts.get(id)
    const destination = await chooseDestination(basename(item.path))
    if (destination) await writeFile(destination.path, await artifacts.bytes(id, 100 * 1024 * 1024), { flag: destination.flag })
  })
  handle('artifacts:reveal', z.tuple([z.uuid()]), async ([id]) => {
    shell.showItemInFolder((await artifacts.get(id)).path)
  })
  handle('artifacts:open', z.tuple([z.uuid()]), async ([id]) => {
    if (await shell.openPath((await artifacts.get(id)).path)) throw new Error('関連付けられたアプリで開けませんでした。')
  })
  handle('artifacts:zip', z.tuple([z.uuid()]), async ([id]) => {
    const items = await artifacts.list(id)
    if (!items.length) throw new Error('保存できる成果物がありません。')
    if (items.reduce((total, item) => total + item.size, 0) > 100 * 1024 * 1024) {
      throw new Error('ZIP出力の上限は100 MBです。個別に保存してください。')
    }
    const destination = await chooseDestination('成果物.zip')
    if (!destination) return
    const files = Object.create(null) as Record<string, Uint8Array>
    for (const [index, item] of items.entries()) files[`${index + 1}-${basename(item.path)}`] = await artifacts.bytes(item.id, 100 * 1024 * 1024)
    await writeFile(destination.path, zipSync(files, { level: 0 }), { flag: destination.flag })
  })
  handle('attachments:pick', z.tuple([]), async () => {
    const result = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] })
    return result.canceled ? [] : attachments.add(result.filePaths)
  })
  handle('attachments:drop', z.tuple([z.array(z.string().min(1).max(32767)).max(10)]),
    ([paths]) => attachments.add(paths))
  handle('attachments:remove', z.tuple([z.uuid()]), ([id]) => attachments.remove(id))
  const templateId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/)
  handle('templates:list', z.tuple([]), () => templates.list())
  handle('templates:save', z.tuple([z.object({}).passthrough(), z.boolean()]), ([value, update]) => templates.save(value, update))
  handle('templates:duplicate', z.tuple([templateId]), ([id]) => templates.duplicate(id))
  handle('templates:enable', z.tuple([templateId, z.boolean()]), ([id, enabled]) => templates.enable(id, enabled))
  handle('templates:remove', z.tuple([templateId]), ([id]) => templates.remove(id))
  handle('templates:prepare', z.tuple([templateId, valuesSchema]), ([id, values]) => {
    const template = templates.get(id)
    if (!template.enabled) throw new Error('テンプレートは無効です。')
    return prepareTemplate(template, values, id => attachments.info(id))
  })
  handle('templates:import', z.tuple([]), async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (canceled) return templates.list()
    const { open } = await import('node:fs/promises')
    const file = await open(filePaths[0], 'r')
    try {
      const buffer = Buffer.alloc(256 * 1024 + 1)
      const { bytesRead } = await file.read(buffer)
      if (bytesRead > 256 * 1024) throw new Error('JSONファイルは256 KB以下にしてください。')
      let value: unknown
      try { value = JSON.parse(buffer.subarray(0, bytesRead).toString('utf8').replace(/^\uFEFF/, '')) }
      catch { throw new Error('JSONの形式を確認してください。') }
      return templates.save(value)
    } finally { await file.close() }
  })
  handle('templates:export', z.tuple([templateId]), async ([id]) => {
    const template = templates.export(id)
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: `${id}.json`, filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (!canceled && filePath) writeFileSync(filePath, JSON.stringify(template, null, 2) + '\n', 'utf8')
  })
  handle('runs:start', z.tuple([runInput]), ([input]) => {
    const project = listProjects().find(item => item.id === input.projectId)
    if (!project) throw new Error('登録済みのプロジェクトを選んでください。')
    return runs.start(input, project).then(run => {
      if (input.wordLayoutId) attachments.remove(input.wordLayoutId)
      return run
    })
  })
  handle('runs:cancel', z.tuple([z.uuid()]), ([id]) => runs.cancel(id))
  await win.loadFile(page)
})

app.on('window-all-closed', () => app.quit())
