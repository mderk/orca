export function mobileChatQuickCommentScope(
  draftKey: string | null,
  sessionId: string | null
): string | null {
  return draftKey && sessionId ? `chat:${draftKey}\0${sessionId}` : null
}
