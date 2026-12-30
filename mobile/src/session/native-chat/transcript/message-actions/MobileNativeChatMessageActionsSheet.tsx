import { mobilePickerOffset } from '../../../../quick-comments/MobileCommentMarks'
import type { PinPassage } from '../../../../quick-comments/MobileQuickComments'
import {
  useContext,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type SetStateAction
} from 'react'
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInstance
} from 'react-native'
import {
  Copy,
  GitFork,
  MessageSquarePlus,
  MessageSquare,
  Pencil,
  Quote,
  TextSelect,
  Trash2,
  X
} from 'lucide-react-native'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import {
  appendNativeChatQuote,
  formatNativeChatQuote
} from '../../../../../../src/shared/native-chat/input/quotes/native-chat-quote-selection'
import { stripHiddenCharactersFromEdit } from '../../../../../../src/shared/text/prompt-hidden-characters'
import { KEEP_SELECTION_PROPS } from '../../composer/quotes/MobileNativeChatQuoteTab'
import { useMobileNativeChatSelectedTextIn } from '../../composer/quotes/use-mobile-native-chat-selection-quote'
import {
  ActionSheetContent,
  type ActionSheetAction
} from '../../../../components/sheets/ActionSheetModal'
import { paddedIconButton } from '../../../../components/code-presentation/MobileSourceCopyButton'
import { BottomDrawer } from '../../../../components/bottom-drawer/BottomDrawer'
import { useClipboardWriter } from '../../../../platform/clipboard/clipboard'
import { triggerError } from '../../../../platform/haptics/haptics'
import { useWindowSafeAreaInsets } from '../../../../layout/side-safe-area'
import { spacing, typography, pressedStyle } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
import { RouteModal } from '../../../../navigation/route-modal'
import { useBackClaim } from '../../../../navigation/use-back-claim'
import { translate } from '../../../../i18n/mobile-i18n'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { mobileNativeChatDisplayCopyText } from '../messages/mobile-native-chat-display-copy'
import { useMobileSlackMirrorContext } from '../../slack-mirror/use-mobile-slack-mirror'
import { MobileNativeChatForkContext } from '../../history/use-mobile-native-chat-fork'
import { isTransferableMobileImageBlock } from '../../composer/drafts/mobile-created-chat-draft'
import { sayMobileNativeChatRewind } from '../../history/mobile-native-chat-rewind-copy'
import { useMobileMessageTime } from '../messages/use-mobile-message-time'
import { MobileNativeChatRewindContext } from './mobile-native-chat-rewind-context'
import {
  isMobileChatQuoteSource,
  MobileNativeChatRowOverlaysContext
} from './mobile-native-chat-row-overlays'
import { subscribeToNothing } from '../../../../../../src/shared/collections/subscribe-to-nothing'

type Props = {
  message: NativeChatMessage
  rewindable?: true
  rewindUnavailableMessage?: string
  editDraft?: Dispatch<SetStateAction<string>>
  onClose: () => void
  onComment?: PinPassage
}

