import { useEffect, useRef, useState } from 'react'
import { ChartColumn, FileText, LayoutGrid, Paperclip } from 'lucide-react'
import type { Attachment } from '../shared/ipc'
import { formats, templateSchema, type Template, type TemplateEntry, type TemplateValues } from '../shared/templates'

export const templateIcons = { 'chart-column': ChartColumn, 'file-text': FileText, 'layout-grid': LayoutGrid }
const api = window.bobDesktop
const inputTypes = ['text', 'textarea', 'select', 'checkbox', 'file'] as const
const inputLabels = { text: '1行テキスト', textarea: '複数行テキスト', select: '選択', checkbox: 'チェックボックス', file: 'ファイル' }
type Input = Template['inputs'][number]

export function TemplateForm({ item, preview = false, onConfirm, onError }: {
  item: Template; preview?: boolean
  onConfirm?: (prompt: string, mode: Template['mode'], files: Attachment[]) => void
  onError: (message: string) => void
}) {
  const [values, setValues] = useState<TemplateValues>({})
  const [files, setFiles] = useState<Record<string, Attachment>>({})
  const [busy, setBusy] = useState(false)
  const owned = useRef(new Set<string>())
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      for (const id of owned.current) void api.removeAttachment(id).catch(() => {})
      owned.current.clear()
    }
  }, [])
  const put = (key: string, value: string | boolean) => setValues(previous => ({ ...previous, [key]: value }))
  return <form className="panel template-form" onSubmit={event => {
    event.preventDefault()
    if (preview || busy) return
    setBusy(true)
    void api.prepareTemplate(item.id, values).then(result => {
      if (!mounted.current) return
      const chosen = Object.values(files)
      for (const id of result.attachmentIds) owned.current.delete(id)
      onConfirm?.(result.prompt, result.mode, result.attachmentIds.flatMap(id => chosen.filter(file => file.id === id)))
    }).catch((error: Error) => onError(error.message)).finally(() => setBusy(false))
  }}>
    {item.inputs.map(input => {
      const id = `template-field-${input.key}`
      const current = values[input.key]
      const value = typeof current === 'string' ? current : ''
      return <div className="template-field" key={input.key}>
        <label htmlFor={id}>{input.label}{input.required && <span className="required"> *</span>}</label>
        {input.type === 'textarea' && <textarea id={id} value={value} required={input.required} maxLength={10000} onChange={event => put(input.key, event.target.value)} />}
        {input.type === 'text' && <input id={id} value={value} required={input.required} maxLength={10000} onChange={event => put(input.key, event.target.value)} />}
        {input.type === 'select' && <select id={id} value={value} required={input.required} onChange={event => put(input.key, event.target.value)}>
          <option value="">選択してください</option>{input.options.map(option => <option key={option}>{option}</option>)}
        </select>}
        {input.type === 'checkbox' && <input id={id} type="checkbox" checked={current === true} required={input.required} onChange={event => put(input.key, event.target.checked)} />}
        {input.type === 'file' && <div className="project-actions">
          <button type="button" id={id} disabled={preview || busy} onClick={() => {
            setBusy(true)
            void api.pickAttachments().then(async ([file, ...rest]) => {
              await Promise.all(rest.map(extra => api.removeAttachment(extra.id)))
              if (!file) return
              if (!mounted.current) { await api.removeAttachment(file.id); return }
              if (!input.accept.some(extension => file.name.toLowerCase().endsWith(extension)) ||
                  file.size > (input.maxBytes ?? 20 * 1024 * 1024)) {
                await api.removeAttachment(file.id)
                throw new Error(`対応形式・容量を確認してください（${input.accept.join('、')}）。`)
              }
              owned.current.add(file.id)
              if (files[input.key]) {
                await api.removeAttachment(files[input.key].id)
                owned.current.delete(files[input.key].id)
              }
              if (!mounted.current) return
              setFiles(previous => ({ ...previous, [input.key]: file }))
              put(input.key, file.id)
            }).catch((error: Error) => onError(error.message)).finally(() => setBusy(false))
          }}><Paperclip size={16} /> {files[input.key]?.name ?? 'ファイルを選択'}</button>
          {files[input.key] && <button type="button" disabled={busy} onClick={() => {
            const file = files[input.key]
            void api.removeAttachment(file.id).then(() => {
              owned.current.delete(file.id)
              setFiles(previous => Object.fromEntries(Object.entries(previous).filter(([name]) => name !== input.key)))
              put(input.key, '')
            }).catch((error: Error) => onError(error.message))
          }}>外す</button>}
        </div>}
      </div>
    })}
    {!preview && <button className="primary" disabled={busy}>依頼内容を確認</button>}
  </form>
}

