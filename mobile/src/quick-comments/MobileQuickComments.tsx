import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View, type TextInputInstance } from 'react-native'
import {
  Check,
  ChevronDown,
  ChevronRight,
  MessageSquare,
  Pencil,
  Quote,
  Trash2,
  X
} from 'lucide-react-native'
import { quickComments, type QuickComment } from '../../../src/shared/quick-comments'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import {
  composerInputStylesSheet,
  COMPOSER_CONTROL_HIT_SLOP,
  linesHeight
} from '../components/composer-input/composer-input-styles'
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

export type MobileQuickCommentQuote = {
  quote: string
  token: number
  location?: QuickComment['location']
}
export type PinPassage = (quote: string, location?: QuickComment['location']) => void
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
  onJump,
  missing,
  onEditingChange,
  waiting = false,
  mic
}: {
  scope: string
  quoteRequest: MobileQuickCommentQuote | null
  onDismissQuote?: () => void
  missing?: boolean
  onJump?: (comment: QuickComment) => void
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

  const jumpLabel = t('chat.quickComments.jump', 'Go to passage')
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
          {missing ? (
            <Text accessibilityLiveRegion="polite" style={styles.waiting}>
              {t(
                'chat.quickComments.missing',
                'Could not find the original passage. Your comment was kept.'
              )}
            </Text>
          ) : null}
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
                    accessibilityHint={
                      onJump && comment.location?.kind === 'chat'
                        ? jumpLabel
                        : t('chat.quickComments.edit', 'Edit comment')
                    }
                    onPress={() => {
                      if (onJump && comment.location?.kind === 'chat') {
                        setExpanded(false)
                        onJump(comment)
                      } else {
                        setEditing(comment)
                      }
                    }}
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
                    <Trash2 size={16} color={colors.textSecondary} />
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

export function QuickCommentEditor({
  quote,
  initialBody,
  target,
  inline,
  mic,
  onCancel,
  onSave
}: {
  quote: string
  initialBody: string
  target: string
  inline?: { pin: () => void; quote: () => void }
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
  const micBusy = Boolean(mic?.micActive || mic?.micStarting || mic?.micProcessing)
  const canSave = Boolean(body.trim()) && !micBusy
  const save = () => {
    if (canSave) {
      onSave(body.trim())
    }
  }
  const inputs = useThemedStyles(composerInputStylesSheet)
  const colors = useMobileColors()
  return (
    <View style={inline ? [inputs.box, styles.inline] : undefined} onTouchStart={inline?.pin}>
      {inline ? (
        <View style={styles.selection}>
          <ScrollView
            style={styles.excerpt}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
          >
            <Text style={styles.quote}>{quote}</Text>
          </ScrollView>
          {!body && !micBusy ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('chat.selectionQuote.action', 'Quote')}
              style={({ pressed }) => [inputs.ghostButton, pressed && pressedStyle]}
              onPress={inline.quote}
              hitSlop={COMPOSER_CONTROL_HIT_SLOP}
            >
              <Quote size={17} color={colors.textSecondary} />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.cancel', 'Cancel')}
            style={({ pressed }) => [inputs.ghostButton, pressed && pressedStyle]}
            disabled={micBusy}
            onPress={onCancel}
            hitSlop={COMPOSER_CONTROL_HIT_SLOP}
          >
            <X size={18} color={micBusy ? colors.textMuted : colors.textSecondary} />
          </Pressable>
        </View>
      ) : (
        <>
          <SheetHeader
            title={label}
            leading={{ label: t('common.cancel', 'Cancel'), onPress: onCancel }}
            trailing={{ label: t('common.save', 'Save'), disabled: !canSave, onPress: save }}
          />
          <ScrollView
            style={styles.passage}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
          >
            <Text style={styles.quote}>{quote}</Text>
          </ScrollView>
        </>
      )}
      <TextField
        inputRef={field}
        style={inline ? styles.inlineField : styles.editorField}
        accessibilityLabel={label}
        placeholder={label}
        value={body}
        onChangeText={updateBody}
        onFocus={() => {
          inline?.pin()
          focusMobileNativeChatTextDestination(target)
        }}
        onBlur={() => blurMobileNativeChatTextDestination(target)}
        onSelectionChange={({ nativeEvent: { selection } }) =>
          dictation.readSelection({ ...selection, text: body })
        }
        multiline
        autoFocus={!inline}
        trailing={
          <View style={styles.controls}>
            {mic ? (
              <MobileNativeChatComposerMic {...mic} targetScope={target} disabled={false} />
            ) : null}
            {inline ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('common.save', 'Save')}
                disabled={!canSave}
                onPress={save}
                hitSlop={COMPOSER_CONTROL_HIT_SLOP}
                style={({ pressed }) => [
                  inputs.sendButton,
                  !canSave && inputs.sendButtonDisabled,
                  pressed && pressedStyle
                ]}
              >
                <Check size={18} color={canSave ? colors.bgBase : colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
        }
      />
      {dictation.preview?.text ? (
        <Text style={styles.editorQuote}>{dictation.preview.text}</Text>
      ) : null}
    </View>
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
  controls: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  inline: { padding: spacing.sm },
  inlineField: { backgroundColor: 'transparent', paddingHorizontal: 0, paddingLeft: spacing.sm },
  selection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingLeft: spacing.sm
  },
  excerpt: { flex: 1, maxHeight: linesHeight(3) },
  passage: {
    maxHeight: 128,
    marginHorizontal: spacing.lg,
    marginVertical: spacing.sm
  },
  editorQuote: {
    ...type.chatMeta,
    color: colors.textSecondary,
    marginHorizontal: spacing.lg,
    marginVertical: spacing.sm
  },
  editorField: { marginHorizontal: spacing.lg, marginBottom: spacing.md }
}))
