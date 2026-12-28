import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

const versionCode = Number(process.argv[2])
assert(Number.isSafeInteger(versionCode) && versionCode > 49 && versionCode <= 2100000000)
assert(!existsSync('android'), 'Run in a fresh mobile checkout before Expo prebuild')
const config = JSON.parse(readFileSync('app.json', 'utf8'))
const { expo } = config
assert.equal(expo.android.package, 'dev.orca.app')
assert(process.env.FORK_DISPLAY_NAME)
expo.name = process.env.FORK_DISPLAY_NAME
expo.slug = 'orca-mderk'
expo.scheme = 'orca-mderk'
expo.version = `0.1.${versionCode}`
expo.android.package = 'io.github.mderk.orca'
expo.android.versionCode = versionCode
delete expo.android.googleServicesFile
expo.updates = { ...expo.updates, enabled: false }
const runtime = 'src/app-update/app-update-runtime.ts'
const source = readFileSync(runtime, 'utf8')
const check = 'if (isGooglePlayInstall) {'
assert.equal(source.split(check).length, 2)
writeFileSync(
  runtime,
  source.replace(
    check,
    "if (isGooglePlayInstall || Constants.expoConfig?.android?.package === 'io.github.mderk.orca') {"
  )
)
writeFileSync('app.json', `${JSON.stringify(config, null, 2)}\n`)
