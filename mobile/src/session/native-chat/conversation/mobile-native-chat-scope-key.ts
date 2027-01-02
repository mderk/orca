// Scope composer drafts/chips by host, workspace and tab so switching cannot leak input into another terminal.
export function mobileNativeChatScopeKey(
  hostId: string,
  worktreeId: string,
  tabId: string | null
): string | null {
  return tabId ? `${hostId}\0${worktreeId}\0${tabId}` : null
}

export function claudeAgentDraftTab(tabId: string, sessionId: string, agentId: string): string {
  return `${tabId}:claude:${encodeURIComponent(sessionId)}:${agentId}`
}

export function claudeDraftParentTab(tabId: string): string | undefined {
  const marker = tabId.lastIndexOf(':claude:')
  return marker > 0 && /^[^:]+:[\w-]{1,64}$/.test(tabId.slice(marker + 8))
    ? tabId.slice(0, marker)
    : undefined
}
