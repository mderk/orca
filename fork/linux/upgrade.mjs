import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  readFileSync,
  realpathSync,
  readdirSync,
  existsSync,
  mkdirSync,
  renameSync,
  writeFileSync
} from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { isIP } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import compatibility from '../../src/shared/remote-runtime/orcad-distribution/local-build-compatibility-contract.json'
import { Refusal, requireState, pairedClients, verifyClients } from './pairings.mjs'

const home = homedir()
const root = join(home, '.orca')
const service = 'orca-server.service'
const flags = { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] }
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const systemd = (...args) => execFileSync('/usr/bin/systemctl', ['--user', ...args], flags).trim()
const proc = (pid, file) => readFileSync(`/proc/${pid}/${file}`, 'utf8').split('\0').filter(Boolean)
const checkPath = (path) => {
  requireState(
    /^\/[a-zA-Z0-9_./-]+$/.test(path) &&
      path.startsWith(`${join(home, '.local/opt')}/`) &&
      realpathSync(path) === path,
    'Expected a versioned installation under ~/.local/opt'
  )
}

function bundledNode(entry) {
  const dir = dirname(entry)
  const digest = readFileSync(join(dir, '.runtime-node'), 'utf8').trim()
  requireState(/^[a-f0-9]{64}$/.test(digest), 'Invalid bundled Node reference')
  const node = join(dir, '..', 'runtimes', `node-${digest}`, 'bin/node')
  checkPath(node)
  requireState(
    createHash('sha256').update(readFileSync(node)).digest('hex') === digest,
    'Bundled Node does not match the release'
  )
  return node
}

function running() {
  requireState(
    systemd('show', service, '-p', 'KillMode', '--value') === 'process',
    'This service may stop the terminal host'
  )
  const pid = Number(systemd('show', service, '-p', 'MainPID', '--value'))
  requireState(
    pid > 1 && json(join(root, 'orca-runtime.json')).pid === pid,
    'Profile does not belong to active server'
  )
  const [node, entry, ...args] = proc(pid, 'cmdline')
  checkPath(node)
  checkPath(entry)
  const host = args[1]
  const port = args[4]
  requireState(
    entry.endsWith('/orcad.js') &&
      isIP(host) &&
      /^\d+$/.test(port) &&
      isDeepStrictEqual(args, [
        '--bind',
        host,
        '--refuse-public',
        '--port',
        port,
        '--pairing-address',
        host,
        '--no-pairing'
      ]),
    'Unexpected server arguments'
  )
  const env = proc(pid, 'environ')
  requireState(
    env.includes(`HOME=${home}`) &&
      !env.some(
        (s) =>
          s.startsWith('ORCA_INSTANCE_ID=') ||
          (s.startsWith('ORCA_USER_DATA=') && s !== `ORCA_USER_DATA=${root}`)
      ),
    'Unexpected profile or instance'
  )
  return { pid, node, entry, args }
}

function daemons() {
  const dir = join(root, 'daemon')
  const alive = new Map()
  for (const file of readdirSync(dir)) {
    const match = /^daemon-v(\d+)\.pid$/.exec(file)
    if (!match) {
      continue
    }
    const { pid } = json(join(dir, file))
    if (!Number.isSafeInteger(pid) || pid <= 1 || !existsSync(`/proc/${pid}`)) {
      continue
    }
    requireState(
      compatibility.attachableDaemonProtocolVersions.includes(Number(match[1])),
      'Unsupported terminal protocol'
    )
    alive.set(file, pid)
  }
  requireState(alive.size, 'Expected active terminal daemon')
  return alive
}

