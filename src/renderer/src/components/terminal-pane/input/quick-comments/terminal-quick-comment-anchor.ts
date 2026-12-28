import { useEffect, useEffectEvent } from 'react'
import type { IMarker, Terminal } from '@xterm/xterm'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { getTerminalBufferPositionForMouseEvent } from '../pointer/terminal-mouse-buffer-position'
import { readTerminalClipboardSelection } from '../../clipboard/terminal-clipboard-selection-text'

export type TerminalCommentAnchor = {
  buffer: 'normal' | 'alternate'
  marker?: IMarker
  row: number
  endRow: number
  col: number
  endCol: number
  line: string
}

type Cell = { x: number; y: number }
type Range = { start: Cell; end: Cell }

function readTerminalCommentAnchor(terminal: Terminal, range: Range): TerminalCommentAnchor | null {
  const buffer = terminal.buffer.active
  const row = range.start.y
  const line = buffer.getLine(row)?.translateToString(true)
  if (line === undefined) {
    return null
  }
  const marker =
    buffer.type === 'normal'
      ? terminal.registerMarker(row - (buffer.baseY + buffer.cursorY))
      : undefined
  return {
    buffer: buffer.type,
    marker,
    row,
    endRow: range.end.y,
    col: range.start.x,
    endCol: range.start.y === range.end.y ? range.end.x : terminal.cols,
    line
  }
}

const MAX_QUOTE_LENGTH = 16_000

// Mouse-reporting TUIs can paint and copy their own drag without an xterm selection.
function trackedDrag(terminal: Terminal, origin: Cell, event: MouseEvent): Range | null {
  const end = getTerminalBufferPositionForMouseEvent(terminal, event)
  if (!end || (origin.y === end.y && origin.x === end.x)) {
    return null
  }
  const forward = origin.y < end.y || (origin.y === end.y && origin.x < end.x)
  const [first, last] = forward ? [origin, end] : [end, origin]
  return { start: { x: first.x - 1, y: first.y - 1 }, end: { x: last.x, y: last.y - 1 } }
}

function readDragText(terminal: Terminal, { start, end }: Range): string {
  const buffer = terminal.buffer.active
  let text = ''
  for (let row = start.y; row <= end.y; row++) {
    const line = buffer.getLine(row)
    if (!line) {
      return ''
    }
    if (row > start.y && !line.isWrapped) {
      text += '\n'
    }
    text += line.translateToString(
      true,
      row === start.y ? start.x : 0,
      row === end.y ? end.x : terminal.cols
    )
  }
  return text.trim()
}

function listenForTerminalCommentSelection(
  element: HTMLElement,
  terminal: Terminal,
  container: HTMLElement,
  comment: (quote: string, anchor: TerminalCommentAnchor) => void
): () => void {
  const owner = element.ownerDocument.defaultView
  if (!owner) {
    return () => {}
  }
  let timeout: number | undefined
  let pending: TerminalCommentAnchor | undefined
  let pressed = false
  let releasedAt = -Infinity
  let clicks = 0
  let trackedStart: Cell | null = null

  const cancel = (): void => {
    pressed = false
    releasedAt = -Infinity
    owner.clearTimeout(timeout)
    pending?.marker?.dispose()
    pending = undefined
  }
  const begin = (event: MouseEvent): void => {
    cancel()
    pressed = event.button === 0 && event.target instanceof Node && element.contains(event.target)
    clicks = event.detail
    trackedStart =
      pressed && terminal.modes.mouseTrackingMode !== 'none'
        ? getTerminalBufferPositionForMouseEvent(terminal, event)
        : null
  }
  const offer = (event?: MouseEvent): void => {
    if (pending) {
      return
    }
    const native = terminal.getSelectionPosition()
    const selection =
      native ?? (trackedStart && event ? trackedDrag(terminal, trackedStart, event) : null)
    if (!selection || (selection.end.y - selection.start.y) * terminal.cols > MAX_QUOTE_LENGTH) {
      return
    }
    const quote = native
      ? readTerminalClipboardSelection(terminal).trim()
      : readDragText(terminal, selection)
    const anchor =
      quote && quote.length <= MAX_QUOTE_LENGTH && readTerminalCommentAnchor(terminal, selection)
    if (!anchor) {
      return
    }
    pending = anchor
    timeout = owner.setTimeout(
      () => {
        pending = undefined
        if (container.isConnected) {
          comment(quote, anchor)
        } else {
          anchor.marker?.dispose()
        }
      },
      clicks > 1 ? 500 : 0
    )
  }
  const end = (event: MouseEvent): void => {
    if (pressed && event.button === 0) {
      pressed = false
      releasedAt = owner.performance.now()
      offer(event)
    }
  }
  // xterm publishes final drag selections here, even when the TUI consumes mouseup.
  const selection = terminal.onSelectionChange(() => {
    if (
      owner.performance.now() - releasedAt < 500 &&
      terminal.hasSelection() &&
      element.contains(element.ownerDocument.activeElement)
    ) {
      offer()
    }
  })
  owner.addEventListener('mousedown', begin, true)
  owner.addEventListener('pointercancel', cancel, true)
  owner.addEventListener('pointerup', end, true)
  owner.addEventListener('mouseup', end, true)
  return () => {
    cancel()
    selection.dispose()
    owner.removeEventListener('mousedown', begin, true)
    owner.removeEventListener('pointercancel', cancel, true)
    owner.removeEventListener('pointerup', end, true)
    owner.removeEventListener('mouseup', end, true)
  }
}

export function useTerminalCommentSelection(
  { terminal, container }: ManagedPane,
  enabled: boolean,
  onSelection: (quote: string, anchor: TerminalCommentAnchor) => void
): void {
  const comment = useEffectEvent(onSelection)
  useEffect(() => {
    const element = terminal.element
    if (!enabled || !element) {
      return
    }
    return listenForTerminalCommentSelection(element, terminal, container, (quote, anchor) =>
      comment(quote, anchor)
    )
  }, [terminal, container, enabled])
}
