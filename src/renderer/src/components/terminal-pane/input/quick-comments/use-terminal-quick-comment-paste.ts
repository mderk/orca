import { useLayoutEffect, useRef, useState } from 'react'
import {
  isTerminalHoverOrWheelReportOnly,
  isUntypedTerminalInput
} from '#shared/terminal/input/terminal-untyped-input'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import {
  readCommentPrompt,
  restoreCodexPrompt,
  useTerminalCommentEnter
} from './use-terminal-comment-enter'
import { subscribeToTerminalInputData } from '../terminal-user-input-signal'
import { quickComments, type QuickComment } from '#shared/quick-comments'
import { makePaneKey } from '#shared/workspace-layout/stable-pane-id'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { useAppStore } from '@/store/index'
import {
  pasteTerminalComment,
  type TerminalCommentTarget,
  type TerminalCommentResult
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
  status:
    | { updatedAt: number; state: string; restoredUnconfirmed?: boolean; agentType?: string }
    | undefined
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
  const [pasteStatus, setPasteStatus] = useState<TerminalCommentResult['status'] | null>(null)
  const visibleRef = useRef(show)
  useLayoutEffect(() => {
    visibleRef.current = show
    return () => {
      visibleRef.current = false
    }
  }, [show])

  const quoteRefused = () =>
    toast.info(
      t(
        'components.terminal.quickComments.quoteRefused',
        'Could not insert the quote. Make sure the agent is ready and the cursor is at the end of the prompt.'
      )
    )
  const withPrompt = async (
    kind: 'quote' | 'submit',
    stillQueued: (() => boolean) | undefined,
    paste: (target: TerminalCommentTarget, canRefocus: () => boolean) => Promise<void>
  ): Promise<void> => {
    const ptyId = getPtyId()
    if (pasteAttempts.has(scope)) {
      return
    }
    if (!sessionId || !status || !ptyId) {
      if (kind === 'quote') {
        quoteRefused()
      }
      return
    }
    const paneKey = makePaneKey(tabId, pane.leafId)
    setPasting(true)
    let interrupted = false
    const canRefocus = () => visibleRef.current && !interrupted
    const getCurrent = (): boolean => {
      const state = useAppStore.getState()
      const current = state.agentStatusByPaneKey.get(paneKey)
      return (
        canRefocus() &&
        (stillQueued?.() ?? true) &&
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
    if (kind === 'quote' && !getCurrent()) {
      setPasting(false)
      quoteRefused()
      return
    }
    const restored =
      kind === 'quote' && status.agentType === 'codex' ? restoreCodexPrompt(pane.terminal) : null
    const input = subscribeToTerminalInputData(pane.terminal, (data, user) => {
      if (
        (user || !input.hasUserInputSignal) &&
        !isUntypedTerminalInput(data) &&
        !isTerminalHoverOrWheelReportOnly(data)
      ) {
        interrupted = true
      }
    })
    await runPasteAttempt(
      scope,
      async () => {
        const ready = restored ? await restored : true
        if (stillQueued && !stillQueued()) {
          return
        }
        const draft = ready && readCommentPrompt(pane.terminal)
        if (!draft || !draft.atEnd) {
          if (kind === 'quote') {
            quoteRefused()
          } else {
            toast.info(
              t(
                'components.terminal.quickComments.promptRequired',
                'Return to the agent, move the cursor to the end of the prompt and press Enter. Your comments are saved.'
              )
            )
          }
          return
        }
        await paste(
          {
            worktreeId,
            tabId,
            leafId: pane.leafId,
            ptyId,
            sessionId,
            getCurrent,
            draft: draft.text,
            unchanged: () => {
              const current = readCommentPrompt(pane.terminal)
              return !!current?.atEnd && current.text === draft.text
            }
          },
          canRefocus
        )
      },
      () => {
        input.dispose()
        setPasting(false)
      }
    )
  }

  const insertQuote = (text: string, isCurrent: () => boolean, onInserted: () => void) =>
    withPrompt('quote', isCurrent, async (target, canRefocus) => {
      const result = await pasteTerminalComment(target, { kind: 'quote', text })
      if (!canRefocus() || !isCurrent()) {
        return
      }
      if (result.status === 'pasted') {
        onInserted()
      } else if (result.status === 'incomplete') {
        toast.info(
          t(
            'components.terminal.quickComments.unknown',
            'Check the terminal. The paste may have completed.'
          )
        )
      } else {
        quoteRefused()
      }
    })

  const submit = async (stillQueued?: () => boolean): Promise<void> => {
    if (prompt.trimStart().startsWith('/') || !receipts.fresh.length) {
      return
    }
    const prepared = quickComments.prepare(scope, prompt, receipts.pending)
    if (!prepared.text.trim()) {
      return
    }
    setPasteStatus(null)
    await withPrompt('submit', stillQueued, async (target, canRefocus) => {
      const result = await pasteTerminalComment(target, {
        kind: 'submit',
        text: prepared.text,
        comments: quickComments.prepare(scope, '', receipts.pending).text
      })
      if (result.status === 'pasted') {
        return
      }
      if ('delivery' in result) {
        prepared.pending(true)
        receipts.track({
          delivery: result.delivery,
          items: receipts.fresh,
          reset: () => prepared.pending(false),
          acknowledge: prepared.acknowledge
        })
        if (result.status === 'submitted') {
          setPrompt('')
        }
      }
      setPasteStatus(result.status)
      if (result.status === 'refused') {
        toast.error(
          t(
            'components.terminal.quickComments.refused',
            'Could not verify an active agent input. Comments were kept.'
          )
        )
      }
      if (result.status === 'incomplete') {
        toast.info(
          t(
            'components.terminal.quickComments.unknown',
            'Check the terminal. The paste may have completed.'
          )
        )
      }
      if (result.status === 'submitted' && canRefocus()) {
        onPasted()
      }
    })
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
    submit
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
    insertQuote,
    prompt,
    setPrompt,
    pasting,
    pendingItems: receipts.pending,
    waitingForHistory: receipts.pending.size > 0 && !receipts.fresh.length,
    pasteStatus,
    onCheck: receipts.check,
    canPaste: !!sessionId && !!status && !status.restoredUnconfirmed,
    onSubmit: () => void submit(),
    onCopy: () => void copy(),
    onReset: () => {
      receipts.reset()
      setPasteStatus(null)
    }
  }
}
