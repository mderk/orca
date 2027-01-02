import { useEffect } from 'react'
import { startCommentLibrary } from './comment-library'
import {
  isLivePlugin,
  usePluginListDerived
} from '@/store/plugins/catalog/plugin-contribution-catalog'
import type { PluginHostListEntry } from '#shared/plugins/plugin-list-entry'

function hasQuickComments(plugins: readonly PluginHostListEntry[]): boolean {
  return plugins.some((plugin) => plugin.quickComments === true && isLivePlugin(plugin))
}

export function useQuickCommentsEnabled(): boolean {
  const enabled = usePluginListDerived(hasQuickComments)
  useEffect(() => {
    if (enabled) {
      startCommentLibrary()
    }
  }, [enabled])
  return enabled
}
