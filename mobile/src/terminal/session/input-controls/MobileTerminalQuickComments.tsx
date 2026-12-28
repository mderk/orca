import { useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { quickComments } from '../../../../../src/shared/quick-comments'
import { BottomDrawer } from '../../../components/bottom-drawer/BottomDrawer'
import { TextField } from '../../../components/composer-input/TextField'
import { groupFieldStylesSheet } from '../../../components/composer-input/composer-input-styles'
import { SheetHeader } from '../../../components/nav-bar/SheetHeader'
import { useMobileTranslation } from '../../../i18n/use-mobile-translation'
import { MobileQuickComments, useQuickComments } from '../../../quick-comments/MobileQuickComments'
import type { MobileNativeChatMicProps } from '../../../session/native-chat/composer/dictation/MobileNativeChatComposerMic'
import { SettingsNote } from '../../../settings/settings-screen-frame'
import { pressedStyle, spacing, type } from '../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../theme/themed-styles'
import type { QuickCommentPromptResult } from './terminal-agent-quick-comment-send'

export function MobileTerminalQuickComments({
  scope,
  quoteRequest,
  onDismissQuote,
  mic,
  canSend,
  openAfterKeyboardDismiss,
  sendPrompt
}: {
  scope: string
  quoteRequest: { quote: string; token: number } | null
  onDismissQuote: () => void
  mic: MobileNativeChatMicProps | undefined
  canSend: boolean
  openAfterKeyboardDismiss: (open: () => void) => void
  sendPrompt: (text: string) => Promise<QuickCommentPromptResult>
}) {
  const comments = useQuickComments(scope)
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const fieldStyles = useThemedStyles(groupFieldStylesSheet)
  const [editing, setEditing] = useState(false)
  const [visible, setVisible] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const pendingRef = useRef(false)
  const [result, setResult] = useState<Exclude<QuickCommentPromptResult, 'sent'> | null>(null)
  const blocked = !canSend || editing || quoteRequest !== null || busy
  const prompt = draft.trim()
  const slash = prompt.startsWith('/')
  const help = slash
    ? t('session.quickComments.commandsUseTerminal', 'Run slash commands in the terminal.')
    : null
  const error =
    result === 'review'
      ? t(
          'session.quickComments.reviewTerminalInput',
          'The request could not be confirmed. Check the terminal before trying again.'
        )
      : result === 'unavailable'
        ? t('session.quickComments.agentNotReady', 'Switch to an idle agent with its prompt open.')
        : result === 'too-large'
          ? t(
              'session.quickComments.promptTooLarge',
              'Shorten the prompt or comments before sending.'
            )
          : null

  async function submit() {
    if (blocked || !comments.length || slash || pendingRef.current || result === 'review') {
      return
    }
    const prepared = quickComments.prepare(scope, prompt)
    pendingRef.current = true
    setBusy(true)
    setResult(null)
    try {
      const outcome = await sendPrompt(prepared.text)
      if (outcome === 'sent') {
        prepared.acknowledge()
        setDraft('')
        setVisible(false)
      } else {
        setResult(outcome)
      }
    } finally {
      pendingRef.current = false
      setBusy(false)
    }
  }

  return (
    <>
      <MobileQuickComments
        scope={scope}
        quoteRequest={quoteRequest}
        onDismissQuote={onDismissQuote}
        mic={mic}
        onEditingChange={setEditing}
      />
      {comments.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: blocked }}
          disabled={blocked}
          onPress={() =>
            openAfterKeyboardDismiss(() => {
              setResult(null)
              setVisible(true)
            })
          }
          style={({ pressed }) => [
            styles.trigger,
            blocked && styles.disabled,
            pressed && styles.pressed
          ]}
        >
          <Text style={styles.triggerLabel}>
            {t('session.quickComments.openTerminalPrompt', 'Send with comments')}
          </Text>
        </Pressable>
      )}
      <BottomDrawer
        visible={visible}
        dismissible={!busy}
        onClose={() => {
          if (!pendingRef.current) {
            setVisible(false)
          }
        }}
      >
        <SheetHeader
          title={t('session.quickComments.terminalPromptTitle', 'Prompt with comments')}
          leading={{
            label: t('common.cancel', 'Cancel'),
            onPress: () => setVisible(false),
            disabled: busy
          }}
          trailing={{
            label: t('common.send', 'Send'),
            onPress: () => void submit(),
            busy,
            disabled: !canSend || !comments.length || slash || result === 'review'
          }}
        />
        <View style={styles.body}>
          <TextField
            value={draft}
            onChangeText={setDraft}
            placeholder={t('session.quickComments.terminalPromptPlaceholder', 'Write a prompt')}
            autoFocus
            multiline
            editable={!busy}
            style={fieldStyles.underHeader}
          />
          {help || error ? (
            <SettingsNote error={error !== null}>{help ?? error}</SettingsNote>
          ) : null}
        </View>
      </BottomDrawer>
    </>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  trigger: {
    minHeight: 44,
    alignSelf: 'flex-end',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg
  },
  triggerLabel: { ...type.buttonCompact, color: colors.accentBlue },
  body: { paddingBottom: spacing.md },
  disabled: { opacity: 0.5 },
  pressed: pressedStyle
}))
