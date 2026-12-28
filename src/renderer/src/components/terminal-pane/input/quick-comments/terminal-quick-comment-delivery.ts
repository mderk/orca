import { parseOrcaSessionAddress } from '#shared/agent-session/identity/orca-session-address'
import { getUtf8ByteLength } from '#shared/text/utf8-byte-limits'
import { pasteIngestMachine } from '@/lib/agent-session/messaging/terminal/active-agent-note-send-delivery'
import {
  resolvePasteIngestHostPlatform,
  waitForAgentPasteEnterDelay
} from '@/lib/agent-session/messaging/paste/agent-paste-enter-delay'
import { getTerminalAgentSendReadiness } from '@/lib/agent-session/messaging/terminal/active-agent-terminal-send-readiness'
import { findActiveRuntimeTerminal } from '@/lib/agent-session/messaging/terminal/active-agent-note-target'
import { runtimeEnvironmentIdOrLocalUnlessTwin } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'
import {
  ptyHostGuardsSendApprovals,
  selectSendApprovalGuardEnvironmentIds
} from '@/runtime/hosts/capabilities/send-approval-guard-hosts'
import { useAppStore } from '@/store/index'
import { tryRuntimeTargetForWorktreeOwner } from '@/store/slices/worktrees/listing/worktree-owner-target'
import { makePaneKey } from '#shared/workspace-layout/stable-pane-id'
import { toHostSessionPaneKey } from '#shared/workspace-layout/terminal-surface-id'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import {
  AGENT_READ_MAX_LIMIT,
  type AgentReadResult
} from '#shared/agent-conversations/agent-conversation-contracts'
import { parseRemoteRuntimePtyId } from '#shared/remote-runtime/remote-runtime-pty-id'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { stripTerminalControl } from '#shared/terminal/protocol/escape/terminal-control-stripping'
import { wrapTerminalBracketedPasteText } from '#shared/terminal/input/terminal-bracketed-paste-text'

const PASTE_TIMEOUT = 8_000

export async function resolveTerminalCommentSession(
  worktreeId: string,
  paneKey: string
): Promise<string | null> {
  const runtime = tryRuntimeTargetForWorktreeOwner(useAppStore.getState(), worktreeId)
  if (!runtime) {
    return null
  }
  try {
    const result = await callRuntimeRpc(
      runtime,
      'terminal.agentId',
      { paneKey: toHostSessionPaneKey(paneKey), worktreeId },
      { timeoutMs: PASTE_TIMEOUT }
    )
    return parseOrcaSessionAddress(result.orcaSessionId)
  } catch {
    return null
  }
}

type TerminalCommentTarget = {
  worktreeId: string
  tabId: string
  leafId: string
  ptyId: string
  sessionId: string
  getCurrent: () => boolean
  shouldSubmit?: () => boolean
  draft: string
  unchanged: () => boolean
}

export type TerminalCommentDelivery = {
  text: string
  previousPrompt: string | null
  runtime: RuntimeClientTarget
  sessionId: string
}

function normalizePrompt(text: string): string {
  return text.replace(/\r\n?/g, '\n').trim()
}

async function latestUserPrompt(
  runtime: RuntimeClientTarget,
  sessionId: string,
  background: boolean
): Promise<string | null> {
  const result = await callRuntimeRpc<AgentReadResult>(
    runtime,
    'agent.read',
    { id: sessionId, limit: AGENT_READ_MAX_LIMIT },
    { timeoutMs: PASTE_TIMEOUT, background }
  )
  if (result.kind !== 'terminal' || result.orcaSessionId !== sessionId) {
    throw new Error('terminal_conversation_changed')
  }
  for (const entry of result.entries.toReversed()) {
    if (entry.kind === 'message' && entry.role === 'user') {
      return entry.shortened ? null : normalizePrompt(entry.text)
    }
  }
  return null
}

export async function verifyTerminalCommentDelivery(
  deliveries: readonly TerminalCommentDelivery[]
): Promise<TerminalCommentDelivery | undefined> {
  const latest = deliveries.at(-1)
  if (!latest) {
    return undefined
  }
  const prompt = await latestUserPrompt(latest.runtime, latest.sessionId, true)
  return deliveries.findLast(
    (delivery) =>
      delivery.sessionId === latest.sessionId &&
      delivery.previousPrompt !== delivery.text &&
      prompt === delivery.text
  )
}

