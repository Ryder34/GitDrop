import { spawn } from 'node:child_process'
import fs from 'node:fs'

for (const deps of ['backend/node_modules', 'frontend/node_modules']) {
  if (!fs.existsSync(deps)) {
    console.error(`Missing ${deps}. Run "npm run setup" first.`)
    process.exit(1)
  }
}

const isWindows = process.platform === 'win32'
const npm = isWindows ? 'npm.cmd' : 'npm'

// Both servers run in this terminal; Ctrl+C stops the whole group.
const children = [
  spawn(npm, ['--prefix', 'backend', 'run', 'dev'], { stdio: 'inherit', shell: isWindows }),
  spawn(npm, ['--prefix', 'frontend', 'run', 'dev'], { stdio: 'inherit', shell: isWindows }),
]

let stopping = false

function stop(code) {
  if (stopping) return
  stopping = true
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill()
  }
  process.exitCode = code
}

process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

for (const child of children) {
  child.on('error', (err) => {
    console.error(err.message)
    stop(1)
  })
  child.on('exit', (code) => {
    if (!stopping) stop(code ?? 1)
  })
}
