import { useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { readCommentPrompt, useTerminalCommentEnter } from './use-terminal-comment-enter'
import { subscribeToTerminalUserInput } from '../terminal-user-input-signal'
import { quickComments, type QuickComment } from '#shared/quick-comments'
import { makePaneKey } from '#shared/workspace-layout/stable-pane-id'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { useAppStore } from '@/store/index'
import {
  pasteQuickCommentsToTerminal,
  type TerminalCommentDelivery
} from './terminal-quick-comment-delivery'

import { useTerminalCommentReceipts } from './use-terminal-comment-receipts'

const pasteAttempts = new Set<string>()

async function runPasteAttempt(
  scope: string,
  paste: () => Promise<void>,
  onSettled: () => void
): Promise<void> {
  pasteAttempts.add(scope)
  try {
    await paste()
  } finally {
    pasteAttempts.delete(scope)
    onSettled()
  }
}

type TerminalCommentPasteOptions = {
  pane: ManagedPane
  tabId: string
  worktreeId: string
  scope: string
  sessionId: string | null
  comments: readonly QuickComment[]
  editorOpen: boolean
  status: { updatedAt: number; state: string; restoredUnconfirmed?: boolean } | undefined
  show: boolean
  getPtyId: () => string | null
  onAcknowledged: () => void
  onPasted: () => void
}

export function useTerminalQuickCommentPaste({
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
  onAcknowledged,
  onPasted
}: TerminalCommentPasteOptions) {
  const t = useTranslate()
  const [prompt, setPrompt] = useState('')
  const [pasting, setPasting] = useState(false)
  const receipts = useTerminalCommentReceipts(
    scope,
    comments,
    status?.updatedAt ?? 0,
    onAcknowledged
  )
  const [pasteStatus, setPasteStatus] = useState<'pasted' | 'refused' | 'unknown' | null>(null)
  const visibleRef = useRef(show)
  useLayoutEffect(() => {
    visibleRef.current = show
    return () => {
      visibleRef.current = false
    }
  }, [show])

  const paste = async (
    shouldSubmit?: () => boolean,
    stillQueued?: () => boolean
  ): Promise<void> => {
    const ptyId = getPtyId()
    if (
      !sessionId ||
      !status ||
      !ptyId ||
      prompt.trimStart().startsWith('/') ||
      pasteAttempts.has(scope) ||
      !receipts.fresh.length
    ) {
      return
    }
    const draft = readCommentPrompt(pane.terminal)
    if (!draft?.atEnd) {
      setPasteStatus(null)
      toast.info(
        t(
          'components.terminal.quickComments.promptRequired',
          'Return to the agent, move the cursor to the end of the prompt and press Enter. Your comments are saved.'
        )
      )
      return
    }
    const prepared = quickComments.prepare(scope, prompt, receipts.pending)
    if (!prepared.text.trim()) {
      return
    }
    const paneKey = makePaneKey(tabId, pane.leafId)
    setPasting(true)
    setPasteStatus(null)
    let interrupted = false
    const interrupt = (): void => {
      interrupted = true
    }
    const input =
      subscribeToTerminalUserInput(pane.terminal, interrupt) ?? pane.terminal.onData(interrupt)
    const getCurrent = (): boolean => {
      const state = useAppStore.getState()
      const current = state.agentStatusByPaneKey.get(paneKey)
      return (
        !interrupted &&
        (stillQueued?.() ?? true) &&
        visibleRef.current &&
        pane.container.isConnected &&
        getPtyId() === ptyId &&
        pane.terminal.modes.bracketedPasteMode &&
        !!current &&
        (current.orcaSessionId === sessionId || (!current.orcaSessionId && current === status)) &&
        !current.restoredUnconfirmed &&
        (current.state === 'done' || current.state === 'working') &&
        !state.paneForegroundAgentByPaneKey[paneKey]?.shellForeground
      )
    }
    await runPasteAttempt(
      scope,
      async () => {
        let attempted: TerminalCommentDelivery | null = null
        const result = await pasteQuickCommentsToTerminal(
          {
            worktreeId,
            tabId,
            leafId: pane.leafId,
            ptyId,
            sessionId,
            getCurrent,
            shouldSubmit,
            draft: draft.text,
            unchanged: () => {
              const current = readCommentPrompt(pane.terminal)
              return !!current?.atEnd && current.text === draft.text
            }
          },
          prepared.text,
          (delivery) => {
            prepared.pending(delivery !== null)
            attempted = delivery
          }
        )
        if (attempted) {
          receipts.track({
            delivery: attempted,
            submitted: shouldSubmit?.() === true && result === 'pasted',
            items: receipts.fresh,
            reset: () => prepared.pending(false),
            acknowledge: prepared.acknowledge
          })
          if (result === 'pasted') {
            setPrompt('')
          }
        }
        setPasteStatus(result)
        if (result === 'refused' && shouldSubmit) {
          toast.error(
            t(
              'components.terminal.quickComments.refused',
              'Could not verify an active agent input. Comments were kept.'
            )
          )
        }
        if (result === 'pasted' && visibleRef.current && !interrupted) {
          onPasted()
        }
      },
      () => {
        input.dispose()
        setPasting(false)
      }
    )
  }

  useTerminalCommentEnter(
    pane,
    show &&
      comments.length > 0 &&
      !editorOpen &&
      !!sessionId &&
      (status?.state === 'done' || status?.state === 'working') &&
      !status.restoredUnconfirmed,
    () => pasteAttempts.has(scope),
    !receipts.fresh.length || prompt.trimStart().startsWith('/'),
    paste
  )

  const copy = async (): Promise<void> => {
    try {
      await window.api.ui.writeTerminalClipboardText(
        quickComments.prepare(scope, prompt, receipts.pending).text
      )
      toast.success(t('components.terminal.quickComments.copied', 'Comments copied'))
    } catch {
      toast.error(t('components.terminalPane.draftCopyFailed', "Couldn't copy the draft"))
    }
  }

  return {
    prompt,
    setPrompt,
    pasting,
    submitted: receipts.submitted,
    pendingItems: receipts.pending,
    waitingForHistory: receipts.pending.size > 0 && !receipts.fresh.length,
    pasteStatus,
    onCheck: receipts.check,
    canPaste: !!sessionId && !!status && !status.restoredUnconfirmed,
    onPaste: () => void paste(),
    onSubmit: () => void paste(() => true),
    onCopy: () => void copy(),
    onReset: () => {
      receipts.reset()
      setPasteStatus(null)
    }
  }
}
