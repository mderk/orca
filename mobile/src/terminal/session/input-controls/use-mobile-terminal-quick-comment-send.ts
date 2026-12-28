import type { MobileSessionGroups } from '../../../session/mobile-session-groups'
import { useOptionalRouteCapability } from '../../../worktree/execution-hosts/use-route-capability'
import { TERMINAL_SEND_APPROVAL_GUARD_RUNTIME_CAPABILITY } from '../../../../../src/shared/terminal/runtime-policy/terminal-runtime-capabilities'
import { sendTerminalQuickCommentPrompt } from './terminal-agent-quick-comment-send'
import {
  buildTerminalSendParams,
  TERMINAL_INPUT_SEND_OPTIONS
} from '../../input-delivery/terminal-send-request'

export function useMobileTerminalQuickCommentSend(
  scope: Pick<
    MobileSessionGroups,
    | 'connection'
    | 'tabState'
    | 'connectionRefs'
    | 'streams'
    | 'selection'
    | 'liveInput'
    | 'nativeChat'
    | 'terminalWebview'
  >
) {
  const { client } = scope.connection
  const { sendTerminalOrderedInput } = scope.terminalWebview
  const { ptyModesRef } = scope.streams
  const { activeHandle } = scope.tabState
  const { activeHandleRef, activeSessionTabTypeRef } = scope.selection
  const { deviceTokenRef, clientRef, connStateRef } = scope.connectionRefs
  const { canSend, getLiveInteractionGeneration } = scope.liveInput
  const { getSendCompletionGeneration, showNativeChatRef } = scope.nativeChat
  const guardedSendSupported = useOptionalRouteCapability(
    TERMINAL_SEND_APPROVAL_GUARD_RUNTIME_CAPABILITY
  )
  const canSendQuickCommentPrompt = canSend && guardedSendSupported && !!activeHandle

  async function sendQuickCommentPrompt(text: string) {
    if (!client || !activeHandle || !canSendQuickCommentPrompt) {
      return 'unavailable' as const
    }
    const handle = activeHandle
    const generation = getSendCompletionGeneration()
    const interaction = getLiveInteractionGeneration()
    const isCurrent = () =>
      client === clientRef.current &&
      connStateRef.current === 'connected' &&
      handle === activeHandleRef.current &&
      activeSessionTabTypeRef.current === 'terminal' &&
      !showNativeChatRef.current &&
      generation === getSendCompletionGeneration() &&
      interaction === getLiveInteractionGeneration() &&
      ptyModesRef.current.get(handle)?.bracketedPasteMode === true

    return sendTerminalQuickCommentPrompt({
      client,
      terminal: handle,
      text,
      isCurrent,
      write: (params) =>
        sendTerminalOrderedInput(
          client,
          {
            ...buildTerminalSendParams({
              terminal: handle,
              text: params.text ?? '',
              enter: params.enter === true,
              deviceToken: deviceTokenRef.current
            }),
            requireAgentStatus: 'sendable',
            requireWriteSettlement: true
          },
          TERMINAL_INPUT_SEND_OPTIONS,
          { control: true, isCurrent }
        )
    })
  }

  return { canSendQuickCommentPrompt, sendQuickCommentPrompt }
}
