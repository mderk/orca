import { spawn } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const digest = /^[0-9a-f]{40}$/
const version = /^\d+\.\d+\.\d+$/
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))

export function pendingUpdate(root, installed, bundle) {
  let offer
  try {
    offer = json(join(root, 'pending.json'))
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null
    }
    throw error
  }
  if (offer.previous !== installed.commit || offer.commit === installed.commit) {
    return null
  }
  const { previous, commit, fromHash, toHash, certificate, release } = offer
  if (
    ![previous, commit, fromHash, toHash].every((v) => typeof v === 'string' && digest.test(v)) ||
    typeof certificate !== 'string' ||
    !/^[0-9A-F]{40}$/.test(certificate) ||
    typeof release !== 'string' ||
    !version.test(release)
  ) {
    throw new Error('Invalid local update')
  }
  const folder = join(root, release, commit)
  const staged = json(
    join(folder, 'development', bundle, 'Contents', 'Resources', 'orca-local-build.json')
  )
  if (
    staged.version !== release ||
    staged.commit !== commit ||
    staged.appId !== installed.appId ||
    staged.architecture !== installed.architecture ||
    staged.daemonProtocolVersion !== installed.daemonProtocolVersion
  ) {
    throw new Error('Incompatible local update')
  }
  return { folder, previous, commit, fromHash, toHash, certificate, release }
}

export function localChannel(resources, root = join(homedir(), '.cache/orca-fork')) {
  const installed = json(join(resources, 'orca-local-build.json'))
  const bundle = resources.split('/').at(-3)
  const helper = join(resources, 'fork-install.py')
  let current = { state: 'idle' }
  let offer
  let getWindow
  let settings
  let timer
  function send(status) {
    current = status
    const win = getWindow?.()
    if (win && !win.isDestroyed()) {
      win.webContents.send('updater:status', status)
    }
  }
  function check(userInitiated = false) {
    if (current.installing) {
      return
    }
    if (
      !userInitiated &&
      (settings?.getAutomaticUpdateMode?.() === 'off' ||
        (!settings?.getAutomaticUpdateMode && settings?.getAutomaticUpdates?.() === false))
    ) {
      return
    }
    try {
      const next = pendingUpdate(root, installed, bundle)
      if (!userInitiated && offer?.commit === next?.commit) {
        return
      }
      offer = next
      send(
        next
          ? {
              state: 'downloaded',
              version: next.release,
              releaseUrl: `https://github.com/mderk/orca/commit/${next.commit}`
            }
          : { state: 'not-available', userInitiated }
      )
    } catch {
      offer = null
      if (userInitiated || current.state === 'downloaded') {
        send({ state: 'error', message: 'Local update is missing or incompatible.', userInitiated })
      }
    }
  }
  function readiness(expected) {
    if (current.installing) {
      return { ok: false, reason: 'busy' }
    }
    if (!offer || current.state !== 'downloaded' || (expected && expected !== offer.release)) {
      return { ok: false, reason: 'version-mismatch' }
    }
    return { ok: true }
  }
  function install(trigger) {
    if (trigger !== 'manual') {
      return { accepted: false, reason: 'unsupported-install' }
    }
    const ready = readiness()
    if (!ready.ok) {
      return { accepted: false, reason: ready.reason }
    }
    const fail = () => {
      offer = null
      send({
        state: 'error',
        failurePhase: 'install',
        userInitiated: true,
        message: 'Local update could not be installed. Check the build and its signature.'
      })
    }
    try {
      const next = pendingUpdate(root, installed, bundle)
      if (!next || JSON.stringify(next) !== JSON.stringify(offer) || !statSync(helper).isFile()) {
        throw new Error('Stale offer')
      }
      const child = spawn(
        '/usr/local/bin/python3',
        ['-I', helper, next.folder, next.previous, next.commit, next.fromHash, next.toHash],
        {
          detached: true,
          stdio: 'ignore',
          cwd: homedir(),
          env: {
            HOME: homedir(),
            USER: process.env.USER,
            PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
            ORCA_BACKGROUND_LAUNCH: '1',
            MDERK_DEV_CERT: next.certificate
          }
        }
      )
      send({ ...current, installing: true })
      child.once('error', fail)
      child.once('exit', (code) => {
        if (code !== 0) {
          fail()
        }
      })
      child.unref()
      return { accepted: true, deferred: true }
    } catch {
      fail()
      return { accepted: false, reason: 'version-mismatch' }
    }
  }
  return {
    setupAutoUpdater(win, opts) {
      getWindow = opts?.getMainWindow ?? (() => win)
      settings = opts
      check()
      if (!timer) {
        timer = setInterval(() => check(), 60000)
        timer.unref()
      }
    },
    getUpdateStatus: () => current,
    checkForUpdates: () => check(),
    checkForUpdatesFromMenu: () => check(true),
    applyAutomaticUpdatesSetting: () => check(),
    downloadUpdate: () => check(true),
    getInstallReadiness: readiness,
    quitAndInstall: install,
    listAvailableReleaseBuilds: async () => [],
    dismissAvailableUpdate() {
      if (!current.installing) {
        send({ state: 'idle' })
      }
    }
  }
}