export function MobileNativeChatMessageActionsSheet({
  message,
  rewindable,
  rewindUnavailableMessage,
  editDraft,
  onClose,
  onComment
}: Props): React.JSX.Element {
  const t = useMobileTranslation()
  const clipboard = useClipboardWriter()
  const [sheetVisible, setSheetVisible] = useState(true)
  const [selecting, setSelecting] = useState(false)
  // Wait for the drawer to unmount before presenting another native modal.
  const afterCloseAction = useRef<'select' | 'rewind' | null>(null)
  // Streaming updates must not reset an active native text selection.
  const [text] = useState(() =>
    mobileNativeChatDisplayCopyText(message, t('bots.chat.nothingToReport', 'Nothing to report'))
  )
  const closeSheet = () => setSheetVisible(false)
  const mirror = useMobileSlackMirrorContext()
  const posted = mirror?.link.mirrorPosts?.[message.id]?.state === 'posted'
  const fork = useContext(MobileNativeChatForkContext)
  const rewind = useContext(MobileNativeChatRewindContext)
  const { openRewind } = useContext(MobileNativeChatRowOverlaysContext)
  const isOwnUserMessage = message.role === 'user' && !message.from
  // Whether Fork is listed is read once, so rows never move under the finger; its enabled state stays live.
  const [forkListed] = useState(() => {
    const offer = fork?.offerFor(message)
    return offer === 'available' || offer === 'disabled'
  })
  const forkOffer = useSyncExternalStore(
    fork?.subscribe ?? subscribeToNothing,
    () => fork?.offerFor(message) ?? 'hidden'
  )
  const newChatOffer = useSyncExternalStore(
    fork && isOwnUserMessage ? fork.subscribe : subscribeToNothing,
    () => (isOwnUserMessage ? (fork?.newChatOffer() ?? 'hidden') : 'hidden')
  )
  const showEditAndResend = isOwnUserMessage && rewindable === true
  const rewindDisabledReason = !showEditAndResend
    ? null
    : rewind
      ? !rewind.eligibleItemIds.has(message.id)
        ? sayMobileNativeChatRewind('unsupported', t)
        : rewind.disabledReason
      : (rewindUnavailableMessage ?? sayMobileNativeChatRewind('unsupported', t))
  // Read once at open so the fallback row never appears/disappears under the finger; disabled stays live.
  const [newChatListed] = useState(
    () =>
      isOwnUserMessage &&
      (!showEditAndResend || rewindDisabledReason !== null) &&
      newChatOffer !== 'hidden' &&
      (text.trim().length > 0 || message.blocks.some(isTransferableMobileImageBlock))
  )
  const quotable = isMobileChatQuoteSource(message)
  const quote =
    editDraft && quotable
      ? (passage: string) =>
          editDraft(
            (draft) =>
              // The same strip as the composer's Quote tab, so no hidden instructions ride in.
              stripHiddenCharactersFromEdit(
                draft,
                appendNativeChatQuote(draft, formatNativeChatQuote(passage))
              ).text
          )
      : undefined
  // Like Fork: listed or not for as long as the sheet is open, while its enabled state stays live.
  const [quoteListed] = useState(quote !== undefined)
  const editLabel = t('common.edit', 'Edit')
  // Only this sheet names the day ("Today 10:15 AM"); transcript rows keep their short time.
  const time = useMobileMessageTime(message.timestamp != null)
  const day = message.timestamp != null ? time.dayLabel(message.timestamp) : ''
  const copyText = (value: string) => {
    // Copy is silent; only a failure buzzes.
    void clipboard.writeText(value).catch((error: unknown) => {
      triggerError()
      Alert.alert(
        translate('chat.messageActionsSheet.copyFailed', 'Copy failed'),
        error instanceof Error
          ? error.message
          : translate(
              'chat.messageActionsSheet.clipboardRejected',
              'The clipboard rejected the text.'
            )
      )
    })
  }
  const editAction: ActionSheetAction = {
    id: 'editAndResend',
    label: editLabel,
    icon: Pencil,
    disabled: rewindDisabledReason !== null,
    hint: rewindDisabledReason ?? undefined,
    hintLines: 4,
    accessibilityLabel: rewindDisabledReason ? `${editLabel}, ${rewindDisabledReason}` : undefined,
    onPress: () => void (afterCloseAction.current = 'rewind')
  }
  const copyAction: ActionSheetAction = {
    id: 'copyMessage',
    label: t('chat.messageActionsSheet.copyMessage', 'Copy message'),
    icon: Copy,
    disabled: text.length === 0,
    onPress: () => copyText(text)
  }
  const selectTextAction: ActionSheetAction = {
    id: 'selectText',
    label: t('chat.messageActionsSheet.selectText', 'Select text'),
    icon: TextSelect,
    disabled: text.length === 0,
    onPress: () => {
      afterCloseAction.current = 'select'
    }
  }
  const fallbackAction: ActionSheetAction | null =
    fork && newChatListed
      ? {
          id: 'copyAndStartNewChat',
          label: t('chat.messageActionsSheet.copyAndStartNewChat', 'Copy & start new chat'),
          icon: MessageSquarePlus,
          disabled: newChatOffer !== 'available',
          onPress: () => fork.startNewChatWithMessage(message, copyText)
        }
      : null
  // Only your own messages are mirrored to Slack, so only their sheet can take one back.
  const deleteFromSlackAction: ActionSheetAction | null =
    mirror && posted
      ? {
          id: 'deleteFromSlack',
          label: t('components.native-chat.slackMirror.delete', 'Delete from Slack'),
          icon: Trash2,
          destructive: true,
          onPress: () => void mirror.post(message.id, 'delete')
        }
      : null
  // Your own message: Copy, Edit (rewind to it and resend) where the chat can rewind to it, else Copy & start
  // new chat where offered, and Select text; Delete from Slack once mirrored.
  const ownMessageActions: ActionSheetAction[] = [
    { ...copyAction, label: t('common.copy', 'Copy') },
    ...(showEditAndResend ? [editAction] : []),
    ...(fallbackAction ? [fallbackAction] : []),
    selectTextAction,
    ...(deleteFromSlackAction ? [deleteFromSlackAction] : [])
  ]

  return (
    <>
      <BottomDrawer
        visible={sheetVisible}
        onClose={closeSheet}
        onAfterClose={() => {
          const next = afterCloseAction.current
          afterCloseAction.current = null
          if (next === 'select') {
            setSelecting(true)
            return
          }
          onClose()
          if (next === 'rewind') {
            openRewind(message.id)
          }
        }}
        dragContentToDismiss
      >
        <ActionSheetContent
          centeredTitle
          title={t('chat.messageActionsSheet.title', 'Message')}
          {...(day && message.timestamp != null
            ? { subtitle: day, subtitleAccessibilityLabel: time.full(message.timestamp) }
            : {})}
          onClose={closeSheet}
          actions={
            isOwnUserMessage
              ? ownMessageActions
              : [
                  copyAction,
                  ...(quoteListed
                    ? [
                        {
                          id: 'quote',
                          label: t('chat.selectionQuote.action', 'Quote'),
                          icon: Quote,
                          disabled: !quote || text.length === 0,
                          onPress: () => quote?.(text)
                        }
                      ]
                    : []),
                  selectTextAction,
                  ...(fork && forkListed
                    ? [
                        {
                          id: 'fork',
                          label: t('chat.message.forkFromResponse', 'Fork from this response'),
                          icon: GitFork,
                          disabled: forkOffer !== 'available',
                          onPress: () => fork.fork(message)
                        }
                      ]
                    : [])
                ]
          }
        />
      </BottomDrawer>
      {selecting ? (
        <SelectTextScreen
          text={text}
          onClose={onClose}
          onComment={
            quotable && onComment
              ? (quote, offset) =>
                  onComment(quote, {
                    kind: 'chat',
                    messageId: message.id,
                    offset: mobilePickerOffset(message.id, text, quote, offset)
                  })
              : undefined
          }
          onQuote={quote}
        />
      ) : null}
    </>
  )
}

function SelectTextScreen({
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
