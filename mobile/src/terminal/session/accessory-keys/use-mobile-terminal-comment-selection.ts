import { useCallback, useRef, useState, type RefObject } from 'react'
import type { MobileSessionGroups } from '../../../session/mobile-session-groups'
import { useWorkspaceExecutionHost } from '../../../navigation/workspace-execution-host'
import { quickCommentsEnabled } from '../../../../../src/shared/quick-comments-mobile'
import { stripTerminalSelectionGutter } from '../../../../../src/shared/terminal/output/terminal-selection-gutter'

export function useMobileTerminalCommentSelection(
  scope: Pick<
    MobileSessionGroups,
    'route' | 'tabState' | 'selection' | 'terminalState' | 'streams'
  >,
  trimsGutterRef: RefObject<boolean>
) {
  const { hostId, worktreeId } = scope.route
  const executionHost = useWorkspaceExecutionHost()
  const { activeHandle } = scope.tabState
  const { activeHandleRef, activeSessionTabTypeRef } = scope.selection
  const { setSelectModeActive } = scope.terminalState
  const { terminalRefs } = scope.streams
  const terminalCommentScope =
    !quickCommentsEnabled || !activeHandle
      ? null
      : 'terminal:' + JSON.stringify([hostId, executionHost ?? null, worktreeId, activeHandle])
  const [quoteRequest, setQuoteRequest] = useState<{
    scope: string
    quote: string
    token: number
  } | null>(null)
  const quoteToken = useRef(0)

  const handleSelectionComment = useCallback(
    (handle: string, text: string) => {
      if (
        !terminalCommentScope ||
        handle !== activeHandle ||
        handle !== activeHandleRef.current ||
        activeSessionTabTypeRef.current !== 'terminal'
      ) {
        return
      }
      const quote = trimsGutterRef.current ? stripTerminalSelectionGutter(text) : text
      if (!quote.trim()) {
        return
      }
      terminalRefs.current.get(handle)?.cancelSelect()
      setSelectModeActive(false)
      setQuoteRequest({ scope: terminalCommentScope, quote, token: ++quoteToken.current })
    },
    [
      activeHandle,
      activeHandleRef,
      activeSessionTabTypeRef,
      setSelectModeActive,
      terminalCommentScope,
      terminalRefs,
      trimsGutterRef
    ]
  )

  const dismissQuoteRequest = useCallback(() => setQuoteRequest(null), [])

  return {
    handleSelectionComment: quickCommentsEnabled ? handleSelectionComment : undefined,
    terminalCommentScope,
    quoteRequest: quoteRequest?.scope === terminalCommentScope ? quoteRequest : null,
    dismissQuoteRequest
  }
}
