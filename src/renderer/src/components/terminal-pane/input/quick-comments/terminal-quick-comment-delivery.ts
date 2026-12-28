import { parseOrcaSessionAddress } from '#shared/agent-session/identity/orca-session-address'
import { isHeldAgentPromptDraft } from '#shared/agent-launch/startup/agent-prompt-injection'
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
import { formatNativeChatQuote } from '#shared/native-chat/input/quotes/native-chat-quote-selection'
import { stripHiddenPromptCharacters } from '#shared/text/prompt-hidden-characters'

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

export type TerminalCommentTarget = {
  worktreeId: string
  tabId: string
  leafId: string
  ptyId: string
  sessionId: string
  getCurrent: () => boolean
  draft: string
  unchanged: () => boolean
}

export type TerminalCommentDelivery = {
  attachment: string
  previousMatches: number
  runtime: RuntimeClientTarget
  sessionId: string
}

function normalizePrompt(text: string): string {
  return text.replace(/\r\n?/g, '\n').trim()
}

async function readUserPrompts(
  runtime: RuntimeClientTarget,
  sessionId: string,
  background: boolean
): Promise<string[]> {
  const result = await callRuntimeRpc<AgentReadResult>(
    runtime,
    'agent.read',
    { id: sessionId, limit: AGENT_READ_MAX_LIMIT },
    { timeoutMs: PASTE_TIMEOUT, background }
  )
  if (result.kind !== 'terminal' || result.orcaSessionId !== sessionId) {
    throw new Error('terminal_conversation_changed')
  }
  return result.entries.flatMap((entry) =>
    entry.kind === 'message' && entry.role === 'user' && !entry.shortened
      ? [normalizePrompt(entry.text)]
      : []
  )
}

// agent.read has no message IDs. Count complete comment blocks so old copies cannot acknowledge a retry.
function countMatches(prompts: readonly string[], attachment: string): number {
  return prompts.filter((prompt) => `\n${prompt}\n`.includes(`\n${attachment}\n`)).length
}

export async function verifyTerminalCommentDelivery(
  deliveries: readonly TerminalCommentDelivery[]
): Promise<TerminalCommentDelivery[]> {
  const latest = deliveries.at(-1)
  if (!latest) {
    return []
  }
  const prompts = await readUserPrompts(latest.runtime, latest.sessionId, true)
  return deliveries.filter(
    (delivery) =>
      delivery.sessionId === latest.sessionId &&
      countMatches(prompts, delivery.attachment) > delivery.previousMatches
  )
}

export type TerminalCommentResult =
  | { status: 'submitted' | 'unknown'; delivery: TerminalCommentDelivery }
  | { status: 'incomplete' | 'refused' }

type CommentAction =
  | { kind: 'quote'; text: string }
  | { kind: 'submit'; text: string; comments: string }

export async function pasteTerminalComment(
  target: TerminalCommentTarget,
  action: CommentAction
): Promise<TerminalCommentResult | { status: 'pasted' }> {
  const plain = normalizePrompt(stripTerminalControl(action.text))
  const normalized =
    action.kind === 'quote' ? stripHiddenPromptCharacters(plain).text.trim() : plain
  const attachment =
    action.kind === 'submit' ? normalizePrompt(stripTerminalControl(action.comments)) : ''
  if (!normalized || (action.kind === 'submit' && (!attachment || normalized.startsWith('/')))) {
    return { status: 'refused' }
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
  let submitting: TerminalCommentDelivery | undefined
  try {
    assertCurrent()
    if (
      !ptyHostGuardsSendApprovals(
        selectSendApprovalGuardEnvironmentIds(readRuntimeStatuses()),
        target.ptyId
      )
    ) {
      return { status: 'refused' }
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
      return { status: 'refused' }
    }
    const previousMatches =
      action.kind === 'quote'
        ? 0
        : countMatches(await readUserPrompts(runtime, target.sessionId, false), attachment)
    // Codex can be running at its prompt without a title status. Use the same gate as Add to chat.
    const readiness = await getTerminalAgentSendReadiness(runtime, terminal.handle, {
      allowLegacyFallback: false
    })
    if (readiness.status !== 'sendable') {
      return { status: 'refused' }
    }
    const owner = await resolveTerminalCommentSession(
      target.worktreeId,
      makePaneKey(target.tabId, target.leafId)
    )
    if (owner !== target.sessionId) {
      return { status: 'refused' }
    }
    assertCurrent()
    // The user's draft is already in the TUI. Paste only the new text at its end.
    const content = action.kind === 'quote' ? formatNativeChatQuote(normalized) : normalized
    const addition = target.draft ? `\n\n${content}` : content
    const payload = wrapTerminalBracketedPasteText(addition)
    const delivery = { attachment, previousMatches, runtime, sessionId: target.sessionId }
    // A previous paste may have landed even though its guarded Enter was refused.
    const alreadyPresent =
      action.kind === 'submit' &&
      (isHeldAgentPromptDraft(target.draft, normalized, 0) ||
        countMatches([target.draft], normalized) > 0)
    if (!alreadyPresent) {
      const { send } = await callRuntimeRpc(
        runtime,
        'terminal.send',
        {
          terminal: terminal.handle,
          text: payload,
          ...(action.kind === 'quote' ? { requireWriteSettlement: true } : {}),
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
          }
        }
      )
      if (send.accepted !== true) {
        return { status: 'refused' }
      }
      if (action.kind === 'quote') {
        return { status: 'pasted' }
      }
      await waitForAgentPasteEnterDelay(
        resolvePasteIngestHostPlatform(pasteIngestMachine(runtime, terminal)),
        getUtf8ByteLength(payload)
      )
    }
    assertCurrent()
    const currentOwner = await resolveTerminalCommentSession(
      target.worktreeId,
      makePaneKey(target.tabId, target.leafId)
    )
    if (currentOwner !== target.sessionId) {
      return { status: 'incomplete' }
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
      {
        timeoutMs: PASTE_TIMEOUT,
        beforeSend: () => {
          assertCurrent()
          if (alreadyPresent && !target.unchanged()) {
            throw new Error('terminal_input_changed')
          }
          submitting = delivery
        }
      }
    )
    if (!result.send.accepted) {
      return { status: 'incomplete' }
    }
    return { status: 'submitted', delivery }
  } catch {
    return submitting
      ? { status: 'unknown', delivery: submitting }
      : { status: attempted ? 'incomplete' : 'refused' }
  }
}
