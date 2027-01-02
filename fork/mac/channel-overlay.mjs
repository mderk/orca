import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const path = 'src/main/updater/updater-service.ts'
const matcher = 'const updater = new UpdaterSetup()'
const replacement = `import { localChannel } from '../../../fork/mac/local-channel.mjs'
${matcher}
if (process.platform === 'darwin' && process.resourcesPath && process.type === 'browser') {
  Object.assign(updater, localChannel(process.resourcesPath))
}`
const source = readFileSync(path, 'utf8')
const restore = process.argv[2] === '--restore'
const [from, to] = restore ? [replacement, matcher] : [matcher, replacement]
assert.equal(source.split(from).length, 2)
assert(restore || !source.includes(replacement))
writeFileSync(path, source.replace(from, to))
