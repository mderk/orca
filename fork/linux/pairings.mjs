import { readFileSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import nacl from 'tweetnacl'
import { normalizeLoadedDeviceRow } from '../../src/main/runtime/rpc/server/pairing/device-registry-row-validation'
import {
  matchesDeviceToken,
  stripPlaintextTokensForDisk
} from '../../src/main/runtime/rpc/server/pairing/device-token-hash'
import { isDeepStrictEqual } from 'node:util'

export class Refusal extends Error {}

export function requireState(ok, message) {
  if (!ok) {
    throw new Refusal(message)
  }
}

function privateJson(root, file) {
  const path = join(root, file)
  const stat = lstatSync(path)
  requireState(
    stat.isFile() && stat.uid === process.getuid() && !(stat.mode & 0o077),
    `Unsafe profile file: ${file}`
  )
  return JSON.parse(readFileSync(path, 'utf8'))
}

function identity(row) {
  const {
    scope,
    tokenHash,
    devicePublicKeyB64,
    credentialRevision = 0,
    parentDeviceId,
    pairingReach,
    relayBinding,
    grants,
    mobilePairingConnectionMode,
    credentialKind
  } = row
  return {
    scope,
    tokenHash,
    devicePublicKeyB64,
    credentialRevision,
    parentDeviceId,
    pairingReach,
    relayBinding,
    grants,
    mobilePairingConnectionMode,
    credentialKind
  }
}

export function pairedClients(root) {
  const { installationId } = privateJson(root, 'host-installation.json')
  const key = privateJson(root, 'orca-e2ee-keypair.json')
  requireState(
    typeof installationId === 'string' && installationId.length > 0 && key.v === 1,
    'Missing host identity'
  )
  const secret = Buffer.from(key.secretKeyB64, 'base64')
  requireState(
    secret.length === 32 &&
      Buffer.from(nacl.box.keyPair.fromSecretKey(secret).publicKey).toString('base64') ===
        key.publicKeyB64,
    'Inconsistent server key'
  )
  const clients = new Map()
  for (const raw of privateJson(root, 'orca-devices.json')) {
    const row = normalizeLoadedDeviceRow(raw)
    requireState(row && row.deviceId && !clients.has(row.deviceId), 'Unusable or duplicate client')
    if (row.ephemeral || !row.lastSeenAt || row.bearerRetired) {
      continue
    }
    const saved = stripPlaintextTokensForDisk(row)
    const next = normalizeLoadedDeviceRow(JSON.parse(JSON.stringify(saved)))
    requireState(
      next && isDeepStrictEqual(identity(saved), identity(next)),
      'Unstable device migration'
    )
    requireState(
      next.credentialKind === 'device-key'
        ? next.devicePublicKeyB64
        : next.tokenHash && (raw.token === undefined || matchesDeviceToken(next, raw.token)),
      'Device would lose access'
    )
    clients.set(row.deviceId, identity(next))
  }
  requireState(clients.size > 0, 'Expected paired clients in the existing profile')
  return { installationId, publicKey: key.publicKeyB64, clients }
}

export function verifyClients(before, after) {
  requireState(
    before.installationId === after.installationId && before.publicKey === after.publicKey,
    'Server identity changed'
  )
  for (const [id, device] of before.clients) {
    requireState(
      isDeepStrictEqual(device, after.clients.get(id)),
      'A pairing changed or disappeared'
    )
  }
}
