const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const {
  ORCAD_MOBILE_WEB_MANIFEST,
  orcadMobileWebAssetFilenames
} = require('../../src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts')
assert(process.env.CSC_NAME === '-' && process.env.ORCA_COMPUTER_MACOS_SIGN_IDENTITY === '-')
module.exports = async function (context, afterPack) {
  const resourcesDir = path.join(
    context.appOutDir,
    `${context.packager.appInfo.productFilename}.app`,
    'Contents',
    'Resources'
  )
  const manifest = path.join(resourcesDir, 'orcad-template/orcad-template.json')
  const m = JSON.parse(fs.readFileSync(manifest))
  for (const name of Object.keys(m.commonSha256)) {
    if (name.startsWith('out/mobile-web/')) {
      delete m.commonSha256[name]
      delete m.packagedCommonPaths[name]
    }
  }
  const items = [
    ORCAD_MOBILE_WEB_MANIFEST,
    ...orcadMobileWebAssetFilenames(fs.readFileSync(ORCAD_MOBILE_WEB_MANIFEST, 'utf8'))
  ]
  for (const name of items) {
    assert(name.startsWith('out/mobile-web/') && !name.includes('..'))
    const file = fs.readFileSync(name)
    const rel = `app.asar.unpacked/${name}`
    assert(file.equals(fs.readFileSync(path.join(resourcesDir, rel))), name)
    m.packagedCommonPaths[name] = rel
    m.commonSha256[name] = createHash('sha256').update(file).digest('hex')
  }
  for (const arch of ['darwin-arm64', 'darwin-x64']) {
    const filename = `ripgrep/${arch}/rg`
    const src = path.join(
      process.env.ORCA_UPSTREAM_APP || '/Applications/Orca.app',
      'Contents/Resources',
      filename
    )
    assert.equal(
      createHash('sha256').update(fs.readFileSync(src)).digest('hex'),
      m.targets[arch].files[filename]
    )
    fs.copyFileSync(src, path.join(resourcesDir, filename))
  }
  const browser = m.targets['darwin-x64']
  assert.equal(browser.browserName, 'agent-browser-darwin-x64')
  assert.equal(browser.packagedBrowser, true)
  delete browser.browserName
  delete browser.browserSha256
  delete browser.packagedBrowser
  fs.writeFileSync(manifest, `${JSON.stringify(m, null, 2)}\n`)
  await afterPack(context)
  const meta = path.join(resourcesDir, 'orca-local-build.json')
  fs.writeFileSync(
    meta,
    `${JSON.stringify(
      { ...JSON.parse(fs.readFileSync(meta)), appId: 'io.github.mderk.orca' },
      null,
      2
    )}\n`
  )
}
