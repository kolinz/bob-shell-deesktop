const { app, BrowserWindow, dialog } = require('electron')
const assert = require('node:assert/strict')
const { mkdtempSync, readFileSync, statSync, writeFileSync } = require('node:fs')
const { randomUUID } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

const data = mkdtempSync(join(tmpdir(), 'bob-desktop-smoke-'))
const folder = mkdtempSync(join(tmpdir(), 'bob-project-smoke-'))
const marker = join(folder, 'keep.txt')
const templateFile = join(folder, 'template.json')
require('node:fs').writeFileSync(marker, 'existing file')
dialog.showOpenDialog = async (_window, options) => ({
  canceled: false, filePaths: [options.properties.includes('openDirectory') ? folder :
    options.filters?.[0]?.extensions.includes('json') ? templateFile : marker],
})
dialog.showSaveDialog = async (_window, options) => ({
  canceled: false, filePath: options.defaultPath.endsWith('.zip') ? join(folder, 'saved.zip') :
    options.defaultPath.endsWith('.pdf') ? join(folder, 'saved.pdf') : templateFile,
})
app.setPath('userData', data)
const loaded = new Promise(resolve => {
  app.once('browser-window-created', (_event, window) => {
    window.hide()
    window.webContents.once('did-finish-load', () => resolve(window))
  })
})
require('../../dist/main/app.cjs')