function terminals(server) {
  const cli = join(dirname(server.entry), 'out/cli/index.js')
  const { result } = JSON.parse(
    execFileSync(server.node, [cli, 'terminal', 'list', '--limit', '200', '--json'], {
      ...flags,
      maxBuffer: 8 * 1024 * 1024,
      env: {
        HOME: home,
        USER: process.env.USER,
        ORCA_BACKGROUND_LAUNCH: '1',
        ORCA_USER_DATA: root,
        ORCA_USER_DATA_PATH: root,
        PATH: '/usr/bin:/bin'
      }
    })
  )
  const ids = new Set(
    result.terminals.map(({ ptyId, incarnationId }) => {
      requireState(ptyId && incarnationId, 'Terminal identity unavailable')
      return JSON.stringify([ptyId, incarnationId])
    })
  )
  requireState(!result.truncated && ids.size === result.totalCount, 'Incomplete terminal list')
  return ids
}

function continuity(before, server) {
  verifyClients(before.devices, pairedClients(root))
  const live = daemons()
  for (const [file, pid] of before.daemons) {
    requireState(live.get(file) === pid, 'Terminal daemon changed')
  }
  const ids = terminals(server)
  for (const id of before.ids) {
    requireState(ids.has(id), 'Session continuity unconfirmed')
  }
}

async function main() {
  const [mode, candidate, ...extra] = process.argv.slice(2)
  requireState(
    process.platform === 'linux' &&
      process.getuid() !== 0 &&
      home === realpathSync(home) &&
      realpathSync(root) === root,
    'Run as the existing Linux service user'
  )
  requireState(
    !extra.length &&
      ((mode === '--check' && !candidate) || (['--plan', '--apply'].includes(mode) && candidate)),
    'Use --check, --plan /path/to/orcad.js or --apply /path/to/orcad.js'
  )
  const old = running()
  const marker = join(root, 'orca-host-instance.json')
  requireState(
    !existsSync(marker) || json(marker).rotating !== true,
    'Host identity rotation in progress'
  )
  const before = { devices: pairedClients(root), daemons: daemons(), ids: terminals(old) }
  console.log(
    'Compatible pairing records:',
    before.devices.clients.size,
    'Terminals:',
    before.ids.size
  )
  if (mode === '--check') {
    return
  }
  checkPath(candidate)
  requireState(
    candidate !== old.entry && candidate.endsWith('/orcad.js'),
    'Use a separate orcad.js release'
  )
  for (const name of ['orcad-server.js', 'out/cli/index.js']) {
    checkPath(join(dirname(candidate), name))
  }
  const node = bundledNode(candidate)
  const dir = join(home, '.config/systemd/user', `${service}.d`)
  const target = join(dir, '90-orca-fork.conf')
  const config = [
    '# Orca fork local upgrade',
    '[Service]',
    'Environment=ORCA_USER_DATA=%h/.orca',
    'UnsetEnvironment=ORCA_INSTANCE_ID',
    'ExecStart=',
    `ExecStart=${[node, candidate, ...old.args].join(' ')}`,
    ''
  ].join('\n')
  requireState(
    !existsSync(target) || readFileSync(target, 'utf8').startsWith('# Orca fork local upgrade\n'),
    'Refusing to overwrite an unrelated override'
  )
  if (mode === '--plan') {
    console.log(config)
    return
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  requireState(
    realpathSync(dir) === dir && running().pid === old.pid,
    'Service changed during preflight'
  )
  continuity(before, old)
  const staging = `${target}.${process.pid}.tmp`
  writeFileSync(staging, config, { flag: 'wx', mode: 0o600 })
  renameSync(staging, target)
  systemd('daemon-reload')
  systemd('restart', service)
  for (let i = 0; i < 60; i++) {
    await wait(1000)
    let current
    try {
      current = running()
    } catch {
      continue
    }
    if (current.pid === old.pid) {
      continue
    }
    requireState(
      current.node === node &&
        current.entry === candidate &&
        isDeepStrictEqual(current.args, old.args),
      'New server launch mismatch'
    )
    try {
      continuity(before, current)
      console.log('Verified server identity, paired clients and terminal sessions')
      return
    } catch (error) {
      if (i === 59) {
        throw error
      }
    }
  }
  throw new Refusal('New server did not become ready')
}

main().catch((error) => {
  console.error(
    error instanceof Refusal
      ? error.message
      : 'Upgrade could not be verified. Inspect the user service locally.'
  )
  process.exitCode = 1
})
