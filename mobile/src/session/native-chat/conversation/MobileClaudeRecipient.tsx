import { Pressable, Text, View } from 'react-native'
import { Bot, ChevronDown } from 'lucide-react-native'
import { spacing, type } from '../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../theme/themed-styles'
import { useMobileColors } from '../../../theme/use-mobile-color-scheme'
import { useMobileTranslation } from '../../../i18n/use-mobile-translation'
import type { useMobileClaudeTarget } from './use-mobile-claude-target'

export function MobileClaudeRecipient({
  picker
}: {
  picker: NonNullable<ReturnType<typeof useMobileClaudeTarget>>
}): React.JSX.Element | null {
  const t = useMobileTranslation()
  const styles = useThemedStyles(sheet)
  const colors = useMobileColors()
  const { agents, current, agentId, loading, finished, target } = picker
  const main = t('chat.claudeRecipient.main', 'Main chat')
  const name = (id: string | null) => agents.find((a) => a.id === id)?.name ?? id ?? main
  const previewId =
    agentId ?? current?.agentId ?? agents.find((a) => !a.finished)?.id ?? agents[0]?.id
  if (!previewId && (target || loading)) {
    return null
  }
  const warning = finished
    ? t('chat.claudeRecipient.finished', 'Finished · History only')
    : !current
      ? t('chat.claudeRecipient.unavailable', 'Cannot verify recipient. Tap to retry.')
      : current.agentId !== agentId
        ? t('chat.claudeRecipient.mismatch', 'Send paused. In terminal') +
          ' · ' +
          name(current.agentId)
        : t('chat.claudeRecipient.missing', 'History unavailable')
  const label = agentId
    ? name(agentId)
    : t('chat.claudeRecipient.browse', 'Subagents ({{count}})', { count: agents.length })
  return (
    <View style={styles.row}>
      {previewId ? (
        <Pressable
          accessibilityRole="button"
          style={styles.browse}
          onPress={() => picker.drawer.open(previewId)}
        >
          <Bot size={type.chatMeta.fontSize} color={colors.textSecondary} />
          <Text style={styles.label} numberOfLines={1}>
            {label}
          </Text>
          <ChevronDown size={type.chatMeta.fontSize} color={colors.textSecondary} />
        </Pressable>
      ) : null}
      {!target ? (
        <Pressable
          accessibilityRole="button"
          disabled={finished || loading}
          style={styles.status}
          onPress={picker.retry}
        >
          <Text style={styles.warning} accessibilityLiveRegion="polite">
            {loading ? t('chat.claudeRecipient.checking', 'Checking recipient…') : warning}
          </Text>
        </Pressable>
      ) : null}
      {agentId || current?.agentId ? (
        <Pressable accessibilityRole="button" style={styles.action} onPress={picker.main}>
          <Text style={styles.label}>{main}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const sheet = themedStyleSheet((colors) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.bgPanel
  },
  browse: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
    minHeight: 44
  },
  status: { flex: 1, minHeight: 44, justifyContent: 'center' },
  action: { marginLeft: 'auto', minHeight: 44, justifyContent: 'center' },
  label: { ...type.chatMeta, color: colors.textPrimary, flexShrink: 1 },
  warning: { ...type.meta, color: colors.statusAmberText }
}))