const timeout = setTimeout(() => app.exit(1), 20000)
void loaded.then(async () => {
  const window = BrowserWindow.getAllWindows()[0]
  const result = await window.webContents.executeJavaScript(`(async () => {
    const waitFor = async selector => {
      const deadline = Date.now() + 8000
      while (!document.querySelector(selector) && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      return document.querySelector(selector)
    }
    const status = await window.bobDesktop.getStatus()
    const setupButton = await waitFor('.setup button')
    const setupShown = document.body.textContent.includes('初回セットアップ')
    document.querySelector('.connection-test button').click()
    const diagnosticDeadline = Date.now() + 5000
    while (!document.querySelector('.connection-failed') && Date.now() < diagnosticDeadline) {
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    const connectionFailure = /APIキー|実行ファイル/.test(document.querySelector('.connection-failed')?.textContent ?? '')
    setupButton.click()
    await waitFor('.card')
    const cards = [...document.querySelectorAll('.card strong')].map(node => node.textContent)
    const initialTemplates = await window.bobDesktop.listTemplates()
    const duplicateTemplates = await window.bobDesktop.duplicateTemplate('report-creation')
    const customTemplate = duplicateTemplates.find(item => !item.builtin)
    const { builtin, ...customDefinition } = customTemplate
    await window.bobDesktop.saveTemplate({ ...customDefinition, name: '社内報告' }, true)
    const preparedTemplate = await window.bobDesktop.prepareTemplate(customTemplate.id, { instruction: '要点をまとめる' })
    await window.bobDesktop.exportTemplate(customTemplate.id)
    await window.bobDesktop.removeTemplate(customTemplate.id)
    const imported = (await window.bobDesktop.importTemplate()).find(item => item.id === customTemplate.id)
    await window.bobDesktop.removeTemplate(customTemplate.id)
    const navTemplates = [...document.querySelectorAll('aside button')].find(button => button.textContent === 'テンプレート')
    navTemplates.click()
    const templateRow = await waitFor('.template-row')
    templateRow.querySelector('input[type=checkbox]').click()
    const templateDeadline = Date.now() + 5000
    while (Date.now() < templateDeadline && (await window.bobDesktop.listTemplates())[0].enabled) {
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    const navHome = [...document.querySelectorAll('aside button')].find(button => button.textContent === 'ホーム')
    navHome.click()
    await waitFor('.card')
    const enabledCards = [...document.querySelectorAll('.card strong')].map(node => node.textContent)
    document.querySelector('.card').click()
    const instructions = await waitFor('#template-field-instruction')
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    nativeSetter.call(instructions, '会議の要点をまとめる')
    instructions.dispatchEvent(new Event('input', { bubbles: true }))
    document.querySelector('.template-form button[type=submit], .template-form button.primary').click()
    const confirmation = await waitFor('.run-panel')
    let rejected = false
    try { await window.bobDesktop.setKey('') } catch { rejected = true }
    const registered = await window.bobDesktop.registerProject()
    const duplicate = await window.bobDesktop.registerProject()
    const removed = await window.bobDesktop.unregisterProject(registered[0].id)
    const restored = await window.bobDesktop.registerProject()
    const created = (await window.bobDesktop.createProject('新しい分析')).find(item => item.name === '新しい分析')
    const renamed = (await window.bobDesktop.renameProject(created.id, '月次分析')).find(item => item.id === created.id)
    const selected = await window.bobDesktop.pickAttachments()
    let attachmentRequiresKey = false
    try {
      await window.bobDesktop.startRun({ projectId: created.id, mode: 'ask', prompt: '確認', attachmentIds: [selected[0].id] })
    } catch { attachmentRequiresKey = true }
    await window.bobDesktop.removeAttachment(selected[0].id)
    const run = await window.bobDesktop.startRun({ projectId: created.id, mode: 'ask', prompt: '確認' })
    let history
    for (let attempt = 0; attempt < 30; attempt++) {
      history = (await window.bobDesktop.listRuns()).find(item => item.id === run.id)
      if (history?.status === 'failed') break
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    const events = await window.bobDesktop.getRunEvents(run.id)
    const navHistory = [...document.querySelectorAll('aside button')].find(button => button.textContent === '履歴')
    navHistory.click()
    const historyRow = await waitFor('.history-row')
    historyRow.click()
    const logsButton = [...document.querySelectorAll('.run-panel button')].find(button => button.textContent === '処理の進捗・ログ')
      ?? await (async () => {
        await waitFor('.run-panel')
        return [...document.querySelectorAll('.run-panel button')].find(button => button.textContent === '処理の進捗・ログ')
      })()
    logsButton.click()
    const progressLog = await waitFor('.event-log li')
    const saved = await window.bobDesktop.setKey('fake-test-value')
    return { configured: status.keyConfigured, saved: saved.keyConfigured, cards, rejected,
      setupShown, setupComplete: saved.setupComplete, missingKeyRun: history?.status === 'failed', connectionFailure,
      templateFlow: initialTemplates.length === 2 && builtin === false && preparedTemplate.prompt.includes('要点をまとめる')
        && imported.name === '社内報告' && enabledCards.join() === '報告書作成'
        && confirmation.textContent.includes('会議の要点をまとめる'),
      attachmentRequiresKey, attachmentName: selected[0].name,
      failureEvent: events.some(event => event.type === 'run.failed') && progressLog.textContent.includes('実行失敗'),
      projectRegistration: registered.length === 1 && duplicate.length === 1 && removed.length === 0
        && restored[0].id === registered[0].id,
      projectCreated: renamed.name === '月次分析' && renamed.path === created.path ? created.path : '' }
  })()`)
  const { projectCreated, ...checks } = result
  assert.deepEqual(checks, {
    configured: false, saved: true, cards: ['データ分析', '報告書作成'], rejected: true,
    setupShown: true, setupComplete: true, missingKeyRun: true, connectionFailure: true,
    templateFlow: true,
    attachmentRequiresKey: true, attachmentName: 'keep.txt', failureEvent: true,
    projectRegistration: true,
  })
  assert.equal(readFileSync(join(data, 'bob-key.bin')).includes('fake-test-value'), false)
  assert.equal(readFileSync(marker, 'utf8'), 'existing file')
  assert.ok(projectCreated)
  assert.ok(require('node:fs').statSync(projectCreated).isDirectory())
  const pdfPath = join(projectCreated, 'report.pdf')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>',
    '<< /Length 22 >>\nstream\n0 0 0 rg 20 20 80 80 re f\nendstream',
  ]
  objects[3] = objects[3].replace('22', String('0 0 0 rg 20 20 80 80 re f\n'.length))
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const offset = pdf.length
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
    return offset
  })
  const xref = pdf.length
  pdf += 'xref\n0 5\n0000000000 65535 f \n' + offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('')
    + `trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  const japanesePdf = process.env.BOB_SMOKE_JAPANESE_PDF
  pdf = japanesePdf ? readFileSync(japanesePdf) : Buffer.from(pdf)
  writeFileSync(pdfPath, pdf)
  const stat = statSync(pdfPath)
  const db = new DatabaseSync(join(data, 'desktop.sqlite'))
  const run = db.prepare('SELECT id, session_id FROM runs LIMIT 1').get()
  const project = db.prepare('SELECT project_id FROM sessions WHERE id = ?').get(run.session_id)
  db.prepare("UPDATE runs SET status = 'completed', template_id = 'report-creation' WHERE id = ?").run(run.id)
  db.prepare('INSERT INTO artifacts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), project.project_id, run.id, pdfPath, 'application/pdf', stat.size,
      stat.birthtime.toISOString(), stat.mtime.toISOString(), `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.ino}`)
  db.close()
  const rendered = await window.webContents.executeJavaScript(`(async () => {
    const click = label => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === label)?.click()
    const waitFor = async read => {
      for (let index = 0; index < 100; index++) {
        const result = read()
        if (result) return result
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      throw new Error(document.body.textContent.slice(-800))
    }
    click('履歴')
    ;(await waitFor(() => document.querySelector('.history-row')?.textContent.includes('完了') && document.querySelector('.history-row'))).click()
    ;(await waitFor(() => [...document.querySelectorAll('button')].find(button => button.textContent === '結果を表示'))).click()
    await waitFor(() => {
      const canvas = document.querySelector('.pdf-paper canvas')
      if (${Boolean(japanesePdf)}) {
        if (!canvas || canvas.width < 450 || canvas.height < 220) return false
        // The report title is above the first horizontal rule.
        const pixels = canvas.getContext('2d').getImageData(150, 174, 300, 35).data
        let ink = 0
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] > 0 && pixels[i] < 120) ink++
        }
        return ink > 100
      }
      return canvas?.getContext('2d').getImageData(30, 140, 1, 1).data[3]
    })
    const runId = ${JSON.stringify(run.id)}
    const [artifact] = await window.bobDesktop.listArtifacts(runId)
    await window.bobDesktop.saveArtifact(artifact.id)
    await window.bobDesktop.exportArtifacts(runId)
    return true
  })()`)
  assert.equal(rendered, true)
  assert.deepEqual(readFileSync(join(folder, 'saved.pdf')), pdf)
  assert.equal(readFileSync(join(folder, 'saved.zip')).subarray(0, 2).toString(), 'PK')
  const csvPath = join(projectCreated, 'totals.csv')
  writeFileSync(csvPath, '区分,金額\nA,100\nB,250\n')
  const csvStat = statSync(csvPath)
  const analysisDb = new DatabaseSync(join(data, 'desktop.sqlite'))
  analysisDb.prepare("UPDATE runs SET template_id = 'data-analysis' WHERE id = ?").run(run.id)
  analysisDb.prepare('INSERT INTO artifacts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), project.project_id, run.id, csvPath, 'text/csv', csvStat.size,
      csvStat.birthtime.toISOString(), csvStat.mtime.toISOString(), `${csvStat.size}:${csvStat.mtimeMs}:${csvStat.ctimeMs}:${csvStat.ino}`)
  analysisDb.close()
  const summary = await window.webContents.executeJavaScript(`(async () => {
    const click = label => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === label)?.click()
    const waitFor = async selector => {
      for (let i = 0; i < 100; i++) {
        const node = document.querySelector(selector)
        if (node) return node
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      throw new Error('Missing ' + selector)
    }
    click('履歴')
    const deadline = Date.now() + 5000
    while (Date.now() < deadline) {
      if ((await window.bobDesktop.listRuns())[0].templateId === 'data-analysis') break
    }
    await new Promise(resolve => setTimeout(resolve, 200))
    ;(await waitFor('.history-row')).click()
    await waitFor('.run-panel')
    click('結果を表示')
    const grid = await waitFor('.metric-grid')
    return { values: [...grid.querySelectorAll('strong')].map(node => node.textContent),
      source: document.querySelector('.analysis-metrics select').selectedOptions[0].textContent }
  })()`)
  assert.deepEqual(summary, { values: ['2', '2', '175'], source: 'totals.csv' })
  console.log('Windows Electron startup, renderer, IPC and encrypted storage passed')
  clearTimeout(timeout)
  app.exit(0)
}).catch(error => {
  console.error(error)
  app.exit(1)
})
