import * as z from 'zod'
import {
  AGENT_PROMPT_POST_PASTE_SUBMIT_DELAY_MS,
  getTerminalPasteIngestMs
} from '../../../../../src/shared/agent-launch/startup/agent-prompt-injection'
import { wrapTerminalBracketedPasteText } from '../../../../../src/shared/terminal/input/terminal-bracketed-paste-text'
import { stripTerminalControl } from '../../../../../src/shared/terminal/protocol/escape/terminal-control-stripping'
import { getTerminalInputByteLength } from '../../../../../src/shared/terminal/input/terminal-input'
import { readTerminalSendAcknowledgment } from '../../../../../src/shared/terminal/pty/lifecycle/terminal-send-acknowledgment'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../transport/rpc/rpc-operation-result-reader'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import type { RpcResponse } from '../../../transport/rpc/rpc-wire-types'
import type { Params } from '../../input-delivery/mobile-terminal-input-owner'
import { isTerminalLiveInputWithinByteLimit } from '../../live-input/terminal-live-input'

const readTerminalAgent = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'terminal.quick-comment-agent-read',
    method: 'terminal.agentStatus',
    acceptance: 'success-result-or-skip',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'terminal-quick-comment-agent',
      z.object({
        agentStatus: z.object({
          handle: z.string(),
          isRunningAgent: z.boolean(),
          status: z.enum(['working', 'permission', 'idle']).nullable()
        })
      })
    )
  })
)

export type QuickCommentPromptResult = 'sent' | 'unavailable' | 'too-large' | 'review'

export async function sendTerminalQuickCommentPrompt({
  client,
  terminal,
  text,
  isCurrent,
  write
}: {
  client: RpcClient
  terminal: string
  text: string
  isCurrent: () => boolean
  write: (params: Pick<Params, 'text' | 'enter'>) => Promise<RpcResponse>
}): Promise<QuickCommentPromptResult> {
  const cleaned = stripTerminalControl(text.replace(/\t/g, ' ').replace(/\r\n?/g, '\n'))
  const paste = wrapTerminalBracketedPasteText(cleaned)
  if (!isTerminalLiveInputWithinByteLimit(paste)) {
    return 'too-large'
  }

  const isIdle = async () => {
    if (!isCurrent()) {
      return false
    }
    const reply = await readTerminalAgent.request(
      client,
      { terminal, retryForegroundWrappers: false },
      { failWhenDisconnected: true }
    )
    const verdict = readTerminalAgent.interpret(reply)
    return (
      isCurrent() &&
      verdict.accepted &&
      verdict.value.agentStatus.handle === terminal &&
      verdict.value.agentStatus.isRunningAgent &&
      verdict.value.agentStatus.status === 'idle'
    )
  }

  let attemptedPaste = false
  try {
    if (!(await isIdle())) {
      return 'unavailable'
    }
    attemptedPaste = true
    const staged = await write({ text: paste })
    if (!staged.ok || readTerminalSendAcknowledgment(staged.result) !== 'accepted') {
      return 'review'
    }
    // A separate Enter must wait for the PTY to ingest the bracketed paste, including on Windows.
    await new Promise<void>((resolve) =>
      setTimeout(
        resolve,
        AGENT_PROMPT_POST_PASTE_SUBMIT_DELAY_MS +
          getTerminalPasteIngestMs('win32', getTerminalInputByteLength(paste))
      )
    )
    if (!(await isIdle())) {
      return 'review'
    }
    const submitted = await write({ enter: true })
    return submitted.ok && readTerminalSendAcknowledgment(submitted.result) === 'accepted'
      ? 'sent'
      : 'review'
  } catch {
    return attemptedPaste ? 'review' : 'unavailable'
  }
}
