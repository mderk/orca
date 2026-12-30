const fs = require('node:fs')
const path = require('node:path')
const c = require('../../config/.mderk.local.cjs')
const name = process.env.FORK_DISPLAY_NAME
if (!/^Orca [A-Za-z0-9-]+$/.test(name)) {
  throw new Error('Set FORK_DISPLAY_NAME')
}
c.appId = 'io.github.mderk.orca'
c.productName = name
const entry = 'out/main/primary-profile.cjs'
fs.copyFileSync(path.join(__dirname, 'primary-profile.cjs'), entry)
c.extraMetadata = { ...c.extraMetadata, name: 'orca-mderk', productName: name, main: `./${entry}` }
c.mac.extraResources.push({ from: 'fork/mac/install.py', to: 'fork-install.py' })
c.protocols = []
c.mac.fileAssociations = []
c.mac.identity = null
c.publish = null
c.files.push('!.local{,/**/*}', '!out/dev-instance.json', '!out/bin{,/**/*}', '!out/cli/*.log')
c.directories.output = process.env.MDERK_OUTPUT
c.electronDist = path.resolve('node_modules/electron/dist')
const cli = fs
  .readFileSync('resources/darwin/bin/orca', 'utf8')
  .replace(
    'if [ "${ORCA_DISABLE_BUN_AOT_RUNTIME:-}" != "1" ]; then',
    'export ORCA_DISABLE_BUN_AOT_RUNTIME=1\nif [ "${ORCA_DISABLE_BUN_AOT_RUNTIME:-}" != "1" ]; then'
  )
  .replace(
    'ELECTRON="$CONTENTS/MacOS/Orca"',
    `ELECTRON="$CONTENTS/MacOS/${
      name
    }"\nexport ORCA_USER_DATA_PATH="\${ORCA_USER_DATA_PATH:-$HOME/Library/Application Support/orca}"`
  )
  .replace(
    'AOT_CANDIDATES+=("$HOME/Library/Application Support/Orca" "$HOME/Library/Application Support/orca")',
    'AOT_CANDIDATES+=("$HOME/Library/Application Support/orca")'
  )
fs.writeFileSync('.local/mderk/orca', cli, { mode: 0o755 })
c.mac.extraResources.find((entry) => entry.to === 'bin/orca').from = '.local/mderk/orca'
c.mac.extraResources.push({
  from: 'src/shared/plugins/quick-comments',
  to: 'plugins/mderk/quick-comments'
})
const afterPack = c.afterPack
c.afterPack = (context) => require('./mac-template.cjs')(context, afterPack)
module.exports = c
