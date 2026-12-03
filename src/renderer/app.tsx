import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Folder, History, House, LayoutGrid, Paperclip, PlusCircle, Send, Settings } from 'lucide-react'
import type { Attachment, Project, Run, RunEvent, RunInput, Status } from '../shared/ipc'
import type { TemplateEntry } from '../shared/templates'
import { TemplateForm, TemplateManager, templateIcons } from './templates'
import { Results } from './artifacts'
import './styles.css'

const navigation = [
  { title: 'ホーム', icon: House }, { title: '新しい依頼', icon: PlusCircle },
  { title: 'プロジェクト', icon: Folder }, { title: '履歴', icon: History },
  { title: 'テンプレート', icon: LayoutGrid }, { title: '設定', icon: Settings },
]
const runLabels = { running: '実行中', completed: '完了', failed: '失敗', interrupted: '中断' }
const eventLabels: Record<string, string> = {
  'attachment.staged': '添付を作業フォルダにコピー',
  'run.started': 'Bob Shellを起動', 'message.complete': '応答を受信', 'tool.started': '作業を開始', 'tool.completed': 'ツールの結果を受信',
  'run.warning': '出力の確認が必要', 'run.completed': '実行完了', 'run.failed': '実行失敗', 'run.interrupted': '実行中断',
}