export async function pasteQuickCommentsToTerminal(
  target: TerminalCommentTarget,
  text: string,
  onAttempt: (delivery: TerminalCommentDelivery | null) => void
): Promise<'pasted' | 'refused' | 'unknown'> {
  const normalized = normalizePrompt(stripTerminalControl(text))
  if (!normalized || normalized.startsWith('/')) {
    return 'refused'
  }
  const remote = parseRemoteRuntimePtyId(target.ptyId)
  const runtime = runtimeTargetForOwnerEnvironment(
    remote?.environmentId ??
      runtimeEnvironmentIdOrLocalUnlessTwin(useAppStore.getState(), target.worktreeId)
  )
  const assertCurrent = (): void => {
    if (!target.getCurrent()) {
      throw new Error('terminal_conversation_changed')
    }
  }
  let attempted = false
  try {
    assertCurrent()
    if (
      !ptyHostGuardsSendApprovals(
        selectSendApprovalGuardEnvironmentIds(readRuntimeStatuses()),
        target.ptyId
      )
    ) {
      return 'refused'
    }
    const terminal = await findActiveRuntimeTerminal(
      runtime,
      target.worktreeId,
      target,
      PASTE_TIMEOUT
    )
    if (
      !terminal ||
      (remote ? terminal.handle !== remote.handle : terminal.ptyId !== target.ptyId)
    ) {
      return 'refused'
    }
    const previousPrompt = await latestUserPrompt(runtime, target.sessionId, false)
    // Codex can be running at its prompt without a title status. Use the same gate as Add to chat.
    const readiness = await getTerminalAgentSendReadiness(runtime, terminal.handle, {
      allowLegacyFallback: false
    })
    if (readiness.status !== 'sendable') {
      return 'refused'
    }
    const owner = await resolveTerminalCommentSession(
      target.worktreeId,
      makePaneKey(target.tabId, target.leafId)
    )
    if (owner !== target.sessionId) {
      return 'refused'
    }
    assertCurrent()
    // The user's draft is already in the TUI. Paste only the new text at its end.
    const addition = target.draft ? `\n\n${normalized}` : normalized
    const payload = wrapTerminalBracketedPasteText(addition)
    const { send } = await callRuntimeRpc(
      runtime,
      'terminal.send',
      {
        terminal: terminal.handle,
        text: payload,
        requireAgentStatus: 'sendable',
        client: { id: 'orca-desktop', type: 'desktop' }
      },
      {
        timeoutMs: PASTE_TIMEOUT,
        beforeSend: () => {
          assertCurrent()
          if (!target.unchanged()) {
            throw new Error('terminal_input_changed')
          }
          attempted = true
          onAttempt({
            text: target.draft + addition,
            previousPrompt,
            runtime,
            sessionId: target.sessionId
          })
        }
      }
    )
    if (send.accepted !== true) {
      onAttempt(null)
      return 'refused'
    }
    if (target.shouldSubmit) {
      await waitForAgentPasteEnterDelay(
        resolvePasteIngestHostPlatform(pasteIngestMachine(runtime, terminal)),
        getUtf8ByteLength(payload)
      )
      if (!target.shouldSubmit()) {
        return 'pasted'
      }
      assertCurrent()
      const currentOwner = await resolveTerminalCommentSession(
        target.worktreeId,
        makePaneKey(target.tabId, target.leafId)
      )
      if (currentOwner !== target.sessionId) {
        return 'unknown'
      }
      const result = await callRuntimeRpc(
        runtime,
        'terminal.send',
        {
          terminal: terminal.handle,
          enter: true,
          requireAgentStatus: 'sendable',
          client: { id: 'orca-desktop', type: 'desktop' }
        },
        { timeoutMs: PASTE_TIMEOUT, beforeSend: assertCurrent }
      )
      if (!result.send.accepted) {
        return 'unknown'
      }
    }
    return 'pasted'
  } catch {
    return attempted ? 'unknown' : 'refused'
  }
}
