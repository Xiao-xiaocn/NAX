import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')

const tasks = [
  {
    name: 'api',
    child: spawn(process.execPath, ['--watch', path.join('server', 'index.js')], {
      cwd: root,
      stdio: 'inherit',
    }),
  },
  {
    name: 'web',
    child: spawn(process.execPath, [viteBin], {
      cwd: root,
      stdio: 'inherit',
    }),
  },
]

let shuttingDown = false

function shutdown(code = 0) {
  if (shuttingDown) return
  shuttingDown = true
  for (const { child } of tasks) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill()
    }
  }
  process.exit(code)
}

for (const { name, child } of tasks) {
  child.on('exit', (code, signal) => {
    if (shuttingDown) return
    console.log(`\n[dev:all] ${name} 已退出 (${signal || code})，正在停止其余进程...`)
    shutdown(code ?? 0)
  })
  child.on('error', (err) => {
    console.error(`[dev:all] 启动 ${name} 失败: ${err.message}`)
    shutdown(1)
  })
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))