function Editor({ item, onSave, onCancel, onError }: {
  item?: TemplateEntry; onSave: (value: Template, update: boolean) => Promise<void>; onCancel: () => void; onError: (message: string) => void
}) {
  const [draft, setDraft] = useState<Template>(() => {
    if (item) {
      const { builtin, ...definition } = item
      return builtin ? { ...definition, id: crypto.randomUUID(), name: definition.name.slice(0, 96) + '（複製）', enabled: true }
        : definition
    }
    return {
      schemaVersion: 1, id: crypto.randomUUID(), name: '', description: '', category: 'その他', icon: 'layout-grid',
      enabled: true, mode: 'agent', inputs: [], promptTemplate: '', outputs: [],
    }
  })
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<Template>()
  const patch = (value: Partial<Template>) => { setDraft(previous => ({ ...previous, ...value })); setPreview(undefined) }
  const field = (index: number, value: Input) => patch({ inputs: draft.inputs.map((entry, position) => position === index ? value : entry) })
  const validated = () => {
    const result = templateSchema.safeParse(draft)
    if (!result.success) {
      onError(result.error.issues.map(issue => `${issue.path.join('.')} — ${issue.message}`).join('\n'))
      return undefined
    }
    return result.data
  }
  return <>
    <form className="panel template-form" onSubmit={event => {
      event.preventDefault()
      const value = validated()
      if (!value || saving) return
      setSaving(true)
      onError('')
      void onSave(value, Boolean(item && !item.builtin)).catch((error: Error) => onError(error.message)).finally(() => setSaving(false))
    }}>
      <h2>{item?.builtin ? '標準テンプレートを複製して編集' : item ? 'テンプレートを編集' : '新規テンプレート'}</h2>
      <label>名称 <input required maxLength={100} value={draft.name} onChange={event => patch({ name: event.target.value })} /></label>
      <label>説明 <input maxLength={500} value={draft.description} onChange={event => patch({ description: event.target.value })} /></label>
      <label>カテゴリ <input required maxLength={100} value={draft.category} onChange={event => patch({ category: event.target.value })} /></label>
      <label>アイコン <select value={draft.icon} onChange={event => patch({ icon: event.target.value as Template['icon'] })}>
        <option value="layout-grid">一覧</option><option value="chart-column">グラフ</option><option value="file-text">文書</option>
      </select></label>
      <label>モード <select value={draft.mode} onChange={event => patch({ mode: event.target.value as Template['mode'] })}>
        <option value="ask">相談</option><option value="plan">計画</option><option value="agent">実行</option>
      </select></label>
      <label>依頼文 <textarea required maxLength={10000} value={draft.promptTemplate} placeholder="入力を参照するには {{入力キー}} を使用" onChange={event => patch({ promptTemplate: event.target.value })} /></label>
      <fieldset><legend>成果物形式</legend>{formats.map(format => <label key={format} className="format-option">
        <input type="checkbox" checked={draft.outputs.includes(format)} onChange={event => patch({
          outputs: event.target.checked ? [...draft.outputs, format] : draft.outputs.filter(value => value !== format),
        })} />{format.toUpperCase()}
      </label>)}</fieldset>
      <h3>入力項目</h3>
      {draft.inputs.map((entry, index) => <fieldset className="template-input-editor" key={index}>
        <legend>入力項目 {index + 1}</legend>
        <label>入力キー <input value={entry.key} onChange={event => field(index, { ...entry, key: event.target.value })} /></label>
        <label>表示名 <input value={entry.label} onChange={event => field(index, { ...entry, label: event.target.value })} /></label>
        <label>種類 <select value={entry.type} onChange={event => {
          const type = event.target.value as Input['type']
          const base = { key: entry.key, label: entry.label, required: entry.required }
          field(index, type === 'select' ? { ...base, type, options: ['選択肢'] } :
            type === 'file' ? { ...base, type, accept: ['.txt'] } : { ...base, type })
        }}>{inputTypes.map(type => <option value={type} key={type}>{inputLabels[type]}</option>)}</select></label>
        <label><input type="checkbox" checked={entry.required} onChange={event => field(index, { ...entry, required: event.target.checked })} /> 必須</label>
        {entry.type === 'select' && <label>選択肢（カンマ区切り） <input value={entry.options.join(',')} onChange={event => field(index, { ...entry, options: event.target.value.split(',') })} /></label>}
        {entry.type === 'file' && <>
          <label>拡張子（カンマ区切り） <input value={entry.accept.join(',')} onChange={event => field(index, { ...entry, accept: event.target.value.split(',') as typeof entry.accept })} /></label>
          <label>上限（バイト） <input type="number" min={1} max={20 * 1024 * 1024} value={entry.maxBytes ?? ''} onChange={event => field(index, { ...entry, maxBytes: event.target.value ? Number(event.target.value) : undefined })} /></label>
        </>}
        <button type="button" onClick={() => patch({ inputs: draft.inputs.filter((_, position) => position !== index) })}>項目を削除</button>
      </fieldset>)}
      <div className="project-actions">
        <button type="button" disabled={draft.inputs.length >= 20} onClick={() => {
          let index = 1
          while (draft.inputs.some(input => input.key === `field${index}`)) index++
          patch({ inputs: [...draft.inputs, { key: `field${index}`, label: '入力項目', required: false, type: 'text' }] })
        }}>入力項目を追加</button>
        <button type="button" onClick={() => setPreview(validated())}>フォームをプレビュー</button>
        <button type="button" disabled={saving} onClick={onCancel}>キャンセル</button>
        <button className="primary" disabled={saving}>保存</button>
      </div>
    </form>
    {preview && <section><h2>入力フォームのプレビュー</h2><TemplateForm item={preview} preview onError={onError} /></section>}
  </>
}

