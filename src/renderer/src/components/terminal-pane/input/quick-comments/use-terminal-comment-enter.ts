import { useEffect, useEffectEvent } from 'react'
import type { Terminal } from '@xterm/xterm'
import {
  detectTerminalComposerDraft,
  readTerminalComposerTypedText
} from '#shared/terminal/input/terminal-composer-draft'
import { readTerminalCursorLineContext } from '#shared/terminal/input/terminal-cursor-line-context'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { hasPendingTerminalImeComposition } from '../ime/terminal-ime-composition-route'

type QueuedEnter = (stillQueued: () => boolean) => Promise<void> | undefined
const dictationHandlers = new WeakMap<Terminal, QueuedEnter>()

export function submitDictatedComments(
  terminal: Terminal,
  stillQueued: () => boolean
): Promise<void> | undefined {
  return dictationHandlers.get(terminal)?.(stillQueued)
}

function codexSelectionActive(terminal: Terminal): boolean {
  const buffer = terminal.buffer.active
  if (buffer.type !== 'alternate' || terminal.modes.mouseTrackingMode === 'none') {
    return false
  }
  const footer = buffer.getLine(buffer.baseY + terminal.rows - 1)?.translateToString(true)
  return !!footer?.includes('enter copy & follow') && footer.includes('esc clear')
}

export function releaseCodexCommentSelection(terminal: Terminal): void {
  if (codexSelectionActive(terminal)) {
    // End returns to the composer without sending Escape, which can interrupt a running turn.
    terminal.input('\x1b[F', true)
  }
}

export function restoreCodexPrompt(terminal: Terminal): Promise<boolean> {
  releaseCodexCommentSelection(terminal)
  if (!codexSelectionActive(terminal)) {
    return Promise.resolve(true)
  }
  return new Promise((resolve) => {
    const finish = (ready: boolean): void => {
      subscription.dispose()
      window.clearTimeout(timer)
      resolve(ready)
    }
    const timer = window.setTimeout(() => finish(false), 2500)
    const subscription = terminal.onWriteParsed(() => {
      if (!codexSelectionActive(terminal)) {
        finish(true)
      }
    })
  })
}

export function readCommentPrompt(terminal: Terminal): { text: string; atEnd: boolean } | null {
  const context = readTerminalCursorLineContext(terminal, terminal.rows)
  const text = readTerminalComposerTypedText(context)
  if (text === null || !context || /^[!/]/.test(text) || context.rows.at(-1)?.startsWith('! ')) {
    return null
  }
  if (!text) {
    return { text, atEnd: true }
  }
  const draft = detectTerminalComposerDraft(context)
  return { text, atEnd: !!draft && draft.cursorRow === draft.endRow && !context.afterCursor.trim() }
}

export function useTerminalCommentEnter(
  pane: ManagedPane,
  enabled: boolean,
  inFlight: () => boolean,
  pending: boolean,
  submit: (stillQueued?: () => boolean) => Promise<void>
): void {
  const intercept = useEffectEvent((event?: KeyboardEvent, stillQueued?: () => boolean) => {
    const { terminal } = pane
    if (
      (event &&
        (event.key !== 'Enter' ||
          event.defaultPrevented ||
          event.isComposing ||
          event.metaKey ||
          event.altKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.target !== terminal.textarea)) ||
      hasPendingTerminalImeComposition(terminal.element) ||
      !terminal.modes.bracketedPasteMode
    ) {
      return undefined
    }
    const busy = inFlight()
    if (!busy && (pending || !readCommentPrompt(terminal))) {
      return undefined
    }
    event?.preventDefault()
    event?.stopImmediatePropagation()
    return busy || event?.repeat ? Promise.resolve() : submit(stillQueued)
  })
  useEffect(() => {
    if (!enabled) {
      return
    }
    const handle = (event: KeyboardEvent): void => {
      void intercept(event)
    }
    const dictate: QueuedEnter = (stillQueued) => intercept(undefined, stillQueued)
    const { container, terminal } = pane
    container.addEventListener('keydown', handle, true)
    dictationHandlers.set(terminal, dictate)
    return () => {
      container.removeEventListener('keydown', handle, true)
      if (dictationHandlers.get(terminal) === dictate) {
        dictationHandlers.delete(terminal)
      }
    }
  }, [enabled, pane])
}
