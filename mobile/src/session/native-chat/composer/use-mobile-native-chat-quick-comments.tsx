import { useMobileCommentNavigation } from '../../../quick-comments/use-mobile-comment-navigation'
import { useState } from 'react'
import { isSlashCommandDraft } from '../../../../../src/shared/native-chat/input/commands/native-chat-slash-commands'
import { quickCommentsEnabled } from '../../../../../src/shared/quick-comments-mobile'
import { MobileQuickComments, useQuickComments } from '../../../quick-comments/MobileQuickComments'
import type { MobileNativeChatViewProps } from '../mobile-native-chat-view-props'
import { mobileChatQuickCommentScope } from '../conversation/mobile-chat-quick-comment-scope'
import type { useMobileBotQuestionAnswering } from '../transcript/bot-questions/use-mobile-bot-question-answering'
import type { MobileNativeChatOfflineQueue } from './delivery/use-mobile-native-chat-offline-sends'
import type { MobileNativeChatMicProps } from './dictation/MobileNativeChatComposerMic'

type Props = Pick<
  MobileNativeChatViewProps,
  'draftKey' | 'sessionId' | 'commentQuote' | 'dismissComment' | 'onCommentSelection'
> &
  MobileNativeChatMicProps

export function useMobileNativeChatQuickComments(
  props: Props,
  {
    member,
    offlineQueue,
    questionAnswer,
    sendBlocked
  }: {
    member: boolean
    offlineQueue: MobileNativeChatOfflineQueue
    questionAnswer: ReturnType<typeof useMobileBotQuestionAnswering>
    sendBlocked: boolean
  }
) {
  const {
    draftKey,
    sessionId = null,
    commentQuote = null,
    dismissComment,
    onCommentSelection,
    onMicPress,
    micActive,
    micStarting,
    micProcessing,
    dictationMode,
    onMicPressIn,
    onMicPressOut
  } = props
  const scope =
    quickCommentsEnabled && !member ? mobileChatQuickCommentScope(draftKey, sessionId) : null
  const comments = useQuickComments(scope)
  const { marks, navigation, onJump, missing } = useMobileCommentNavigation(comments, sessionId)
  const [editing, setEditing] = useState(false)
  const hasComments = comments.length > 0 && !questionAnswer.control.answering
  const mic = onMicPress
    ? {
        onMicPress,
        micActive,
        micStarting,
        micProcessing,
        dictationMode,
        onMicPressIn,
        onMicPressOut
      }
    : undefined

  const send: MobileNativeChatViewProps['onSend'] = (text, intent) => {
    const canAttach =
      scope !== null &&
      hasComments &&
      !intent?.goal &&
      !intent?.message &&
      !intent?.queued &&
      !isSlashCommandDraft(text)
    return questionAnswer.send(text, canAttach ? { ...intent, quickCommentScope: scope } : intent)
  }

  return {
    marks,
    navigation,
    tray:
      scope === null ? null : (
        <MobileQuickComments
          key={scope}
          scope={scope}
          quoteRequest={null}
          {...{ onJump, missing }}
          onEditingChange={setEditing}
          waiting={offlineQueue.composerLock.offline || offlineQueue.sends.length > 0}
          mic={mic}
        />
      ),
    composer: {
      onSend: send,
      hasComments,
      inlineComment:
        scope && onCommentSelection && dismissComment && !questionAnswer.control.answering
          ? {
              scope,
              quote: commentQuote?.quote,
              location: commentQuote?.location,
              pin: onCommentSelection,
              close: dismissComment,
              mic
            }
          : undefined,
      sendDisabled: editing || sendBlocked
    }
  }
}
