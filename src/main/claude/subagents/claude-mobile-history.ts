import { constants } from 'node:fs'
import { open, opendir, realpath } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import {
  claudeSubagentMetadataPath,
  claudeSubagentTranscriptPath,
  isLocalClaudeTranscriptPath
} from '#shared/agent-hook-listener/providers/claude/transcripts/claude-subagent-transcript-path'
import { readClaudeSubagentNameOrDescription } from '#shared/agent-hook-listener/providers/claude/lifecycle/claude-subagent-label'
import { unwrapClaudePastedContent } from '#shared/agent-hook-listener/providers/claude/transcripts/claude-pasted-content'
import type { ClaudeChatSnapshot } from '#shared/agent-hook-listener/providers/claude/view/claude-chat-target'
import { asRecord } from '../../ai-vault/parsing/session-record-fields'

type Row = NonNullable<ClaudeChatSnapshot['history']>[number]
const humanPrefix = 'The user sent a new message while you were working:\n'
const humanSuffix =
  '\n\nThis is how Claude Code surfaces messages the user sends mid-turn — within the running turn, often alongside the next tool result, rather than as a separate conversation turn. Address the message above as you continue this turn.'

function decode(line: string, sessionId: string, agentId: string): Row | null {
  let r
  try {
    r = asRecord(JSON.parse(line))
  } catch {
    return null
  }
  if (
    !r ||
    r.sessionId !== sessionId ||
    r.agentId !== agentId ||
    r.isSidechain !== true ||
    typeof r.uuid !== 'string' ||
    r.uuid.length > 256
  ) {
    return null
  }
  let role = r.type
  let content = asRecord(r.message)?.content
  // Claude can deliver a mid-turn message only as an attachment, without a separate user row.
  if (role === 'attachment') {
    const queued = asRecord(r.attachment)
    if (
      queued?.type !== 'queued_command' ||
      queued.isMeta === true ||
      asRecord(queued.origin)?.kind !== 'human' ||
      (queued.commandMode === undefined
        ? queued.humanTurn !== true
        : queued.commandMode !== 'prompt')
    ) {
      return null
    }
    role = 'user'
    content = queued.prompt
  }
  const human = asRecord(r.origin)?.kind === 'human'
  if (role !== 'assistant' && (role !== 'user' || (!human && r.isMeta))) {
    return null
  }
  const parts =
    typeof content === 'string'
      ? [content]
      : Array.isArray(content)
        ? content.map((part: unknown) => {
            const b = asRecord(part)
            if (b?.type === 'text') {
              return b.text
            }
            if (role === 'assistant' && b?.type === 'tool_use' && b.name === 'SubagentHandback') {
              return asRecord(b.input)?.message
            }
            return null
          })
        : []
  let text = parts.filter((value): value is string => typeof value === 'string').join('\n')
  if (!text.trim()) {
    return null
  }
  if (human && text.startsWith(humanPrefix) && text.endsWith(humanSuffix)) {
    text = text.slice(humanPrefix.length, -humanSuffix.length)
  }
  if (role === 'user') {
    text = unwrapClaudePastedContent(text)
  }
  const time = typeof r.timestamp === 'string' ? Date.parse(r.timestamp) : Number.NaN
  return {
    id: r.uuid,
    role,
    text: text.length > 65536 ? `${text.slice(0, 65535)}…` : text,
    timestamp: Number.isFinite(time) ? time : null
  }
}

type ChildInfo = { name?: string; finished: boolean }

async function readChildInfo(parent: string, id: string): Promise<ChildInfo | null> {
  const file = claudeSubagentMetadataPath(parent, id)
  if (!file || (await realpath(file)) !== file) {
    return null
  }
  const handle = await open(
    file,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  )
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 64 * 1024) {
      return null
    }
    const data = Buffer.alloc(stat.size)
    const { bytesRead } = await handle.read(data, 0, data.length, 0)
    const meta = asRecord(JSON.parse(data.toString('utf8', 0, bytesRead)))
    return meta
      ? { name: readClaudeSubagentNameOrDescription(meta), finished: meta.finished === true }
      : null
  } finally {
    await handle.close()
  }
}

export async function claudeMobileHistory(
  parent: string,
  sessionId: string,
  agentId: string | null,
  before?: number
) {
  const info = new Map<string, ChildInfo>()
  const absent = { ids: [] as string[], info, history: null, before: null }
  if (!isLocalClaudeTranscriptPath(parent) || basename(parent) !== `${sessionId}.jsonl`) {
    return absent
  }
  const file = claudeSubagentTranscriptPath(parent, agentId ?? 'main')
  if (!file) {
    return absent
  }
  const dir = dirname(file)
  if ((await realpath(dir)) !== dir) {
    return absent
  }
  const ids: string[] = []
  const directory = await opendir(dir)
  for await (const entry of directory) {
    const id = /^agent-([\w-]{1,64})\.jsonl$/.exec(entry.name)?.[1]
    if (entry.isFile() && id) {
      ids.push(id)
    }
    if (ids.length === 64) {
      break
    }
  }
  // Completed agents can outlive the live hook roster in the session's transcript directory.
  for (const id of ids) {
    const child = await readChildInfo(parent, id).catch(() => null)
    if (child) {
      info.set(id, child)
    }
  }
  if (!agentId) {
    return { ...absent, ids }
  }
  if ((await realpath(file)) !== file) {
    return { ...absent, ids }
  }
  const handle = await open(
    file,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  )
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.nlink !== 1) {
      return { ...absent, ids }
    }
    const end = Math.min(before ?? stat.size, stat.size)
    const start = Math.max(0, end - 1024 * 1024)
    const buffer = Buffer.alloc(end - start)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start)
    const history: Row[] = []
    let cursor = buffer.lastIndexOf(10, bytesRead - 1)
    let chars = 0
    while (cursor > 0 && history.length < 60) {
      const prev = buffer.lastIndexOf(10, cursor - 1)
      if (prev === -1 && start > 0) {
        break
      }
      const row = decode(buffer.toString('utf8', prev + 1, cursor), sessionId, agentId)
      if (row) {
        if (chars + row.text.length > 96000) {
          break
        }
        history.push(row)
        chars += row.text.length
      }
      cursor = prev
    }
    const offset = start + cursor + 1
    return {
      ids,
      info,
      history: history.toReversed(),
      before: offset > 0 && offset < end ? offset : null
    }
  } finally {
    await handle.close()
  }
}
