import { useState } from 'react'
import { Pressable, Text } from 'react-native'
import { ChevronDown, Bot, MessagesSquare } from 'lucide-react-native'
import { ActionSheetModal } from '../../../components/sheets/ActionSheetModal'
import { spacing, type } from '../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../theme/themed-styles'
import { useMobileColors } from '../../../theme/use-mobile-color-scheme'
import { useMobileTranslation } from '../../../i18n/use-mobile-translation'
import type { useMobileClaudeTarget } from './use-mobile-claude-target'

export function MobileClaudeRecipient({
  picker
}: {
  picker: NonNullable<ReturnType<typeof useMobileClaudeTarget>>
}) {
  const [open, setOpen] = useState(false)
  const t = useMobileTranslation()
  const styles = useThemedStyles(sheet)
  const colors = useMobileColors()
  const { agents, current, target, agentId, loading, finished } = picker
  const main = t('chat.claudeRecipient.main', 'Main chat')
  const name = (id: string | null) => (id ? (agents.find((a) => a.id === id)?.name ?? id) : main)
  const listening = t('chat.claudeRecipient.active', 'In terminal')
  const historyOnly = t('chat.claudeRecipient.finished', 'Finished · History only')
  const warning = finished
    ? historyOnly
    : !current
      ? t('chat.claudeRecipient.unavailable', 'Cannot verify recipient. Tap to retry.')
      : current.agentId !== agentId
        ? t('chat.claudeRecipient.mismatch', 'Send paused. In terminal') +
          ' · ' +
          name(current.agentId)
        : t('chat.claudeRecipient.missing', 'History unavailable')
  const title = t('chat.claudeRecipient.title', 'Claude recipient')
  const label = loading ? t('chat.claudeRecipient.checking', 'Checking recipient…') : name(agentId)
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title + ' · ' + label + (target || loading ? '' : ' · ' + warning)}
        style={styles.row}
        onPress={() => setOpen(true)}
      >
        <Bot size={type.chatMeta.fontSize} color={colors.textSecondary} />
        <Text style={styles.label} numberOfLines={1}>
          {label}
        </Text>
        {!target && !loading ? (
          <Text style={styles.warning} numberOfLines={2}>
            {warning}
          </Text>
        ) : null}
        <ChevronDown size={type.chatMeta.fontSize} color={colors.textSecondary} />
      </Pressable>
      <ActionSheetModal
        visible={open}
        title={title}
        message={t(
          'chat.claudeRecipient.hint',
          'Choosing a live chat switches the Claude terminal. Finished agents open for reading only.'
        )}
        onClose={() => setOpen(false)}
        actions={[{ id: null, name: main, finished: false }, ...agents].map((a) => ({
          id: a.id ?? '__main__',
          label: a.name,
          icon: a.id ? Bot : MessagesSquare,
          checked: a.id === agentId,
          status: a.finished ? historyOnly : a.id === current?.agentId ? listening : undefined,
          onPress: () => picker.select(a.id)
        }))}
      />
    </>
  )
}

const sheet = themedStyleSheet((colors) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.bgPanel
  },
  label: { ...type.chatMeta, color: colors.textPrimary, flexShrink: 1 },
  warning: { ...type.meta, color: colors.statusAmberText, flexShrink: 1 }
}))
