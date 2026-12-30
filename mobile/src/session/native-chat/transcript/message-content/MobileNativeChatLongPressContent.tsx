import type { ComponentProps, ReactNode } from 'react'
import { Pressable, View } from 'react-native'

// Replies with inline selection keep the actions menu on the message's More button.
export function MobileNativeChatLongPressContent({
  onLongPress,
  style,
  around,
  children
}: {
  onLongPress?: () => void
  style: ComponentProps<typeof View>['style']
  /** Draws beside the bubble, such as a failed post's red !. */
  around?: (bubble: React.JSX.Element) => React.JSX.Element
  children: ReactNode
}): React.JSX.Element {
  const bubble = onLongPress ? (
    // Not one accessible element: screen readers keep reaching the text and controls inside, such as an
    // attached image's button.
    <Pressable onLongPress={onLongPress} accessible={false} style={style}>
      {children}
    </Pressable>
  ) : (
    <View style={style}>{children}</View>
  )
  return around ? around(bubble) : bubble
}
