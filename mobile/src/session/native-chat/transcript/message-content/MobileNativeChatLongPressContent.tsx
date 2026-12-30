import type { ComponentProps, ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { NATIVE_CHAT_QUOTE_SOURCE_DATASET } from '../../../../../../src/shared/native-chat/input/quotes/native-chat-quote-selection'
import { MobileCommentMarks } from '../../../../quick-comments/MobileCommentMarks'

// A Pressable must not intercept the WebView's text selection gesture.
export function MobileNativeChatLongPressContent({
  onLongPress,
  quoteMessageId,
  style,
  around,
  children
}: {
  onLongPress?: () => void
  quoteMessageId?: string
  style: ComponentProps<typeof View>['style']
  /** Draws beside the bubble, such as a failed post's red !. */
  around?: (bubble: React.JSX.Element) => React.JSX.Element
  children: ReactNode
}): React.JSX.Element {
  const sourceProps = quoteMessageId
    ? { dataSet: { ...NATIVE_CHAT_QUOTE_SOURCE_DATASET, commentMessage: quoteMessageId } }
    : undefined
  const bubble = onLongPress ? (
    // Not one accessible element: screen readers keep reaching the text and controls inside, such as an
    // attached image's button.
    <Pressable onLongPress={onLongPress} accessible={false} style={style}>
      {children}
    </Pressable>
  ) : (
    <View style={style} {...sourceProps}>
      {children}
      {quoteMessageId ? <MobileCommentMarks messageId={quoteMessageId} /> : null}
    </View>
  )
  return around ? around(bubble) : bubble
}
