import { useEffect, useEffectEvent, useRef } from 'react'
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
  paste: (shouldSubmit: () => boolean, stillQueued?: () => boolean) => Promise<void>
): void {
  const submitRequested = useRef(false)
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
    const draft = busy || pending ? null : readCommentPrompt(terminal)
    if (!busy && !draft && !(pending && event?.repeat)) {
      return undefined
    }
    event?.preventDefault()
    event?.stopImmediatePropagation()
    if (event?.repeat) {
      return Promise.resolve()
    }
    if (busy) {
      // Remember a second physical Enter while the first is still pasting.
      if (event) {
        submitRequested.current = true
      }
      return Promise.resolve()
    }
    submitRequested.current = !!stillQueued || !!draft?.text.trim()
    return paste(() => submitRequested.current, stillQueued)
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
