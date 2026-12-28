import {
  isLivePlugin,
  usePluginListDerived
} from '@/store/plugins/catalog/plugin-contribution-catalog'
import type { PluginHostListEntry } from '#shared/plugins/plugin-list-entry'

function hasQuickComments(plugins: readonly PluginHostListEntry[]): boolean {
  return plugins.some((plugin) => plugin.quickComments === true && isLivePlugin(plugin))
}

export function useQuickCommentsEnabled(): boolean {
  return usePluginListDerived(hasQuickComments)
}
