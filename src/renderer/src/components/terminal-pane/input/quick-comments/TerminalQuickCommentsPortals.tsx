import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties
} from 'react'
import { createPortal } from 'react-dom'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useQuickCommentsEnabled } from '@/components/quick-comments/use-quick-comments-enabled'
import { useCommentLibrary } from '@/components/quick-comments/comment-library'
import { quickComments } from '#shared/quick-comments'
import { makePaneKey } from '#shared/workspace-layout/stable-pane-id'
import type { AgentStatusEntry } from '#shared/agent-status/contracts/agent-status-types'
import type { TerminalPaneGroups } from '../../controller/terminal-pane-groups'
import { TerminalQuickCommentsReview } from './TerminalQuickCommentsReview'
import { TerminalQuickCommentEditor, useTerminalCommentEditing } from './TerminalQuickCommentEditor'
import { useTerminalQuickCommentPaste } from './use-terminal-quick-comment-paste'
import { releaseCodexCommentSelection } from './use-terminal-comment-enter'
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
  const target = !inShell && status ? sessionId : null
  const scope = target
    ? `terminal:${JSON.stringify([worktreeId, null, target])}`
    : `selection:${JSON.stringify([worktreeId, null, tabId, pane.leafId, status?.providerSession?.id])}`
  return createPortal(
    <TerminalQuickComments
      key={scope}
      {...props}
      scope={scope}
      sessionId={target}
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
  sessionId: string | null
  status: AgentStatusEntry | undefined
}): React.JSX.Element | null {
  const readComments = useCallback(() => quickComments.list(scope), [scope])
  const comments = useSyncExternalStore(quickComments.subscribe, readComments, readComments)
  const library = useCommentLibrary(scope)
  const [showReview, setShowReview] = useState(false)
  if (showReview && !comments.length && !library.history.length) {
    setShowReview(false)
  }
  const keepTerminalFocus = useRef(false)
  const editing = useTerminalCommentEditing({
    pane,
    scope,
    show,
    capture,
    hasComments: comments.length > 0,
    closeReview: () => setShowReview(false)
  })
  const editorOpen =
    !!editing.editor || (showReview && (comments.length > 0 || library.history.length > 0))
  const { waitingForHistory, insertQuote, ...delivery } = useTerminalQuickCommentPaste({
    pane,
    tabId,
    worktreeId,
    scope,
    sessionId,
    status,
    comments,
    editorOpen,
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
  const editorStyle: CSSProperties | undefined = activePosition
    ? {
        left: Math.max(8, Math.min(activePosition.x, pane.container.clientWidth - 328)),
        ...(activePosition.bottom + 110 <= pane.container.clientHeight || activePosition.top < 110
          ? {
              top: Math.min(
                activePosition.bottom + 4,
                Math.max(8, pane.container.clientHeight - 108)
              )
            }
          : { bottom: pane.container.clientHeight - activePosition.top + 4 })
      }
    : undefined
  return (
    <>
      {editing.reveal ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute z-20 rounded-sm bg-theme-accent/30"
          style={{
            left: editing.reveal.x,
            top: editing.reveal.top,
            width: editing.reveal.width,
            height: editing.reveal.height
          }}
        />
      ) : null}
      {comments.map((comment) => {
        const position = positions.get(comment.id)
        if (!position || editor?.id === comment.id) {
          return null
        }
        return (
          <Fragment key={comment.id}>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute z-20 h-0.5 rounded-full bg-theme-accent"
              style={{
                left: position.x,
                width: position.width,
                top: position.top + position.height - 2
              }}
            />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="absolute left-0 z-20 w-2 justify-start"
                  style={{ top: position.top, height: position.height }}
                  aria-label={comment.body}
                  onClick={() => editing.editComment(comment.id)}
                >
                  <span className="h-full w-1 rounded-full bg-theme-accent" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right" className="max-w-64 break-words">
                {comment.body}
              </TooltipContent>
            </Tooltip>
          </Fragment>
        )
      })}
      {editor ? (
        <TerminalQuickCommentEditor
          editor={editor}
          field={editorField}
          style={editorStyle}
          onChange={editing.updateBody}
          pasting={delivery.pasting}
          onInsertQuote={
            delivery.canPaste && editor.anchor
              ? () => {
                  void insertQuote(editor.quote, editing.isCurrentEditor, () => {
                    pane.terminal.clearSelection()
                    editing.closeEditor(true)
                  })
                }
              : undefined
          }
          onBookmark={editing.bookmark}
          pinned={!!editor.id && library.pinned.has(editor.id)}
          onClose={(focusTerminal) => {
            if (focusTerminal && status?.agentType === 'codex' && sessionId && editor.body.trim()) {
              releaseCodexCommentSelection(pane.terminal)
            }
            editing.closeEditor(focusTerminal)
          }}
        />
      ) : null}
      {!editor && (comments.length || waitingForHistory || library.history.length) ? (
        <TerminalQuickCommentsReview
          scope={scope}
          library={library}
          onJump={editing.jump}
          onReuse={editing.reuse}
          open={showReview}
          setOpen={setShowReview}
          comments={comments}
          onEdit={editing.editComment}
          onRemove={(id) => {
            if (comments.length === 1) {
              setShowReview(false)
              pane.terminal.focus()
            }
            editing.removeComment(id)
          }}
          attachmentTop={waitingForHistory ? undefined : editing.attachmentTop}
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
