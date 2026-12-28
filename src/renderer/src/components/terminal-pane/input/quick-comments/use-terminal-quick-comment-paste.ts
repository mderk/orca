import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { readTerminalComposerDraft } from '../../chat/terminal-composer-draft-read'
import { subscribeToTerminalUserInput } from '../terminal-user-input-signal'
import { hasPendingTerminalImeComposition } from '../ime/terminal-ime-composition-route'
import { quickComments } from '#shared/quick-comments'
import { makePaneKey } from '#shared/workspace-layout/stable-pane-id'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { useAppStore } from '@/store/index'
import {
  pasteQuickCommentsToTerminal,
  verifyTerminalCommentDelivery,
  type TerminalCommentDelivery
} from './terminal-quick-comment-delivery'

type PendingPaste = {
  delivery: TerminalCommentDelivery
  submitted: boolean
  acknowledge: () => void
  updatedAt: number
}

const pendingPastes = new Map<string, PendingPaste>()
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
  hasComments: boolean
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
  hasComments,
  show,
  getPtyId,
  onAcknowledged,
  onPasted
}: TerminalCommentPasteOptions) {
  const t = useTranslate()
  const [prompt, setPrompt] = useState('')
  const [pasting, setPasting] = useState(false)
  const [pending, setPending] = useState<PendingPaste | null>(
    () => pendingPastes.get(scope) ?? null
  )
  const [pasteStatus, setPasteStatus] = useState<'pasted' | 'refused' | 'unknown' | null>(null)
  const visibleRef = useRef(show)
  useLayoutEffect(() => {
    visibleRef.current = show
    return () => {
      visibleRef.current = false
    }
  }, [show])

  const checkDelivery = useCallback(
    async (receipt: PendingPaste): Promise<void> => {
      if (
        (await verifyTerminalCommentDelivery(receipt.delivery)) &&
        pendingPastes.get(scope) === receipt
      ) {
        receipt.acknowledge()
        onAcknowledged()
        pendingPastes.delete(scope)
        setPending(null)
        setPasteStatus(null)
        setPrompt('')
      }
    },
    [onAcknowledged, scope]
  )
  const updatedAt = status?.updatedAt ?? 0
  useEffect(() => {
    if (!pending || updatedAt <= pending.updatedAt) {
      return
    }
    const timer = window.setTimeout(() => void checkDelivery(pending).catch(() => {}), 600)
    return () => window.clearTimeout(timer)
  }, [pending, updatedAt, checkDelivery])

  const paste = async (submit: boolean): Promise<void> => {
    const ptyId = getPtyId()
    if (
      !sessionId ||
      !status ||
      !ptyId ||
      prompt.trimStart().startsWith('/') ||
      pasteAttempts.has(scope) ||
      pendingPastes.has(scope)
    ) {
      return
    }
    const draft = readTerminalComposerDraft(pane.terminal)
    if (draft === null || (submit && draft !== '')) {
      setPasteStatus(null)
      toast.info(
        t(
          'components.terminal.quickComments.promptRequired',
          'Return to the agent’s empty prompt and press Enter. Your comments are saved.'
        )
      )
      return
    }
    const prepared = quickComments.prepare(scope, prompt)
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
        visibleRef.current &&
        pane.container.isConnected &&
        getPtyId() === ptyId &&
        pane.terminal.modes.bracketedPasteMode &&
        !!current &&
        (current.orcaSessionId === sessionId || (!current.orcaSessionId && current === status)) &&
        !current.restoredUnconfirmed &&
        current.state === 'done' &&
        !state.paneForegroundAgentByPaneKey[paneKey]?.shellForeground
      )
    }
    await runPasteAttempt(
      scope,
      async () => {
        const result = await pasteQuickCommentsToTerminal(
          {
            worktreeId,
            tabId,
            leafId: pane.leafId,
            ptyId,
            sessionId,
            getCurrent,
            submit,
            empty: () => readTerminalComposerDraft(pane.terminal) === ''
          },
          prepared.text,
          (delivery) => {
            const receipt = delivery
              ? {
                  delivery,
                  submitted: submit,
                  acknowledge: prepared.acknowledge,
                  updatedAt: status.updatedAt
                }
              : null
            if (receipt) {
              pendingPastes.set(scope, receipt)
            } else {
              pendingPastes.delete(scope)
            }
            setPending(receipt)
          }
        )
        setPasteStatus(result)
        if (result === 'refused' && submit) {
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
    scope,
    show && hasComments && !!sessionId && status?.state === 'done' && !status.restoredUnconfirmed,
    !!pending || !!prompt.trim(),
    () => void paste(true)
  )

  const copy = async (): Promise<void> => {
    try {
      await window.api.ui.writeTerminalClipboardText(quickComments.prepare(scope, prompt).text)
      toast.success(t('components.terminal.quickComments.copied', 'Comments copied'))
    } catch {
      toast.error(t('components.terminalPane.draftCopyFailed', "Couldn't copy the draft"))
    }
  }

  const releasePendingPaste = (): void => {
    if (pendingPastes.get(scope) === pending) {
      pendingPastes.delete(scope)
    }
    setPending(null)
    setPasteStatus(null)
  }

  return {
    prompt,
    setPrompt,
    pasting,
    submitted: pending?.submitted === true,
    waitingForHistory: pending !== null,
    pasteStatus,
    onCheck: () => (pending ? checkDelivery(pending) : Promise.resolve()),
    canPaste: !!sessionId && !!status && !status.restoredUnconfirmed,
    onPaste: () => void paste(false),
    onSubmit: () => void paste(true),
    onCopy: () => void copy(),
    onReset: releasePendingPaste
  }
}

function useTerminalCommentEnter(
  pane: ManagedPane,
  scope: string,
  enabled: boolean,
  blocked: boolean,
  submit: () => void
): void {
  const onEnter = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.key !== 'Enter' ||
      event.defaultPrevented ||
      event.isComposing ||
      event.metaKey ||
      event.altKey ||
      event.ctrlKey ||
      event.shiftKey ||
      hasPendingTerminalImeComposition(pane.terminal.element) ||
      event.target !== pane.terminal.textarea ||
      !pane.terminal.modes.bracketedPasteMode
    ) {
      return
    }
    if (pasteAttempts.has(scope)) {
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    if (blocked || readTerminalComposerDraft(pane.terminal) !== '') {
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
    if (!event.repeat) {
      submit()
    }
  })
  useEffect(() => {
    if (!enabled) {
      return
    }
    const container = pane.container
    const handle = (event: KeyboardEvent): void => onEnter(event)
    container.addEventListener('keydown', handle, true)
    return () => container.removeEventListener('keydown', handle, true)
  }, [enabled, pane])
}
