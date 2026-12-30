import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import electron from 'electron'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const main = join(root, 'out', 'main', 'index.js')

if (!existsSync(main)) {
  console.error('Сначала выполните npm run build')
  process.exit(1)
}

const output = join(root, 'out', 'smoke.png')
const result = spawnSync(electron, ['.'], {
  cwd: root,
  env: { ...process.env, ITS_SMOKE: '1', ITS_SMOKE_OUT: output },
  stdio: 'inherit'
})

if (result.error) {
  console.error(result.error)
  process.exit(1)
}
if (!existsSync(output)) {
  console.error('Скриншот не создан: ' + output)
  process.exit(1)
}
console.log('Скриншот: ' + output)
process.exit(result.status ?? 0)
