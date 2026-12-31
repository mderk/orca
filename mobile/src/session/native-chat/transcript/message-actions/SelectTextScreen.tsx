import { useRef, useState } from 'react'
import { Quote, MessageSquare, X } from 'lucide-react-native'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInstance
} from 'react-native'
import { KEEP_SELECTION_PROPS } from '../../composer/quotes/MobileNativeChatQuoteTab'
import { useMobileNativeChatSelectedTextIn } from '../../composer/quotes/use-mobile-native-chat-selection-quote'
import { paddedIconButton } from '../../../../components/code-presentation/MobileSourceCopyButton'
import { useWindowSafeAreaInsets } from '../../../../layout/side-safe-area'
import { spacing, typography, pressedStyle } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
import { RouteModal } from '../../../../navigation/route-modal'
import { useBackClaim } from '../../../../navigation/use-back-claim'

export function SelectTextScreen({
  text,
  onComment,
  onQuote,
  onClose
}: {
  text: string
  onQuote?: (quote: string) => void
  onClose: () => void
  onComment?: (quote: string, offset?: number) => void
}): React.JSX.Element {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const bodyRef = useRef<TextInstance | null>(null)
  const insets = useWindowSafeAreaInsets()
  const [nativeSelection, setNativeSelection] = useState({ text: '', offset: 0 })
  const webSelection = useMobileNativeChatSelectedTextIn(bodyRef)
  const nativePicker = Platform.OS !== 'web' && Boolean(onComment)
  const selected = nativePicker ? nativeSelection : webSelection
  const passage = selected?.text
  // In the web shell, system Back reaches the shell's claim stack, not this Modal: without a claim it closes the chat underneath.
  useBackClaim(() => {
    onClose()
    return true
  })
  return (
    <RouteModal visible animationType="slide" onRequestClose={onClose}>
      <View
        style={[
          styles.screen,
          {
            paddingTop: insets.top,
            paddingRight: insets.right,
            paddingBottom: insets.bottom,
            paddingLeft: insets.left
          }
        ]}
      >
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={1}>
            {t('chat.messageActionsSheet.selectText', 'Select text')}
          </Text>
          <Pressable
            onPress={onClose}
            accessibilityLabel={t('common.close', 'Close')}
            accessibilityRole="button"
            style={({ pressed }) => [paddedIconButton, pressed && pressedStyle]}
          >
            <X size={20} color={colors.textSecondary} />
          </Pressable>
        </View>
        {nativePicker ? (
          <TextInput
            accessibilityLabel={t('chat.quickComments.selectPassage', 'Select a passage')}
            style={[styles.text, styles.body, styles.nativePicker]}
            value={text}
            multiline
            showSoftInputOnFocus={false}
            underlineColorAndroid="transparent"
            selectionColor={colors.accentBlue}
            onChangeText={() => setNativeSelection({ text: '', offset: 0 })}
            onSelectionChange={({ nativeEvent: { selection } }) =>
              setNativeSelection({
                text: text.slice(selection.start, selection.end).trim(),
                offset: selection.start
              })
            }
          />
        ) : (
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Text ref={bodyRef} selectable style={styles.text}>
              {text}
            </Text>
          </ScrollView>
        )}
        {onComment || (onQuote && Platform.OS === 'web') ? (
          <View style={styles.footer}>
            {passage ? (
              <PassageActions
                passage={passage}
                onQuote={
                  onQuote &&
                  ((value) => {
                    onQuote(value)
                    onClose()
                  })
                }
                onComment={
                  onComment &&
                  ((value) => {
                    onClose()
                    onComment(value, selected?.offset)
                  })
                }
              />
            ) : (
              <Text style={styles.hint}>
                {t(
                  'chat.quickComments.selectionHint',
                  'Hold a word, then drag the handles to select text.'
                )}
              </Text>
            )}
          </View>
        ) : null}
      </View>
    </RouteModal>
  )
}

function PassageActions({
  passage,
  onQuote,
  onComment
}: {
  passage: string
  onQuote?: (passage: string) => void
  onComment?: (passage: string) => void
}): React.JSX.Element {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  return (
    <View style={styles.actions} {...KEEP_SELECTION_PROPS}>
      {onQuote ? (
        <Pressable
          accessibilityRole="button"
          accessibilityHint={t(
            'chat.selectionQuote.hint',
            'Adds the selected text to your message as a quote'
          )}
          style={({ pressed }) => [styles.action, pressed && pressedStyle]}
          onPress={() => onQuote(passage)}
        >
          <Quote size={16} color={colors.textSecondary} />
          <Text style={styles.label}>{t('chat.selectionQuote.action', 'Quote')}</Text>
        </Pressable>
      ) : null}
      {onComment ? (
        <Pressable
          accessibilityRole="button"
          style={({ pressed }) => [styles.action, pressed && pressedStyle]}
          onPress={() => onComment(passage)}
        >
          <MessageSquare size={16} color={colors.textSecondary} />
          <Text style={styles.label}>{t('chat.quickComments.comment', 'Comment')}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  actions: { flexDirection: 'row', alignItems: 'stretch' },
  action: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    gap: spacing.sm
  },
  label: {
    flexShrink: 1,
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    fontWeight: '600'
  },

  screen: { flex: 1, backgroundColor: colors.bgBase },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle
  },
  title: {
    flexShrink: 1,
    color: colors.textPrimary,
    fontSize: typography.titleSize,
    fontWeight: '600'
  },
  nativePicker: { flex: 1, textAlignVertical: 'top' },
  footer: {
    minHeight: 44,
    justifyContent: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle
  },
  hint: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    fontSize: typography.metaSize,
    color: colors.textSecondary,
    textAlign: 'center'
  },
  body: { padding: spacing.lg },
  text: { color: colors.textPrimary, fontSize: typography.bodySize, lineHeight: 22 }
}))
