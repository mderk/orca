import { useEffect, useEffectEvent, useState } from 'react'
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
  cols: number
  line: string
}

type Point = { x: number; top: number; bottom: number; height: number }

function samePositions(left: Map<string, Point>, right: Map<string, Point>): boolean {
  return (
    left.size === right.size &&
    [...left].every(([id, point]) => {
      const match = right.get(id)
      return (
        match &&
        match.x === point.x &&
        match.top === point.top &&
        match.bottom === point.bottom &&
        match.height === point.height
      )
    })
  )
}

export function useTerminalCommentPositions(
  { terminal, container }: ManagedPane,
  anchors: ReadonlyMap<string, TerminalCommentAnchor>,
  visible: boolean
): ReadonlyMap<string, Point> {
  const [positions, setPositions] = useState<Map<string, Point>>(() => new Map())

  useEffect(() => {
    if (!visible || !anchors.size) {
      return
    }

    let frame: number | undefined
    const refresh = (): void => {
      frame = undefined
      const screen = terminal.element?.querySelector('.xterm-screen')?.getBoundingClientRect()
      const next = new Map<string, Point>()
      if (screen && screen.width > 0 && screen.height > 0) {
        const bounds = container.getBoundingClientRect()
        const buffer = terminal.buffer.active
        for (const [id, anchor] of anchors) {
          const row = anchor.marker?.line ?? anchor.row
          const visibleRow = row - buffer.viewportY
          if (
            anchor.buffer !== buffer.type ||
            anchor.cols !== terminal.cols ||
            visibleRow < 0 ||
            visibleRow >= terminal.rows ||
            buffer.getLine(row)?.translateToString(true) !== anchor.line
          ) {
            continue
          }
          const height = screen.height / terminal.rows
          const top = screen.top - bounds.top + visibleRow * height
          next.set(id, {
            x: Math.round(screen.left - bounds.left + (anchor.col * screen.width) / terminal.cols),
            top: Math.round(top),
            bottom: Math.round(top + (anchor.endRow - anchor.row + 1) * height),
            height
          })
        }
      }
      setPositions((previous) => (samePositions(previous, next) ? previous : next))
    }
    const queueRefresh = (): void => {
      if (frame === undefined) {
        frame = window.requestAnimationFrame(refresh)
      }
    }
    const events = [
      terminal.onScroll(queueRefresh),
      terminal.onRender(queueRefresh),
      terminal.onResize(queueRefresh),
      terminal.buffer.onBufferChange(queueRefresh)
    ]
    const resize = new ResizeObserver(queueRefresh)
    resize.observe(container)
    queueRefresh()
    return () => {
      if (frame !== undefined) {
        window.cancelAnimationFrame(frame)
      }
      for (const event of events) {
        event.dispose()
      }
      resize.disconnect()
    }
  }, [terminal, container, anchors, visible])
  return positions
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
    cols: terminal.cols,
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
