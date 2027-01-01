import { useCallback } from 'react'
import type { MobileNativeChatViewProps } from '../../mobile-native-chat-view-props'
import type { MobileNativeChatTailFollow } from '../../transcript/viewport/use-mobile-native-chat-tail-follow'
import { useMobileNativeChatRefusedSends } from '../../transcript/notices/use-mobile-native-chat-refused-sends'
import { useMobileNativeChatOfflineQueue } from './use-mobile-native-chat-offline-sends'

export function useMobileChatDelivery(
  props: MobileNativeChatViewProps,
  tail: MobileNativeChatTailFollow,
  member: boolean,
  waitingOnYou: boolean
) {
  const {
    onSend,
    onClearSendError,
    inputLockReason,
    onWithdrawPending,
    structuredActivityUi,
    draftKey,
    pending,
    status,
    recipientPaused = false,
    pickedTargetSelection
  } = props
  const { onStructuredSendSettled, sendWithPin } = tail
  const sendStructured = useCallback<typeof onSend>(
    async (text, intent) => {
      let clientMessageId: string | undefined
      try {
        return await onSend(text, {
          ...intent,
          onCreated: (id) => {
            clientMessageId = id
            intent?.onCreated?.(id)
          }
        })
      } finally {
        if (clientMessageId) {
          onStructuredSendSettled(clientMessageId)
        }
      }
    },
    [onSend, onStructuredSendSettled]
  )
  const sendToHost = structuredActivityUi ? sendStructured : onSend
  const offlineQueue = useMobileNativeChatOfflineQueue({
    scope: draftKey,
    inputLockReason: inputLockReason ?? null,
    held: member || recipientPaused || (structuredActivityUi ? status !== 'ready' : waitingOnYou),
    send: sendToHost,
    readTargetSelection: useCallback(() => pickedTargetSelection, [pickedTargetSelection])
  })
  // Typed card fallbacks still need the host's refusal. Never add them to a member's queue.
  const sendMessage = member ? sendToHost : offlineQueue.send
  const handleSend = useCallback(
    async (...send: Parameters<typeof onSend>): Promise<boolean> => {
      if (recipientPaused) {
        return false
      }
      // Retire the previous notice before this action can report a new one.
      onClearSendError?.()
      return sendWithPin(() => sendMessage(...send))
    },
    [sendMessage, onClearSendError, sendWithPin, recipientPaused]
  )

  const delivery = useMobileNativeChatRefusedSends({
    pending,
    send: waitingOnYou || recipientPaused || offlineQueue.composerLock.disabled ? null : handleSend,
    withdraw: onWithdrawPending
  })

  return { handleSend, offlineQueue, delivery }
}
