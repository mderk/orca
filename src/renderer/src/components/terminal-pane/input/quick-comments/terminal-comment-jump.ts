import type { IBuffer, Terminal } from '@xterm/xterm'
import { fingerprintString } from '#shared/text/string-fingerprint'
import type { CommentLocation, QuickComment } from '#shared/quick-comments'
import type { TerminalCommentAnchor } from './terminal-quick-comment-anchor'

function startOfLine(buffer: IBuffer, row: number): number {
  while (row > 0 && buffer.getLine(row)?.isWrapped) {
    row--
  }
  return row
}

function logicalLine(buffer: IBuffer, row: number) {
  let text = ''
  let next = row
  do {
    const current = buffer.getLine(next++)
    text += current?.translateToString(!buffer.getLine(next)?.isWrapped) ?? ''
  } while (next < buffer.length && buffer.getLine(next)?.isWrapped)
  return { text, next }
}

function context(buffer: IBuffer, row: number, next: number) {
  const before = row > 0 ? logicalLine(buffer, startOfLine(buffer, row - 1)).text : ''
  const after = next < buffer.length ? logicalLine(buffer, next).text : ''
  return {
    before: before ? fingerprintString(before) : null,
    after: after ? fingerprintString(after) : null
  }
}

export function terminalLocation(
  terminal: Terminal,
  anchor: TerminalCommentAnchor
): CommentLocation {
  const buffer = terminal.buffer.active
  const row = startOfLine(buffer, anchor.row)
  const { text, next } = logicalLine(buffer, row)
  let logicalRow = row
  for (let i = 1; i <= row; i++) {
    if (buffer.getLine(i)?.isWrapped) {
      logicalRow--
    }
  }
  let offset = buffer.getLine(anchor.row)?.translateToString(false, 0, anchor.col).length ?? 0
  for (let i = row; i < anchor.row; i++) {
    offset += buffer.getLine(i)?.translateToString(false).length ?? 0
  }
  return {
    kind: 'terminal',
    buffer: anchor.buffer,
    row,
    logicalRow,
    offset,
    line: fingerprintString(text),
    ...context(buffer, row, next)
  }
}

function toAnchor(
  buffer: IBuffer,
  row: number,
  index: number,
  length: number
): TerminalCommentAnchor | undefined {
  for (let y = row; y < buffer.length; y++) {
    const current = buffer.getLine(y)
    if (!current || (y !== row && !current.isWrapped)) {
      return undefined
    }
    const width = current.translateToString(false).length
    if (index >= width) {
      index -= width
      continue
    }
    // xterm columns count cells, not UTF-16 code units.
    let col = 0
    let endCol = 0
    let offset = 0
    for (let i = 0; i < current.length; i++) {
      const cell = current.getCell(i)
      if (!cell?.getWidth()) {
        continue
      }
      if (offset === index) {
        col = i
      }
      offset += (cell.getChars() || ' ').length
      endCol = i + cell.getWidth()
      if (offset >= index + length) {
        break
      }
    }
    return {
      buffer: buffer.type,
      row: y,
      endRow: y,
      col,
      endCol,
      line: current.translateToString(true)
    }
  }
  return undefined
}

function matchesFollowingLines(buffer: IBuffer, row: number, lines: string[]): boolean {
  for (let i = 1; i < lines.length; i++) {
    if (row >= buffer.length) {
      return false
    }
    const { text, next } = logicalLine(buffer, row)
    if (i === lines.length - 1 ? !text.startsWith(lines[i]) : text !== lines[i]) {
      return false
    }
    row = next
  }
  return true
}

// Never select via xterm: selection can change the clipboard and open another editor.
export function locateTerminalComment(
  terminal: Terminal,
  item: QuickComment,
  live?: TerminalCommentAnchor
): TerminalCommentAnchor | undefined {
  const buffer = terminal.buffer.active
  const source = item.location
  if (source?.kind !== 'terminal' || source.buffer !== buffer.type) {
    return undefined
  }
  const lines = item.quote.split('\n')
  const first = lines[0]
  if (!first) {
    return undefined
  }
  let best: { row: number; index: number; score: number } | undefined
  let tied = false
  const hint =
    live?.marker && !live.marker.isDisposed ? startOfLine(buffer, live.marker.line) : source.row
  for (let row = 0, logicalRow = 0; row < buffer.length; logicalRow++) {
    const { text, next } = logicalLine(buffer, row)
    let index = text.indexOf(first)
    if (index >= 0 && matchesFollowingLines(buffer, next, lines)) {
      const nearby = context(buffer, row, next)
      const same = fingerprintString(text) === source.line
      const neighbors =
        Number(!!source.before && source.before === nearby.before) +
        Number(!!source.after && source.after === nearby.after)
      // Sent prompts echo a Markdown blockquote; never substitute it for the original.
      if (!same && text.trimStart().startsWith('> ')) {
        row = next
        continue
      }
      while (index >= 0) {
        const exact = same && index === source.offset
        if (
          exact &&
          row === hint &&
          live?.marker &&
          !live.marker.isDisposed &&
          buffer.getLine(live.marker.line)?.translateToString(true) === live.line
        ) {
          return live
        }
        const score =
          Number(same) * 4 +
          Number(exact) * 2 +
          neighbors * 3 +
          Number(exact && (row === hint || logicalRow === source.logicalRow) && neighbors > 0)
        if (!best || score > best.score) {
          best = { row, index, score }
          tied = false
        } else if (score === best.score) {
          tied = true
        }
        index = text.indexOf(first, index + 1)
      }
    }
    row = next
  }
  if (!best || tied) {
    return undefined
  }
  const match = toAnchor(buffer, best.row, best.index, first.length)
  if (match && buffer.type === 'normal') {
    match.marker = terminal.registerMarker(match.row - buffer.baseY - buffer.cursorY)
  }
  return match
}
