import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, extname, isAbsolute, join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'

export function locateBob(selected?: string) {
  const candidates = selected ? [selected] : (process.env.PATH ?? '').split(';')
    .filter(isAbsolute).flatMap(folder => ['bob.exe', 'bob.cmd'].map(name => join(folder, name)))
  for (const path of candidates) {
    if (!isAbsolute(path) || !existsSync(path)) continue
    if (extname(path).toLowerCase() === '.exe') return { path, command: path, prefix: [] }
    if (extname(path).toLowerCase() !== '.cmd') continue
    const folder = dirname(path)
    const script = join(folder, 'node_modules', '@ibm', 'bob', 'dist', 'bob.js')
    const node = [folder, ...(process.env.PATH ?? '').split(';')].filter(isAbsolute)
      .map(dir => join(dir, 'node.exe')).find(existsSync)
    if (node && existsSync(script)) return { path, command: node, prefix: [script] }
  }
}

export function probeBob(args: string[], selected?: string, cwd?: string) {
  const cli = locateBob(selected)
  if (!cli) return Promise.resolve({ code: null, output: '', error: 'not-found' })
  const env = { ...process.env }
  delete env.BOB_API_KEY
  return new Promise<{ code: number | null; output: string; error: string }>(resolve => {
    const child = spawn(cli.command, [...cli.prefix, ...args], {
      cwd, env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    let error = ''
    const timer = setTimeout(() => child.kill(), 10_000)
    child.stdout.setEncoding('utf8').on('data', chunk => { output = (output + chunk).slice(0, 65536) })
    child.stderr.setEncoding('utf8').on('data', chunk => { error = (error + chunk).slice(0, 8192) })
    child.on('error', () => { error = 'spawn-failed' })
    child.on('close', code => {
      clearTimeout(timer)
      resolve({ code, output, error })
    })
  })
}

export class NdjsonParser {
  private readonly decoder = new StringDecoder('utf8')
  private line = ''
  private oversized = false

  private readonly receive: (value: unknown) => void
  private readonly malformed: () => void

  constructor(receive: (value: unknown) => void, malformed: () => void) {
    this.receive = receive
    this.malformed = malformed
  }

  write(chunk: Buffer) { this.consume(this.decoder.write(chunk)) }
  end() {
    this.consume(this.decoder.end())
    this.flush()
  }

  private consume(text: string) {
    const parts = text.split('\n')
    for (const [index, part] of parts.entries()) {
      if (!this.oversized && this.line.length + part.length <= 1024 * 1024) {
        this.line += part
      } else {
        this.line = ''
        this.oversized = true
      }
      if (index < parts.length - 1) this.flush()
    }
  }

  private flush() {
    const line = this.line.trim()
    const oversized = this.oversized
    this.line = ''
    this.oversized = false
    if (oversized) return this.malformed()
    if (!line) return
    let value: unknown
    try { value = JSON.parse(line) } catch { return this.malformed() }
    this.receive(value)
  }
}
