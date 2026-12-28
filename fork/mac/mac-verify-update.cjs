const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const { extractFile } = require('@electron/asar')
const resources = path.join(
  process.env.MDERK_OUTPUT,
  'mac',
  `${process.env.FORK_DISPLAY_NAME}.app`,
  'Contents/Resources'
)
const asar = path.join(resources, 'app.asar')
const meta = require(path.join(resources, 'orca-local-build.json'))
const upstream = require(
  path.join(process.env.ORCA_UPSTREAM_APP, 'Contents/Resources/orca-local-build.json')
)
const pkg = JSON.parse(extractFile(asar, 'package.json'))
assert.equal(meta.commit, process.env.ORCA_BUILD_COMMIT)
assert.equal(meta.version, upstream.version)
assert.equal(pkg.version, upstream.version)
assert.equal(meta.appId, 'io.github.mderk.orca')
assert.equal(meta.architecture, 'x64')
assert.equal(meta.daemonProtocolVersion, upstream.daemonProtocolVersion)
for (const name of [
  'Orca Menu Bar.app/Contents/MacOS/orca-menu-bar',
  'Orca Computer Use.app/Contents/MacOS/orca-computer-use-macos',
  '../MacOS/orca-notification-status',
  '../MacOS/orca-keyboard-layout',
  '../MacOS/orca-process-footprint',
  '../MacOS/orca-socket-owner'
]) {
  fs.accessSync(path.join(resources, name), fs.constants.X_OK)
}
assert.equal(pkg.main, './out/main/primary-profile.cjs')
assert.ok(
  extractFile(asar, 'out/main/primary-profile.cjs').equals(
    fs.readFileSync('.local/mderk/primary-profile.cjs')
  )
)
assert.ok(fs.readFileSync(path.join(resources, 'bin/orca')).includes('/Application Support/orca}'))
const plugin = 'plugins/mderk/quick-comments/orca-plugin.json'
assert.ok(
  fs
    .readFileSync(path.join(resources, plugin))
    .equals(fs.readFileSync('src/shared/plugins/quick-comments/orca-plugin.json'))
)
for (const marker of [
  'data-native-chat-comment-mark',
  'native-chat-comment)',
  'enter copy & follow'
]) {
  const name = fs
    .readdirSync('out/renderer/assets')
    .find(
      (n) =>
        n.endsWith(marker.endsWith(')') ? '.css' : '.js') &&
        fs.readFileSync(`out/renderer/assets/${n}`).includes(marker)
    )
  assert.ok(name, marker)
  const file = `out/renderer/assets/${name}`
  assert.ok(fs.readFileSync(file).equals(extractFile(asar, file)))
}
assert.ok(
  fs
    .readFileSync(path.join(resources, 'fork-install.py'))
    .equals(fs.readFileSync('fork/mac/install.py'))
)
const bytes = fs.readFileSync(asar)
for (const marker of [
  'pending.json',
  'fork-install.py',
  'secrets.local-build.json.enc',
  'openai-compatible-speech-provider.local-build.enc'
]) {
  assert.ok(
    bytes.includes(marker) ||
      fs
        .readdirSync(path.join(resources, 'app.asar.unpacked/out/main'), { recursive: true })
        .some(
          (n) =>
            n.endsWith('.js') &&
            fs.readFileSync(path.join(resources, 'app.asar.unpacked/out/main', n)).includes(marker)
        ),
    marker
  )
}
console.log(
  meta.commit,
  meta.version,
  meta.daemonProtocolVersion,
  'profile, CLI, comments, voice storage OK'
)
