import type { RefObject } from 'react'
import { Pressable, Text, View, type TextInputInstance } from 'react-native'
import { Quote } from 'lucide-react-native'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { spacing, typography } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
import { queuedMessageStylesSheet } from '../../input/queued-messages/mobile-native-chat-queued-message-styles'
import { useMobileNativeChatSelectionQuote } from './use-mobile-native-chat-selection-quote'
import {
  appendNativeChatQuote,
  formatNativeChatQuote
} from '../../../../../../src/shared/native-chat/input/quotes/native-chat-quote-selection'

// A mouse press would clear the selection, and with it the tab, before the click lands; desktop's offer does the same.
export const KEEP_SELECTION_PROPS = {
  onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault()
}

/** Offers the agent-reply passage the user selected as a quote, on the composer's top edge like the goal strip. */
export function MobileNativeChatQuoteTab({
  value,
  onChangeText,
  fieldRef,
  onCommentSelection
}: {
  /** The composer's draft, which the quote goes after as desktop's Add to chat puts it. */
  value: string
  onChangeText: (text: string) => void
  fieldRef: RefObject<TextInputInstance | null>
  onCommentSelection?: (quote: string) => void
}): React.JSX.Element | null {
  const colors = useMobileColors()
  const queuedMessageStyles = useThemedStyles(queuedMessageStylesSheet)
  const styles = useThemedStyles(quoteTabStylesSheet)
  const t = useMobileTranslation()
  const quote = useMobileNativeChatSelectionQuote()
  if (quote === null) {
    return null
  }
  const label = t('chat.selectionQuote.action', 'Quote')
  const comment = t('chat.quickComments.comment', 'Comment')
  return (
    <View
      style={[queuedMessageStyles.box, queuedMessageStyles.composerTab, styles.actions]}
      testID="selection-quote-tab"
      {...KEEP_SELECTION_PROPS}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={t(
          'chat.selectionQuote.hint',
          'Adds the selected text to your message as a quote'
        )}
        style={({ pressed }) => [styles.line, styles.quoteLine, pressed && styles.pressed]}
        onPress={() => {
          onChangeText(appendNativeChatQuote(value, formatNativeChatQuote(quote)))
          // In the tap itself: iOS opens the keyboard only for a focus the gesture made.
          fieldRef.current?.focus()
        }}
      >
        <Quote size={14} color={colors.textMuted} strokeWidth={2} />
        <Text style={styles.text} numberOfLines={1} ellipsizeMode="tail">
          {quote.replace(/\s+/g, ' ')}
        </Text>
        <View style={queuedMessageStyles.steerPill}>
          <Text style={queuedMessageStyles.steerLabel}>{label}</Text>
        </View>
      </Pressable>
      {onCommentSelection ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={comment}
          onPress={() => onCommentSelection(quote)}
          style={({ pressed }) => [styles.comment, pressed && styles.pressed]}
        >
          <View style={queuedMessageStyles.steerPill}>
            <Text style={queuedMessageStyles.steerLabel}>{comment}</Text>
          </View>
        </Pressable>
      ) : null}
    </View>
  )
}

/** Also the hidden-characters tab's, whose line wraps. */
export const quoteTabStylesSheet = themedStyleSheet((colors) => ({
  actions: { flexDirection: 'row', alignItems: 'stretch' },
  quoteLine: { flex: 1, minWidth: 0 },
  comment: { justifyContent: 'center', paddingHorizontal: spacing.sm },
  line: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    paddingVertical: spacing.xs
  },
  text: {
    flex: 1,
    minWidth: 0,
    color: colors.textMuted,
    fontSize: typography.metaSize
  },
  pressed: {
    backgroundColor: colors.translucentFill
  }
}))
