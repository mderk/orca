import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View, type TextInputInstance } from 'react-native'
import { ChevronDown, ChevronRight, MessageSquare, Pencil, X } from 'lucide-react-native'
import { quickComments, type QuickComment } from '../../../src/shared/quick-comments'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { TextField } from '../components/composer-input/TextField'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { pressedStyle, radii, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import {
  MobileNativeChatComposerMic,
  type MobileNativeChatMicProps
} from '../session/native-chat/composer/dictation/MobileNativeChatComposerMic'
import { useMobileNativeChatComposerDictation } from '../session/native-chat/composer/dictation/use-mobile-native-chat-composer-dictation'
import {
  blurMobileNativeChatTextDestination,
  focusMobileNativeChatTextDestination
} from '../session/native-chat/composer/drafts/mobile-native-chat-draft-inputs'

export type MobileQuickCommentQuote = { quote: string; token: number }
const noComments: readonly QuickComment[] = []

export function useQuickComments(scope: string | null): readonly QuickComment[] {
  const snapshot = useCallback(
    () => (scope === null ? noComments : quickComments.list(scope)),
    [scope]
  )
  return useSyncExternalStore(quickComments.subscribe, snapshot, snapshot)
}

export function MobileQuickComments({
  scope,
  quoteRequest,
  onDismissQuote,
  onEditingChange,
  waiting = false,
  mic
}: {
  scope: string
  quoteRequest: MobileQuickCommentQuote | null
  onDismissQuote?: () => void
  onEditingChange?: (editing: boolean) => void
  waiting?: boolean
  mic?: MobileNativeChatMicProps
}): React.JSX.Element | null {
  const comments = useQuickComments(scope)
  const [expanded, setExpanded] = useState(false)
  const [editing, setEditing] = useState<QuickComment | null>(null)
  const [dismissedQuote, setDismissedQuote] = useState<number | null>(null)
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const requested = quoteRequest && dismissedQuote !== quoteRequest.token ? quoteRequest : null
  const editingLive = editing && comments.find(({ id }) => id === editing.id)
  const quote = requested?.quote ?? editingLive?.quote
  const editorKey = requested ? `new-${requested.token}` : editingLive?.id
  const editingVisible = quote !== undefined
  useLayoutEffect(() => {
    onEditingChange?.(editingVisible)
    return () => onEditingChange?.(false)
  }, [editingVisible, onEditingChange])
  const toggleLabel = t('chat.quickComments.pending', 'Comments ({{count}})', {
    count: comments.length
  })

  const close = () => {
    setEditing(null)
    if (requested) {
      setDismissedQuote(requested.token)
      onDismissQuote?.()
    }
  }

  return (
    <>
      {comments.length > 0 ? (
        <View style={styles.tray}>
          <Pressable
            style={({ pressed }) => [styles.summary, pressed && pressedStyle]}
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={() => setExpanded(!expanded)}
          >
            {expanded ? (
              <ChevronDown size={16} color={colors.textSecondary} />
            ) : (
              <ChevronRight size={16} color={colors.textSecondary} />
            )}
            <MessageSquare size={15} color={colors.textSecondary} />
            <Text style={styles.summaryText}>{toggleLabel}</Text>
          </Pressable>
          {waiting ? (
            <Text style={styles.waiting}>
              {t(
                'chat.quickComments.waiting',
                'Comments can be sent when the host connects and earlier messages are delivered.'
              )}
            </Text>
          ) : null}
          {expanded ? (
            <ScrollView style={styles.list} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
              {comments.map((comment) => (
                <View style={styles.row} key={comment.id}>
                  <Pressable
                    style={({ pressed }) => [styles.entry, pressed && pressedStyle]}
                    accessibilityRole="button"
                    accessibilityHint={t('chat.quickComments.edit', 'Edit comment')}
                    onPress={() => setEditing(comment)}
                  >
                    <Text style={styles.quote} numberOfLines={2}>
                      {comment.quote}
                    </Text>
                    <Text style={styles.body} numberOfLines={3}>
                      {comment.body}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('chat.quickComments.edit', 'Edit comment')}
                    style={({ pressed }) => [styles.action, pressed && pressedStyle]}
                    onPress={() => setEditing(comment)}
                  >
                    <Pencil size={16} color={colors.textSecondary} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('chat.quickComments.remove', 'Remove comment')}
                    style={({ pressed }) => [styles.action, pressed && pressedStyle]}
                    onPress={() => quickComments.remove(scope, comment.id)}
                  >
                    <X size={18} color={colors.textSecondary} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          ) : null}
        </View>
      ) : null}
      <BottomDrawer visible={quote !== undefined} onClose={close}>
        {quote !== undefined && editorKey !== undefined ? (
          <QuickCommentEditor
            key={editorKey}
            quote={quote}
            initialBody={requested ? '' : (editingLive?.body ?? '')}
            target={`quick-comment:${scope}:${editorKey}`}
            mic={mic}
            onCancel={close}
            onSave={(body) => {
              if (requested) {
                quickComments.add(scope, quote, body)
                setExpanded(true)
              } else if (editingLive) {
                quickComments.edit(scope, editingLive.id, body)
              }
              close()
            }}
          />
        ) : null}
      </BottomDrawer>
    </>
  )
}

function QuickCommentEditor({
  quote,
  initialBody,
  target,
  mic,
  onCancel,
  onSave
}: {
  quote: string
  initialBody: string
  target: string
  mic?: MobileNativeChatMicProps
  onCancel: () => void
  onSave: (body: string) => void
}): React.JSX.Element {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const [body, setBody] = useState(initialBody)
  const active = useRef(false)
  const field = useRef<TextInputInstance>(null)
  const bodyRef = useRef(initialBody)
  const updateBody = (text: string) => {
    bodyRef.current = text
    setBody(text)
  }
  const placeCaret = useCallback((at: number) => {
    field.current?.setNativeProps({ selection: { start: at, end: at } })
  }, [])
  const insertDictation = useCallback((insert: (draft: string) => string) => {
    if (!active.current) {
      return false
    }
    bodyRef.current = insert(bodyRef.current)
    setBody(bodyRef.current)
    return true
  }, [])
  const dictation = useMobileNativeChatComposerDictation({
    draftScopeKey: target,
    value: body,
    insertDictation,
    placeCaret
  })
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      blurMobileNativeChatTextDestination(target)
    }
  }, [target])
  const label = t('chat.quickComments.comment', 'Comment')
  const micBusy = mic?.micActive || mic?.micStarting || mic?.micProcessing
  return (
    <>
      <SheetHeader
        title={label}
        leading={{ label: t('common.cancel', 'Cancel'), onPress: onCancel }}
        trailing={{
          label: t('common.save', 'Save'),
          disabled: !body.trim() || Boolean(micBusy),
          onPress: () => onSave(body.trim())
        }}
      />
      <Text style={styles.editorQuote} numberOfLines={4}>
        {quote}
      </Text>
      <TextField
        inputRef={field}
        style={styles.editorField}
        accessibilityLabel={label}
        placeholder={label}
        value={body}
        onChangeText={updateBody}
        onFocus={() => focusMobileNativeChatTextDestination(target)}
        onBlur={() => blurMobileNativeChatTextDestination(target)}
        onSelectionChange={({ nativeEvent: { selection } }) =>
          dictation.readSelection({ ...selection, text: body })
        }
        multiline
        autoFocus
        trailing={
          mic ? (
            <MobileNativeChatComposerMic {...mic} targetScope={target} disabled={false} />
          ) : null
        }
      />
      {dictation.preview?.text ? (
        <Text style={styles.editorQuote}>{dictation.preview.text}</Text>
      ) : null}
    </>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  tray: {
    marginHorizontal: spacing.md,
    borderRadius: radii.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.composerBorder,
    backgroundColor: colors.composerSurface
  },
  summary: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: 44,
    paddingHorizontal: spacing.md
  },
  summaryText: { ...type.chatMeta, color: colors.textSecondary, flexShrink: 1 },
  waiting: { ...type.chatMeta, color: colors.textSecondary, padding: spacing.md },
  list: { maxHeight: 192 },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.composerBorder
  },
  entry: { flex: 1, padding: spacing.md, gap: spacing.xs },
  quote: {
    ...type.chatMeta,
    color: colors.textSecondary,
    borderLeftWidth: 2,
    borderColor: colors.markdownRule,
    paddingLeft: spacing.sm
  },
  body: { ...type.chatBody, color: colors.textPrimary },
  action: { padding: spacing.md },
  editorQuote: {
    ...type.chatMeta,
    color: colors.textSecondary,
    marginHorizontal: spacing.lg,
    marginVertical: spacing.sm
  },
  editorField: { marginHorizontal: spacing.lg, marginBottom: spacing.md }
}))