function App() {
  const [page, setPage] = useState('ホーム')
  const [status, setStatus] = useState<Status>()
  const [key, setKey] = useState('')
  const [prompt, setPrompt] = useState('')
  const [request, setRequest] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [testingConnection, setTestingConnection] = useState(false)
  const [connection, setConnection] = useState<{ ok: boolean; message: string }>()
  const [changingCredentials, setChangingCredentials] = useState(false)
  const [teamDraft, setTeamDraft] = useState<string>()
  const [connectionSource, setConnectionSource] = useState<'environment' | 'saved'>()
  const testSource = connectionSource ?? status?.credentialSource ?? (status?.environmentKeyConfigured ? 'environment' : 'saved')
  const teamChanged = (teamDraft?.trim() ?? status?.teamId ?? '') !== (status?.teamId ?? '')
  const [projects, setProjects] = useState<Project[]>([])
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('updated')
  const [projectForm, setProjectForm] = useState<{ id?: string; name: string }>()
  const [savingProject, setSavingProject] = useState(false)
  const [runs, setRuns] = useState<Run[]>([])
  const [runId, setRunId] = useState('')
  const [target, setTarget] = useState('')
  const [mode, setMode] = useState<RunInput['mode']>('ask')
  const [previousRunId, setPreviousRunId] = useState<string>()
  const [starting, setStarting] = useState(false)
  const [historyQuery, setHistoryQuery] = useState('')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [runEvents, setRunEvents] = useState<RunEvent[]>([])
  const [templates, setTemplates] = useState<TemplateEntry[]>([])
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateEntry>()
  const [requestTemplateId, setRequestTemplateId] = useState<string>()
  const [wordLayout, setWordLayout] = useState<Attachment>()
  const [selectingLayout, setSelectingLayout] = useState(false)
  function clearWordLayout() {
    if (wordLayout) void window.bobDesktop.removeAttachment(wordLayout.id).catch(() => {})
    setWordLayout(undefined)
  }
  const currentRun = runs.find(run => run.id === runId)
  const activeRun = runs.some(run => run.status === 'running')
  function updateProjects(action: Promise<Project[]>) {
    setError('')
    void action.then(setProjects).catch((err: Error) => setError(err.message))
  }
  function refresh(action: Promise<Status>) {
    setError('')
    void action.then(setStatus).catch((err: Error) => setError(err.message))
  }
  useEffect(() => {
    updateProjects(window.bobDesktop.listProjects())
    void window.bobDesktop.listTemplates().then(setTemplates).catch((err: Error) => setError(err.message))
    void window.bobDesktop.listRuns().then(setRuns).catch((err: Error) => setError(err.message))
    refresh(window.bobDesktop.getStatus().then(initial => {
      if (!initial.setupComplete) setPage('設定')
      return initial
    }))
  }, [])
  useEffect(() => {
    if (!activeRun) return
    let disposed = false
    const timer = window.setInterval(() => {
      void window.bobDesktop.listRuns().then(items => { if (!disposed) setRuns(items) })
        .catch((err: Error) => { if (!disposed) setError(err.message) })
    }, 700)
    return () => { disposed = true; window.clearInterval(timer) }
  }, [activeRun])
  useEffect(() => {
    if (page !== '処理の進捗' || !runId) return
    let disposed = false
    const load = () => {
      void window.bobDesktop.getRunEvents(runId).then(events => { if (!disposed) setRunEvents(events) })
        .catch((err: Error) => { if (!disposed) setError(err.message) })
    }
    load()
    const timer = currentRun?.status === 'running' ? window.setInterval(load, 700) : undefined
    return () => { disposed = true; window.clearInterval(timer) }
  }, [page, runId, currentRun?.status])
  function navigate(title: string) {
    setPage(title)
    setError('')
    setNotice('')
    if (title === '履歴') void window.bobDesktop.listRuns().then(setRuns).catch((err: Error) => setError(err.message))
  }
  function addAttachments(selection: Promise<Attachment[]>) {
    void selection.then(items => setAttachments(previous => [...previous, ...items]))
      .catch((err: Error) => setError(err.message))
  }
  function startRequest() {
    if (!target || !request || starting || attachments.length > 10) return
    setStarting(true)
    setError('')
    void window.bobDesktop.startRun({ projectId: target, prompt: request, mode, previousRunId,
      attachmentIds: attachments.map(item => item.id), templateId: requestTemplateId, wordLayoutId: wordLayout?.id })
      .then(run => {
        setRuns(items => [run, ...items])
        setRunId(run.id)
        setPrompt('')
        setRequest('')
        setPreviousRunId(undefined)
        setRequestTemplateId(undefined)
        setWordLayout(undefined)
        setAttachments([])
      }).catch((err: Error) => setError(err.message)).finally(() => setStarting(false))
  }
  const composer = <><form className="composer" onDragOver={event => event.preventDefault()} onDrop={event => {
    event.preventDefault()
    if (!starting) addAttachments(window.bobDesktop.addDroppedAttachments(Array.from(event.dataTransfer.files)))
  }} onSubmit={event => {
    event.preventDefault()
    if (prompt.trim()) { setRequest(prompt.trim()); navigate('新しい依頼') }
  }}>
    <textarea aria-label="依頼内容" maxLength={20000} placeholder="依頼を自由に入力できます…" value={prompt} onChange={event => setPrompt(event.target.value)} />
    <button type="button" disabled={starting} aria-label="ファイルを添付" onClick={() => addAttachments(window.bobDesktop.pickAttachments())}><Paperclip size={19} /></button>
    <button className="primary" disabled={!prompt.trim()} aria-label="依頼内容を確認"><Send size={19} /></button>
  </form>{attachments.length > 0 && <ul className="attachments">{attachments.map(item => <li key={item.id}>
    {item.name} ({Math.ceil(item.size / 1024)} KB)
    <button disabled={starting} aria-label={`${item.name}を外す`} onClick={() => {
      void window.bobDesktop.removeAttachment(item.id).then(() => setAttachments(items => items.filter(file => file.id !== item.id)))
        .catch((err: Error) => setError(err.message))
    }}>外す</button>
  </li>)}</ul>}</>
  function openTemplate(item: TemplateEntry) { setSelectedTemplate(item); navigate('テンプレート入力') }
  const cards = <div className="cards">{templates.filter(item => item.builtin && item.enabled).map(item => {
    const Icon = templateIcons[item.icon]
    return <button className="card" key={item.id} onClick={() => openTemplate(item)}>
      <span className="tile"><Icon size={31} /></span><span><strong>{item.name}</strong><small>{item.description}</small></span>
    </button>
  })}</div>

  return <div className="shell">
    <aside aria-label="メインナビゲーション">
      {navigation.map(({ title, icon: Icon }) => <button className={page === title ? 'selected' : ''} key={title}
        aria-current={page === title ? 'page' : undefined} onClick={() => navigate(title)}><Icon size={20} />{title}</button>)}
    </aside>
    <main>
      {page === 'ホーム' && <>
        <div className="hero"><h1>こんにちは！Bobです 👋</h1><p>データ分析や報告書の作成など、<br />やりたいことを自然な言葉で教えてください。</p></div>
        {cards}{composer}
        <section><h2>最近のプロジェクト</h2>{projects.length ?
          projects.slice(0, 3).map(project => <button className="recent" key={project.id} onClick={() => {
            setQuery(project.name)
            navigate('プロジェクト')
          }}><Folder size={18} />{project.name}</button>) :
          <p className="muted">まだプロジェクトがありません。</p>}</section>
        <button className="status" onClick={() => navigate('設定')}>{status?.version ? 'Bob Shell 接続未検証' : 'Bob Shell の設定を確認'}</button>
      </>}
      {page === '新しい依頼' && <>
        <h1>新しい依頼</h1>
        {currentRun && <section className="panel run-panel">
          <header className="section-header"><h2>{currentRun.projectName} · {runLabels[currentRun.status]}</h2>
            {currentRun.status === 'running' && <button onClick={() => {
              void window.bobDesktop.cancelRun(currentRun.id).catch((err: Error) => setError(err.message))
            }}>実行をキャンセル</button>}
            {currentRun.status === 'completed' && <button onClick={() => {
              setTarget(currentRun.projectId); setMode(currentRun.mode); setPreviousRunId(currentRun.id)
              setRequestTemplateId(currentRun.templateId); setRequest('')
            }}>続きの依頼</button>}
          </header>
          <p className="request">{currentRun.prompt}</p>
          <button onClick={() => { setRunEvents([]); navigate('処理の進捗') }}>処理の進捗・ログ</button>
          {currentRun.status === 'completed' && <button onClick={() => navigate('結果')}>結果を表示</button>}
          {currentRun.step && <p className="connection" role="status">{currentRun.step}</p>}
          {currentRun.message && <p className="request">{currentRun.message}</p>}
        </section>}
        {previousRunId && <p className="connection">完了した依頼への追加指示
          {' '}<button onClick={() => { setPreviousRunId(undefined); setRequestTemplateId(undefined) }}>新しい依頼に切り替える</button>
        </p>}
        {composer}
        {request && <section className="panel run-panel">
          <h2>実行前の確認</h2><p className="request">{request}</p>
          <div className="project-actions">
            <label htmlFor="run-project">プロジェクト</label>
            <select id="run-project" value={target} disabled={!!previousRunId || starting} onChange={event => setTarget(event.target.value)}>
              <option value="">選択してください</option>
              {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
            <label htmlFor="run-mode">モード</label>
            <select id="run-mode" value={mode} disabled={starting} onChange={event => {
              const value = event.target.value
              if (value === 'ask' || value === 'plan' || value === 'agent') setMode(value)
            }}><option value="ask">相談</option><option value="plan">計画</option><option value="agent">実行</option></select>
          </div>
          <p className="run-folder">作業フォルダ {projects.find(project => project.id === target)?.path ?? '未選択'}</p>
          <p>添付 {attachments.length ? attachments.map(item => item.name).join('、') : 'なし'}</p>
          <section className="word-layout">
            <h3>Word固定レイアウト</h3>
            <p>ひな形を選ぶと、差し込み欄に文章を入れたWord文書を作成します。</p>
            <p><code>{'{{body}}'}</code> は必須です。タイトル・概要・日付・対象読者には <code>{'{{title}} {{summary}} {{date}} {{audience}}'}</code> を使えます。</p>
            <button disabled={starting || selectingLayout} onClick={() => {
              setSelectingLayout(true)
              void window.bobDesktop.pickAttachments().then(async ([file, ...extra]) => {
                await Promise.all(extra.map(item => window.bobDesktop.removeAttachment(item.id)))
                if (!file) return
                if (!file.name.toLowerCase().endsWith('.docx')) {
                  await window.bobDesktop.removeAttachment(file.id)
                  throw new Error('Wordのひな形（.docx）を選択してください。')
                }
                clearWordLayout()
                setWordLayout(file)
                setError('')
              }).catch((err: Error) => setError(err.message)).finally(() => setSelectingLayout(false))
            }}>{wordLayout ? 'ひな形を変更' : 'Wordひな形を選択'}</button>
            {wordLayout && <p>{wordLayout.name} <button disabled={starting || selectingLayout} onClick={clearWordLayout}>外す</button> · 出力形式 Word（.docx）</p>}
          </section>
          <p>Bob Shellはユーザーの権限で動きます。非対話モードではツールが事前承認されます。</p>
          {!projects.length && <button onClick={() => navigate('プロジェクト')}>プロジェクトを作成</button>}
          <button className="primary" disabled={!projects.some(project => project.id === target) || starting || selectingLayout || attachments.length > 10} onClick={startRequest}>依頼を実行</button>
        </section>}
      </>}
      {page === '処理の進捗' && currentRun && <>
        <header className="section-header"><h1>処理の進捗</h1>
          {currentRun.status === 'running' && <button className="cancel-run" onClick={() => {
            void window.bobDesktop.cancelRun(currentRun.id).catch((err: Error) => setError(err.message))
          }}>実行をキャンセル</button>}
        </header>
        <h2>プロジェクト {currentRun.projectName}</h2>
        <div className="progress-layout">
          <section className="panel"><h2>作業ステップ</h2>
            <p role="status">{runLabels[currentRun.status]}</p>
            {runEvents.filter(event => event.type === 'tool.started').map(event => <p className="observed-step" key={event.seq}>{event.text}</p>)}
            {currentRun.status !== 'running' && currentRun.message && <p className="request">{currentRun.message}</p>}
          </section>
          <section className="panel"><h2>実行ログ</h2>
            {runEvents.length === 0 && <p className="muted">まだイベントはありません。</p>}
            <ol className="event-log">{runEvents.map(event => <li key={event.seq}>
              <time dateTime={event.at}>{new Date(event.at).toLocaleTimeString('ja-JP')}</time>
              {' '}{eventLabels[event.type] ?? event.type}{event.text && ` · ${event.text}`}
            </li>)}</ol>
          </section>
        </div>
        <div className="panel progress-summary">
          <span>処理時間 {Math.max(0, Math.floor(((currentRun.endedAt ? Date.parse(currentRun.endedAt) : Date.now()) - Date.parse(currentRun.startedAt)) / 1000))}秒</span>
          <span>実行モード {{ ask: '相談', plan: '計画', agent: '実行' }[currentRun.mode]}</span>
          <span>作業フォルダ {projects.find(project => project.id === currentRun.projectId)?.path ?? '登録解除済み'}</span>
        </div>
        <button onClick={() => navigate('新しい依頼')}>依頼に戻る</button>
      </>}
      {page === '結果' && currentRun && <Results key={currentRun.id} run={currentRun} back={() => navigate('新しい依頼')} revise={() => {
        setTarget(currentRun.projectId)
        setMode(currentRun.mode)
        setPreviousRunId(currentRun.id)
        setRequestTemplateId(currentRun.templateId)
        setPrompt('')
        setRequest('')
        navigate('新しい依頼')
      }} />}
      {page === 'プロジェクト' && <>
        <header className="section-header"><h1>プロジェクト</h1>
          <div className="project-actions">
            <button onClick={() => updateProjects(window.bobDesktop.registerProject())}>フォルダを登録</button>
            <button className="primary" onClick={() => setProjectForm({ name: '' })}>＋ 新規プロジェクト</button>
          </div>
        </header>
        {projectForm && <form className="panel project-editor" onSubmit={event => {
          event.preventDefault()
          const name = projectForm.name.trim()
          if (!name || savingProject) return
          setSavingProject(true)
          setError('')
          const operation = projectForm.id ? window.bobDesktop.renameProject(projectForm.id, name)
            : window.bobDesktop.createProject(name)
          void operation.then(items => {
            setProjects(items)
            setQuery('')
            setProjectForm(undefined)
          }).catch((err: Error) => setError(err.message)).finally(() => setSavingProject(false))
        }}>
          <label htmlFor="project-name">プロジェクト名</label>
          <input id="project-name" maxLength={100} required disabled={savingProject} value={projectForm.name}
            onChange={event => setProjectForm({ ...projectForm, name: event.target.value })} />
          <button type="button" disabled={savingProject} onClick={() => setProjectForm(undefined)}>キャンセル</button>
          <button className="primary" disabled={savingProject || !projectForm.name.trim()}>{projectForm.id ? '保存' : '作成'}</button>
        </form>}
        <div className="project-filters">
          <input aria-label="プロジェクトを検索" placeholder="プロジェクトを検索…" value={query} onChange={event => setQuery(event.target.value)} />
          <select aria-label="並び替え" value={sort} onChange={event => setSort(event.target.value)}>
            <option value="updated">更新日時</option><option value="name">名前</option>
          </select>
        </div>
        {!projects.length && <p className="panel muted">まだプロジェクトがありません。</p>}
        {projects.filter(project => project.name.toLowerCase().includes(query.toLowerCase()))
          .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'ja') : b.updatedAt.localeCompare(a.updatedAt))
          .map(project => <article className="panel project-row" key={project.id}>
            <Folder size={27} /><div><strong>{project.name}</strong><small>{project.path}</small></div>
            <button onClick={() => {
              setError('')
              void window.bobDesktop.openProject(project.id).catch((err: Error) => setError(err.message))
            }}>フォルダを開く</button>
            <button onClick={() => setProjectForm({ id: project.id, name: project.name })}>名前を変更</button>
            <button onClick={() => {
              if (window.confirm(`「${project.name}」の登録を解除しますか？ 作業フォルダはそのまま使えます。`)) {
                updateProjects(window.bobDesktop.unregisterProject(project.id))
              }
            }}>登録解除</button>
          </article>)}
      </>}
      {page === '履歴' && <><h1>履歴</h1>
        <input aria-label="履歴を検索" placeholder="依頼やプロジェクトを検索…" value={historyQuery} onChange={event => setHistoryQuery(event.target.value)} />
        {!runs.length && <p className="panel muted">表示できる履歴はまだありません。</p>}
        {runs.filter(run => [run.prompt, run.projectName, run.message].some(text => text.toLowerCase().includes(historyQuery.toLowerCase())))
          .map(run => <button className="recent history-row" key={run.id} onClick={() => {
            setRunId(run.id); setRequest(''); setPreviousRunId(undefined); setRequestTemplateId(undefined); navigate('新しい依頼')
          }}><History size={18} /><span>{run.projectName} · {runLabels[run.status]}<small>{run.prompt.slice(0, 90)}</small></span></button>)}
      </>}
      {page === 'テンプレート' && <TemplateManager items={templates} setItems={setTemplates} open={openTemplate} onError={setError} />}
      {page === 'テンプレート入力' && selectedTemplate && <>
        <h1>{selectedTemplate.name}</h1><p>{selectedTemplate.description}</p>
        <div className="template-layout">
          <ol aria-label="テンプレートの進行状況"><li aria-current="step">入力</li><li>確認</li><li>実行</li><li>結果</li></ol>
          <TemplateForm key={selectedTemplate.id} item={selectedTemplate} onError={setError} onConfirm={(text, nextMode, files) => {
            const retained = new Set(files.map(file => file.id))
            for (const file of attachments) {
              if (!retained.has(file.id)) void window.bobDesktop.removeAttachment(file.id).catch((err: Error) => setError(err.message))
            }
            setAttachments(files)
            setPreviousRunId(undefined)
            setRequestTemplateId(selectedTemplate.id)
            setRequest(text)
            setPrompt(text)
            setMode(nextMode)
            navigate('新しい依頼')
          }} />
        </div>
      </>}
      {page === '設定' && <>
        <h1>設定</h1>
        {status && !status.setupComplete && <section className="panel setup">
          <h2>初回セットアップ</h2>
          <p>Bob Shellの実行ファイルとAPIキーを確認し、作業フォルダを選んでください。Bob Shellの設定は後からでもできます。</p>
          <button className="primary" onClick={() => {
            refresh(window.bobDesktop.finishSetup().then(next => { navigate('ホーム'); return next }))
          }}>{status.version && (status.keyConfigured || status.environmentKeyConfigured) ? '設定を完了' : 'ホームへ進む'}</button>
        </section>}
        <section className="panel settings">
          <h2>Bob Shell 連携</h2>
          <label htmlFor="path">実行ファイルのパス</label>
          <input id="path" readOnly value={status?.path ?? ''} placeholder="Bob Shell が見つかりません" />
          <button disabled={testingConnection || changingCredentials} onClick={() => {
            setConnection(undefined)
            setChangingCredentials(true)
            refresh(window.bobDesktop.chooseCli().finally(() => setChangingCredentials(false)))
          }}>参照…</button>
          <span>バージョン</span><output>{status?.version ?? '未確認'}</output>
          <button onClick={() => refresh(window.bobDesktop.getStatus())}>確認</button>
          <label htmlFor="api-key">認証（APIキー）</label>
          <input id="api-key" type="password" autoComplete="off" value={key} onChange={event => setKey(event.target.value)}
            placeholder={status?.keyConfigured ? '保存済み' : 'APIキーを入力'} />
          <button className="primary" disabled={!key.trim() || testingConnection || changingCredentials} onClick={() => {
            const value = key
            setKey(''); setError(''); setNotice('')
            setConnection(undefined)
            setChangingCredentials(true)
            void window.bobDesktop.setKey(value).then(next => {
              setStatus(next); setNotice('APIキーを保存しました。接続は未検証です。')
            }).catch((err: Error) => setError(err.message)).finally(() => setChangingCredentials(false))
          }}>保存</button>
          <label htmlFor="bob-team-id">チームID（CLIに渡す値）</label>
          <input id="bob-team-id" value={teamDraft ?? status?.teamId ?? ''} maxLength={128}
            placeholder="Generalキーは入力、Inferenceキーは通常空欄" disabled={testingConnection || changingCredentials}
            onChange={event => { setTeamDraft(event.target.value); setConnection(undefined) }} />
          <button disabled={!teamChanged || testingConnection || changingCredentials} onClick={() => {
            if (teamDraft === undefined) return
            setChangingCredentials(true)
            setError('')
            void window.bobDesktop.setTeamId(teamDraft).then(next => {
              setStatus(next); setTeamDraft(undefined); setNotice('チームIDを保存しました。接続は未検証です。')
            }).catch(() => setError('チームIDの入力形式を確認してください。'))
              .finally(() => setChangingCredentials(false))
          }}>保存</button>
          <div className={`connection connection-test${connection && !testingConnection ? connection.ok ? ' connection-ok' : ' connection-failed' : ''}`}>
            <div>
              <p role="status">{testingConnection ? 'Bob Shellとの接続を確認中…' : connection?.message || notice ||
                (status?.version ? 'CLIを検出しました。接続は未検証です。' : 'Bob Shellのインストールと実行ファイルを確認してください。')}</p>
              <label>テストに使うキー <select value={testSource} disabled={testingConnection || changingCredentials}
                onChange={event => {
                  setConnectionSource(event.target.value === 'environment' ? 'environment' : 'saved')
                  setConnection(undefined)
                  setNotice('')
                }}>
                <option value="environment" disabled={!status?.environmentKeyConfigured}>環境変数 BOB_API_KEY</option>
                <option value="saved">設定に保存したAPIキー</option>
              </select></label>
              {testSource === 'saved' && key.trim() && <p>入力中のキーを試すには、先にAPIキー欄の「保存」を押してください。</p>}
              <small>接続テストでBobcoinsが消費される場合があります。</small>
            </div>
            <button disabled={testingConnection || changingCredentials} onClick={() => {
              setTestingConnection(true)
              setConnection(undefined)
              setNotice('')
              setError('')
              void window.bobDesktop.testConnection(teamDraft?.trim(), testSource).then(async result => {
                if (result.ok) {
                  setStatus(await window.bobDesktop.getStatus())
                  setTeamDraft(undefined)
                }
                setConnection(result)
              })
                .catch((err: Error) => setConnection({ ok: false, message: err.message }))
                .finally(() => setTestingConnection(false))
            }}>接続テスト</button>
          </div>
          <label htmlFor="workspace">作業フォルダ</label>
          <input id="workspace" readOnly value={status?.workspace ?? ''} />
          <button onClick={() => refresh(window.bobDesktop.chooseWorkspace())}>参照…</button>
        </section>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
    </main>
  </div>
}

createRoot(document.getElementById('root')!).render(<App />)