export function TemplateManager({ items, setItems, open, onError }: {
  items: TemplateEntry[]; setItems: (items: TemplateEntry[]) => void; open: (item: TemplateEntry) => void; onError: (message: string) => void
}) {
  const [editor, setEditor] = useState<TemplateEntry | 'new'>()
  const [category, setCategory] = useState('')
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const change = (action: Promise<TemplateEntry[]>) => {
    setBusy(true)
    void action.then(setItems).catch((error: Error) => onError(error.message)).finally(() => setBusy(false))
  }
  const categories = [...new Set(items.map(item => item.category))]
  return <>
    <header className="section-header"><div><h1>テンプレート管理</h1><p>よく使う作業のテンプレートを登録・編集できます。</p></div>
      <div className="project-actions"><button disabled={busy} onClick={() => change(api.importTemplate())}>インポート</button>
        <button className="primary" onClick={() => setEditor('new')}>＋ 新規テンプレート</button></div>
    </header>
    {editor && <Editor key={editor === 'new' ? editor : editor.id} item={editor === 'new' ? undefined : editor}
      onCancel={() => setEditor(undefined)} onError={onError} onSave={async (value, update) => {
        setItems(await api.saveTemplate(value, update)); setEditor(undefined)
      }} />}
    <div className="project-filters">
      <button className={!category ? 'primary' : ''} onClick={() => setCategory('')}>すべて ({items.length})</button>
      {categories.map(value => <button className={category === value ? 'primary' : ''} key={value} onClick={() => setCategory(value)}>{value}</button>)}
      <input aria-label="テンプレートを検索" placeholder="テンプレートを検索…" value={search} onChange={event => setSearch(event.target.value)} />
    </div>
    {items.filter(item => (!category || item.category === category) &&
      `${item.name} ${item.description}`.toLowerCase().includes(search.toLowerCase())).map(item => {
      const Icon = templateIcons[item.icon]
      return <article className="panel template-row" key={item.id}>
        <span className="tile"><Icon size={27} /></span>
        <div><strong>{item.name}</strong> {item.builtin && <small className="template-tag">標準</small>}
          <p>{item.description}</p></div>
        <label><input type="checkbox" checked={item.enabled} disabled={busy} onChange={event => change(api.enableTemplate(item.id, event.target.checked))} /> 有効</label>
        <div className="template-row-actions">
          <button disabled={!item.enabled} onClick={() => open(item)}>使う</button>
          <button disabled={busy} onClick={() => { onError(''); setEditor(item) }}>{item.builtin ? '複製して編集' : '編集'}</button>
          <button disabled={busy} onClick={() => change(api.duplicateTemplate(item.id))}>複製</button>
          <button onClick={() => { void api.exportTemplate(item.id).catch((error: Error) => onError(error.message)) }}>エクスポート</button>
          {!item.builtin && <button disabled={busy} onClick={() => {
            if (window.confirm(`「${item.name}」を削除しますか？`)) change(api.removeTemplate(item.id))
          }}>削除</button>}
        </div>
      </article>
    })}
  </>
}
