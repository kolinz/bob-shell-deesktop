import { useEffect, useRef, useState } from 'react'
import { Download, FileText, FolderOpen } from 'lucide-react'
import type { Artifact, ArtifactPreview, Run } from '../shared/ipc'
import { summarizeCsv } from '../shared/csv-summary'

const api = window.bobDesktop

class PdfAssets {
  fetch({ kind, filename }: { kind: 'cMapUrl' | 'standardFontDataUrl'; filename: string }) {
    return api.readPdfAsset(kind, filename)
  }
}
const formatNumber = new Intl.NumberFormat('ja-JP', { maximumSignificantDigits: 12 })

function AnalysisMetrics({ items }: { items: Artifact[] }) {
  const csv = items.filter(item => item.mime === 'text/csv')
  const [selected, setSelected] = useState('')
  const source = csv.find(item => item.id === selected) ?? csv[0]
  const [result, setResult] = useState<{ id: string; summary?: ReturnType<typeof summarizeCsv>; error?: string }>()
  useEffect(() => {
    if (!source) return
    let disposed = false
    void api.previewArtifact(source.id).then(preview => {
      if (preview.kind !== 'text') throw new Error('CSVを読み込めませんでした。')
      if (preview.text.includes('\uFFFD')) throw new Error('UTF-8のCSVを用意してください。')
      const summary = summarizeCsv(preview.text)
      if (!disposed) setResult({ id: source.id, summary })
    }).catch((error: Error) => { if (!disposed) setResult({ id: source.id, error: error.message }) })
    return () => { disposed = true }
  }, [source])
  if (!source) return <p className="muted">指標を表示するには、成果物に集計用のCSVを含めてください。</p>
  const current = result?.id === source.id ? result : undefined
  return <section className="analysis-metrics" aria-label="CSVの集計">
    <label>集計元 <select value={source.id} onChange={event => setSelected(event.target.value)}>
      {csv.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    {!current && <p role="status">CSVを集計中…</p>}
    {current?.error && <p className="error" role="status">{current.error}</p>}
    {current?.summary && <div className="metric-grid">
      <article><h3>データ行数</h3><strong>{formatNumber.format(current.summary.rows)}</strong></article>
      <article><h3>列数</h3><strong>{formatNumber.format(current.summary.columnCount)}</strong></article>
      {current.summary.columns.map((column, index) => <article key={index}>
        <h3>{column.label}の平均</h3><strong>{formatNumber.format(column.mean)}</strong>
        <small>最小 {formatNumber.format(column.min)} · 最大 {formatNumber.format(column.max)} · {formatNumber.format(column.count)} 件</small>
      </article>)}
    </div>}
  </section>
}

function PdfPreview({ bytes, onError }: { bytes: Uint8Array; onError: (message: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(0)
  const [zoom, setZoom] = useState(1)
  useEffect(() => {
    let disposed = false
    let release = () => {}
    void Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url&no-inline')])
      .then(async ([pdf, worker]) => {
        if (disposed) return
        pdf.GlobalWorkerOptions.workerSrc = worker.default
        const task = pdf.getDocument({
          data: new Uint8Array(bytes), useWasm: false, useWorkerFetch: false,
          useSystemFonts: true, BinaryDataFactory: PdfAssets,
          cMapUrl: 'cmaps/', standardFontDataUrl: 'standard_fonts/',
        })
        release = () => { void task.destroy() }
        const document = await task.promise
        if (disposed) return
        setPages(document.numPages)
        const sheet = await document.getPage(page)
        const element = canvas.current
        if (disposed || !element) return
        const original = sheet.getViewport({ scale: 1 })
        const viewport = sheet.getViewport({ scale: Math.min(zoom, 2200 / Math.max(original.width, original.height)) })
        element.width = Math.ceil(viewport.width)
        element.height = Math.ceil(viewport.height)
        const rendering = sheet.render({ canvas: element, viewport })
        release = () => { rendering.cancel(); void task.destroy() }
        await rendering.promise
      }).catch(() => { if (!disposed) onError('PDFをプレビューできません。保存するか、外部アプリで開いてください。') })
    return () => { disposed = true; release() }
  }, [bytes, page, zoom, onError])
  return <>
    <div className="pdf-toolbar">
      <button onClick={() => setPage(page - 1)} disabled={page <= 1}>前へ</button>
      <span>{page} / {pages || '—'}</span>
      <button onClick={() => setPage(page + 1)} disabled={page >= pages}>次へ</button>
      <button aria-label="縮小" onClick={() => setZoom(zoom - .25)} disabled={zoom <= .5}>−</button>
      <span>{Math.round(zoom * 100)}%</span>
      <button aria-label="拡大" onClick={() => setZoom(zoom + .25)} disabled={zoom >= 2}>＋</button>
    </div>
    <div className="pdf-paper"><canvas ref={canvas} aria-label={`PDFの${page}ページ`} /></div>
  </>
}

export function Results({ run, back, revise }: { run: Run; back: () => void; revise: () => void }) {
  const report = run.templateId === 'report-creation'
  const analysis = run.templateId === 'data-analysis'
  const [tab, setTab] = useState(report ? 'プレビュー' : 'サマリー')
  const [items, setItems] = useState<Artifact[]>([])
  const [active, setActive] = useState<Artifact>()
  const [preview, setPreview] = useState<ArtifactPreview>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  useEffect(() => {
    let cancelled = false
    void api.listArtifacts(run.id).then(list => {
      if (cancelled) return
      setItems(list)
      if (report) setActive(list.find(item => item.mime === 'application/pdf') ?? list[0])
    }).catch((err: Error) => { if (!cancelled) setError(err.message) })
      .finally(() => { if (!cancelled) setBusy(false) })
    return () => { cancelled = true }
  }, [run.id, report])
  useEffect(() => {
    if (!active) return
    let cancelled = false
    void api.previewArtifact(active.id).then(value => { if (!cancelled) setPreview(value) })
      .catch((err: Error) => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [active])
  const action = (operation: Promise<void>) => { setError(''); void operation.catch((err: Error) => setError(err.message)) }
  const select = (item: Artifact) => {
    setError('')
    if (active?.id !== item.id) { setPreview(undefined); setActive(item) }
    setTab('プレビュー')
  }
  const tabs = report ? ['プレビュー', 'ファイル'] : analysis ? ['サマリー', 'グラフ', '分析レポート', 'ファイル', 'プレビュー'] : ['サマリー', 'ファイル', 'プレビュー']
  const displayed = tab === 'グラフ' ? items.filter(item => item.mime.startsWith('image/')) :
    tab === '分析レポート' ? items.filter(item => /pdf|markdown|wordprocessingml/.test(item.mime)) : items
  return <>
    <header className="section-header"><h1>{report ? '報告書作成' : `${run.projectName} — 結果`}</h1>
      <button className="primary" disabled={!items.length} onClick={() => action(api.exportArtifacts(run.id))}><Download size={16} /> ZIPで保存</button>
    </header>
    <nav className="result-tabs" aria-label="成果物の表示">
      {tabs.map(name => <button key={name} className={tab === name ? 'primary' : ''} aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}
    </nav>
    {busy && <p role="status">成果物を確認中…</p>}
    {tab === 'サマリー' && <section className="panel"><h2>結果の概要</h2>
      <p>確認できた成果物 {items.length} 件</p>
      {analysis && !busy && <AnalysisMetrics items={items} />}
      {run.message && <><h2>Bob Shellの応答</h2><p className="request">{run.message}</p></>}
    </section>}
    {tab === 'プレビュー' && active && <section className="panel artifact-preview" aria-label="ファイルのプレビュー">
      <h2>{active.name}</h2>
      {preview?.kind === 'pdf' && <PdfPreview key={active.id} bytes={preview.bytes} onError={setError} />}
      {preview?.kind === 'image' && <img src={preview.url} alt={active.name} onError={() => setError('画像をプレビューできません。保存するか、外部アプリで開いてください。')} />}
      {preview?.kind === 'text' && <pre>{preview.text}</pre>}
      {preview?.kind === 'external' && <p>{active.mime.includes('wordprocessingml')
        ? 'Wordファイルは外部アプリで開けます。内蔵プレビューを使うにはPDF版を生成してください。'
        : 'この形式は外部アプリで開けます。'}</p>}
      <div className="project-actions"><button onClick={() => action(api.saveArtifact(active.id))}>保存</button>
        <button onClick={() => action(api.openArtifact(active.id))}>外部アプリで開く</button></div>
    </section>}
    {tab !== 'プレビュー' && displayed.map(item => <article key={item.id} className="panel artifact-row">
      <FileText size={24} /><div><strong>{item.name}</strong>
        <small>{item.path}</small><small>{item.mime} · {item.size.toLocaleString('ja-JP')} バイト</small>
        <small>作成 {new Date(item.createdAt).toLocaleString('ja-JP')} · 更新 {new Date(item.modifiedAt).toLocaleString('ja-JP')}</small>
      </div>
      <button onClick={() => select(item)}>プレビュー</button>
      <button onClick={() => action(api.saveArtifact(item.id))}>保存</button>
      <button onClick={() => action(api.revealArtifact(item.id))}><FolderOpen size={16} /> Explorer</button>
    </article>)}
    {!busy && (tab === 'プレビュー' ? !active : !displayed.length) && <p className="panel muted">この表示に該当する成果物がありません。</p>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="project-actions result-actions"><button onClick={back}>依頼に戻る</button>
      <button onClick={revise}>修正を依頼</button></div>
  </>
}
