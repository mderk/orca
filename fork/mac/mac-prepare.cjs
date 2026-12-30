const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const app = process.env.ORCA_UPSTREAM_APP || '/Applications/Orca.app'
const root = `${app}/Contents/Resources`
const version = JSON.parse(fs.readFileSync(`${root}/orca-local-build.json`, 'utf8'))
const release = require('../../package.json').version
if (!/^\d+\.\d+\.\d+$/.test(release)) {
  throw new Error('Expected stable release')
}
const sha = execFileSync('git', ['rev-parse', `v${release}^{commit}`], {
  encoding: 'utf8'
}).trim()
if (
  version.appId !== 'com.stablyai.orca' ||
  version.architecture !== 'x64' ||
  version.commit !== sha ||
  version.version !== release
) {
  throw new Error('Upstream app mismatch')
}
execFileSync('git', ['merge-base', '--is-ancestor', sha, 'HEAD'])
execFileSync('codesign', [
  '--verify',
  '--deep',
  '--strict',
  '-R=identifier "com.stablyai.orca" and anchor apple generic and certificate leaf[subject.OU] = "6CX3WHS9HZ"',
  app
])
execFileSync('git', [
  'diff',
  '--exit-code',
  version.commit,
  '--',
  'native/orca-sidecar',
  'native/orca-terminal-host'
])
let config = fs.readFileSync('config/electron-builder.config.cjs', 'utf8')
for (const [binary, fn] of [
  ['orca-sidecar', 'buildOrcaSidecar'],
  ['orca-terminal-host', 'buildOrcaTerminalHost']
]) {
  const pattern = `import('./scripts/native-build/build-${binary}.mjs')`
  if (!config.includes(pattern)) {
    throw new Error(`recheck upstream ${binary}`)
  }
  config = config.replace(
    pattern,
    `Promise.resolve({${fn}(target,arch,opts) {
    if (arch!=='x64' || opts.platform!=='darwin') throw new Error('unsupported')
    const fs = require('node:fs')
    fs.mkdirSync(require('node:path').dirname(target), {recursive:true})
    fs.copyFileSync(${JSON.stringify(`${root}/bin/${binary}`)},target)
  }})`
  )
}
fs.writeFileSync('config/.mderk.local.cjs', config, { flag: 'wx' })
