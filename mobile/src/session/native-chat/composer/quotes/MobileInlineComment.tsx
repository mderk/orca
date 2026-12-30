import type { ReactNode } from 'react'
import { View } from 'react-native'
import { quickComments } from '../../../../../../src/shared/quick-comments'
import { QuickCommentEditor } from '../../../../quick-comments/MobileQuickComments'
import { useBackClaim } from '../../../../navigation/use-back-claim'
import { useThemedStyles } from '../../../../theme/themed-styles'
import { mobileNativeChatComposerStylesSheet } from '../field/mobile-native-chat-composer-styles'
import type { MobileNativeChatComposerProps } from '../mobile-native-chat-composer-props'
import {
  clearMobileChatSelection,
  useMobileSelectedPassage
} from './use-mobile-native-chat-selection-quote'

export function MobileInlineComment({
  comment,
  onQuote,
  offline,
  children
}: {
  comment: NonNullable<MobileNativeChatComposerProps['inlineComment']>
  onQuote: (passage: string) => void
  offline: boolean
  children: ReactNode
}) {
  const styles = useThemedStyles(mobileNativeChatComposerStylesSheet)
  const selection = useMobileSelectedPassage()
  const { scope, mic, pin, close } = comment
  const recording = mic?.micActive || mic?.micStarting || mic?.micProcessing
  const passage = comment.quote ?? (recording ? null : selection?.text)
  const location = comment.quote ? comment.location : selection?.location
  const dismiss = () => {
    clearMobileChatSelection()
    close()
  }
  useBackClaim(
    passage && !comment.quote
      ? () => {
          dismiss()
          return true
        }
      : null
  )
  return (
    <>
      <View style={passage ? { display: 'none' } : undefined}>{children}</View>
      {passage ? (
        <View style={styles.composerInset}>
          <QuickCommentEditor
            quote={passage}
            initialBody=""
            target={`quick-comment:${scope}:selection`}
            mic={offline ? undefined : mic}
            inline={{
              pin: () => {
                if (!comment.quote) {
                  pin(passage, location)
                }
              },
              quote: () => {
                onQuote(passage)
                dismiss()
              }
            }}
            onCancel={dismiss}
            onSave={(body) => {
              quickComments.add(scope, passage, body, location)
              dismiss()
            }}
          />
        </View>
      ) : null}
    </>
  )
}
