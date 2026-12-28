import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties
} from 'react'
import { createPortal } from 'react-dom'
import { MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useQuickCommentsEnabled } from '@/components/quick-comments/use-quick-comments-enabled'
import { quickComments } from '#shared/quick-comments'
import { makePaneKey } from '#shared/workspace-layout/stable-pane-id'
import type { AgentStatusEntry } from '#shared/agent-status/contracts/agent-status-types'
import type { TerminalPaneGroups } from '../../controller/terminal-pane-groups'
import { TerminalQuickCommentsReview } from './TerminalQuickCommentsReview'
import { TerminalQuickCommentEditor, useTerminalCommentEditing } from './TerminalQuickCommentEditor'
import { useTerminalQuickCommentPaste } from './use-terminal-quick-comment-paste'
import { resolveTerminalCommentSession } from './terminal-quick-comment-delivery'

export function TerminalQuickCommentsPortals({
  tabSurface,
  expansion,
  paneHost,
  search,
  chat,
  paneMenu,
  activeView,
  appearance
}: Pick<
  TerminalPaneGroups,
  | 'tabSurface'
  | 'expansion'
  | 'paneHost'
  | 'search'
  | 'chat'
  | 'paneMenu'
  | 'activeView'
  | 'appearance'
>): React.JSX.Element | null {
  const enabled = useQuickCommentsEnabled()
  const { tabId, worktreeId, isRendererVisible } = tabSurface
  if (!enabled) {
    return null
  }
  return (
    <>
      {activeView.managedPanes.map((pane) => (
        <TerminalQuickCommentsGate
          key={pane.leafId}
          pane={pane}
          tabId={tabId}
          worktreeId={worktreeId}
          show={
            isRendererVisible &&
            appearance.terminalContentVisible &&
            !(chat.effectiveChatViewMode && chat.chatLeafId === pane.leafId) &&
            (expansion.expandedPaneId === null || expansion.expandedPaneId === pane.id)
          }
          capture={!search.searchOpen && !paneMenu.contextMenu.open}
          getPtyId={() => paneHost.paneTransportsRef.current.get(pane.id)?.getPtyId() ?? null}
        />
      ))}
    </>
  )
}

type PaneProps = {
  pane: ManagedPane
  worktreeId: string
  tabId: string
  show: boolean
  capture: boolean
  getPtyId: () => string | null
}

function TerminalQuickCommentsGate(props: PaneProps): React.JSX.Element | null {
  const { pane, tabId, worktreeId } = props
  const paneKey = makePaneKey(tabId, pane.leafId)
  const status = useAppStoreKey('agentStatusByPaneKey', (rows) => rows.get(paneKey))
  const inShell = useAppStoreKey(
    'paneForegroundAgentByPaneKey',
    (rows) => rows[paneKey]?.shellForeground === true
  )
  const [resolved, setResolved] = useState<{ paneKey: string; sessionId: string } | null>(null)
  const needsSession = !inShell && props.show && !!status && !status.orcaSessionId
  useEffect(() => {
    if (!needsSession) {
      setResolved(null)
      return
    }
    let active = true
    void resolveTerminalCommentSession(worktreeId, paneKey).then((sessionId) => {
      if (active) {
        setResolved(sessionId ? { paneKey, sessionId } : null)
      }
    })
    return () => {
      active = false
    }
  }, [needsSession, worktreeId, paneKey, status?.providerSession?.id])
  const sessionId =
    status?.orcaSessionId ?? (resolved?.paneKey === paneKey ? resolved.sessionId : null)
  // A restored agent can collect drafts before it is safe to paste.
  if (inShell || !status || !sessionId) {
    return null
  }
  const scope = `terminal:${JSON.stringify([worktreeId, pane.leafId, sessionId])}`
  return createPortal(
    <TerminalQuickComments
      key={scope}
      {...props}
      scope={scope}
      sessionId={sessionId}
      status={status}
    />,
    pane.container,
    scope
  )
}

function TerminalQuickComments({
  pane,
  tabId,
  worktreeId,
  scope,
  sessionId,
  status,
  show,
  capture,
  getPtyId
}: PaneProps & {
  scope: string
  sessionId: string
  status: AgentStatusEntry
}): React.JSX.Element | null {
  const readComments = useCallback(() => quickComments.list(scope), [scope])
  const comments = useSyncExternalStore(quickComments.subscribe, readComments, readComments)
  const [showReview, setShowReview] = useState(false)
  const keepTerminalFocus = useRef(false)
  const editing = useTerminalCommentEditing({
    pane,
    scope,
    show,
    capture: capture && !showReview,
    closeReview: () => setShowReview(false)
  })
  const { waitingForHistory, ...delivery } = useTerminalQuickCommentPaste({
    pane,
    tabId,
    worktreeId,
    scope,
    sessionId,
    status,
    show,
    getPtyId,
    onAcknowledged: editing.pruneAnchors,
    onPasted: () => {
      keepTerminalFocus.current = true
      setShowReview(false)
      pane.terminal.focus()
    }
  })
  if (!show) {
    return null
  }
  const { editor, editorField, positions, activePosition } = editing
  const anchoredStyle = (position: { x: number; y: number }): CSSProperties => ({
    left: Math.max(8, Math.min(position.x, pane.container.clientWidth - 288)),
    top: Math.max(8, Math.min(position.y, pane.container.clientHeight - 162))
  })
  return (
    <>
      {comments.map((comment) => {
        const position = positions.get(comment.id)
        if (!position || editor?.id === comment.id) {
          return null
        }
        return (
          <Button
            key={comment.id}
            type="button"
            variant="outline"
            size="sm"
            className="absolute z-20 max-w-48 justify-start"
            style={anchoredStyle(position)}
            title={comment.body}
            onClick={() => editing.editComment(comment.id)}
          >
            <MessageSquare />
            <span className="truncate">{comment.body}</span>
          </Button>
        )
      })}
      {editor ? (
        <TerminalQuickCommentEditor
          editor={editor}
          field={editorField}
          style={activePosition ? anchoredStyle(activePosition) : undefined}
          onChange={editing.updateBody}
          onClose={editing.closeEditor}
          onCancel={editing.cancelEditor}
        />
      ) : null}
      {comments.length || waitingForHistory ? (
        <TerminalQuickCommentsReview
          open={showReview}
          setOpen={setShowReview}
          comments={comments}
          onEdit={editing.editComment}
          onRemove={editing.removeComment}
          pending={waitingForHistory}
          shouldKeepFocus={() => {
            const keepFocus = keepTerminalFocus.current || editing.isEditing() || !show
            keepTerminalFocus.current = false
            return keepFocus
          }}
          {...delivery}
        />
      ) : null}
    </>
  )
}
