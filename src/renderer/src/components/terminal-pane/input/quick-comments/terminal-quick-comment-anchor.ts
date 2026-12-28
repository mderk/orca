import { useEffect, useEffectEvent, useState } from 'react'
import type { IMarker, Terminal } from '@xterm/xterm'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { readTerminalClipboardSelection } from '../../clipboard/terminal-clipboard-selection-text'

export type TerminalCommentAnchor = {
  buffer: 'normal' | 'alternate'
  marker?: IMarker
  row: number
  col: number
  cols: number
  line: string
}

type Point = { x: number; y: number }

function samePositions(left: Map<string, Point>, right: Map<string, Point>): boolean {
  return (
    left.size === right.size &&
    [...left].every(([id, point]) => {
      const match = right.get(id)
      return match && match.x === point.x && match.y === point.y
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
          next.set(id, {
            x: Math.round(screen.left - bounds.left + (anchor.col * screen.width) / terminal.cols),
            y: Math.round(
              screen.top - bounds.top + ((visibleRow + 1) * screen.height) / terminal.rows
            )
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

function readTerminalCommentAnchor(terminal: Terminal): TerminalCommentAnchor | null {
  const range = terminal.getSelectionPosition()
  if (!range) {
    return null
  }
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
  return { buffer: buffer.type, marker, row, col: range.start.x, cols: terminal.cols, line }
}

const MAX_QUOTE_LENGTH = 16_000

function listenForTerminalCommentSelection(
  element: HTMLElement,
  terminal: Terminal,
  container: HTMLElement,
  comment: (quote: string, anchor: TerminalCommentAnchor) => void
): () => void {
  let startedInTerminal = false
  let changed = false
  let timeout: number | undefined
  const onSelectionChange = terminal.onSelectionChange(() => {
    if (startedInTerminal) {
      changed = true
    }
  })
  const cancelUnlessInside = (event: PointerEvent): void => {
    if (!(event.target instanceof Node) || !element.contains(event.target)) {
      window.clearTimeout(timeout)
    }
  }
  const start = (event: PointerEvent): void => {
    if (event.button !== 0) {
      return
    }
    window.clearTimeout(timeout)
    startedInTerminal = true
    changed = false
  }
  const end = (event: MouseEvent): void => {
    if (event.button !== 0 || !startedInTerminal) {
      return
    }
    const offer = changed || event.detail > 1
    startedInTerminal = false
    if (!offer || !(event.target instanceof Node) || !container.contains(event.target)) {
      return
    }
    // Leave enough time for a third click to expand the selection.
    timeout = window.setTimeout(
      () => {
        const selection = terminal.getSelectionPosition()
        if (
          !selection ||
          (selection.end.y - selection.start.y) * terminal.cols > MAX_QUOTE_LENGTH
        ) {
          return
        }
        const quote = readTerminalClipboardSelection(terminal).trim()
        const anchor =
          quote && quote.length <= MAX_QUOTE_LENGTH && readTerminalCommentAnchor(terminal)
        if (anchor) {
          comment(quote, anchor)
        }
      },
      event.detail > 1 ? 500 : 0
    )
  }
  element.addEventListener('pointerdown', start, true)
  window.addEventListener('pointerdown', cancelUnlessInside, true)
  window.addEventListener('mouseup', end)
  return () => {
    onSelectionChange.dispose()
    element.removeEventListener('pointerdown', start, true)
    window.removeEventListener('pointerdown', cancelUnlessInside, true)
    window.removeEventListener('mouseup', end)
    window.clearTimeout(timeout)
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
