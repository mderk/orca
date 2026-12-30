import { useEffect, useState } from 'react'
import type { Terminal } from '@xterm/xterm'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { readCommentPrompt } from './use-terminal-comment-enter'
import type { TerminalCommentAnchor } from './terminal-quick-comment-anchor'

function visibleCommentRows(
  terminal: Terminal
): (anchor: TerminalCommentAnchor) => number | undefined {
  const buffer = terminal.buffer.active
  let rows: Map<string, number | undefined> | undefined
  return (anchor) => {
    if (anchor.buffer !== buffer.type) {
      return undefined
    }
    const row = anchor.marker?.line ?? anchor.row
    const index = row - buffer.viewportY
    if (
      index >= 0 &&
      index < terminal.rows &&
      buffer.getLine(row)?.translateToString(true) === anchor.line
    ) {
      return index
    }
    if (
      buffer.type === 'normal' &&
      anchor.marker &&
      !anchor.marker.isDisposed &&
      (index < 0 || index >= terminal.rows)
    ) {
      return undefined
    }
    // A TUI can repaint a row elsewhere without scrolling xterm. Never guess between duplicates.
    if (!rows) {
      rows = new Map()
      for (let i = 0; i < terminal.rows; i++) {
        const line = buffer.getLine(buffer.viewportY + i)?.translateToString(true)
        if (line) {
          rows.set(line, rows.has(line) ? undefined : i)
        }
      }
    }
    return rows.get(anchor.line)
  }
}

type Point = { x: number; width: number; top: number; bottom: number; height: number }

function samePositions(left: Map<string, Point>, right: Map<string, Point>): boolean {
  return (
    left.size === right.size &&
    [...left].every(([id, point]) => {
      const match = right.get(id)
      return (
        match &&
        match.x === point.x &&
        match.width === point.width &&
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
  visible: boolean,
  attached: boolean
) {
  const [attachmentTop, setAttachmentTop] = useState<number>()
  const [positions, setPositions] = useState<Map<string, Point>>(() => new Map())

  useEffect(() => {
    if (!visible || (!anchors.size && !attached)) {
      return
    }

    let frame: number | undefined
    const refresh = (): void => {
      frame = undefined
      const screen = terminal.element?.querySelector('.xterm-screen')?.getBoundingClientRect()
      const next = new Map<string, Point>()
      if (screen && screen.width > 0 && screen.height > 0) {
        const bounds = container.getBoundingClientRect()
        if (attached) {
          const buffer = terminal.buffer.active
          const row = buffer.baseY + buffer.cursorY
          const height = screen.height / terminal.rows
          const right = buffer
            .getLine(row)
            ?.translateToString(
              true,
              Math.max(0, terminal.cols - Math.ceil((96 * terminal.cols) / screen.width))
            )
          const room =
            buffer.viewportY === buffer.baseY &&
            !right?.trim() &&
            (buffer.cursorX * screen.width) / terminal.cols < screen.width - 96
          setAttachmentTop(
            room && readCommentPrompt(terminal)
              ? Math.round(screen.top - bounds.top + (buffer.cursorY + 0.5) * height)
              : undefined
          )
        }
        const resolveRow = visibleCommentRows(terminal)
        for (const [id, anchor] of anchors) {
          const visibleRow = resolveRow(anchor)
          if (visibleRow === undefined || anchor.col >= terminal.cols) {
            continue
          }
          const cellWidth = screen.width / terminal.cols
          const height = screen.height / terminal.rows
          const top = screen.top - bounds.top + visibleRow * height
          next.set(id, {
            x: Math.round(screen.left - bounds.left + anchor.col * cellWidth),
            width: Math.round((Math.min(anchor.endCol, terminal.cols) - anchor.col) * cellWidth),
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
  }, [terminal, container, anchors, visible, attached])
  return { positions, attachmentTop: attached ? attachmentTop : undefined }
}
