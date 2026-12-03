import { locateBob, probeBob } from '../src/main/bob/probe.ts'

const cli = locateBob(process.argv[2])
const version = await probeBob(['--version'], cli?.path)
const help = await probeBob(['run', '--help'], cli?.path)
const tasks = await probeBob(['--list-tasks'], cli?.path)
const noKey = await probeBob(['run', '--format', 'stream-json', '--mode', 'ask',
  '--workspace', process.cwd(), '--', 'Reply OK'], cli?.path)
console.log(JSON.stringify({
  found: Boolean(cli),
  version: version.output.match(/^\d+\.\d+\.\d+/m)?.[0],
  streaming: help.output.includes('stream-json'),
  resume: help.output.includes('--resume'),
  listTasksExitCode: tasks.code,
  keyRequired: /API key is required/i.test(noKey.error),
}, null, 2))
process.exitCode = version.code === 0 ? 0 : 1
