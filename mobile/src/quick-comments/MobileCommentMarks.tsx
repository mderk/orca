import { createContext, useContext, useLayoutEffect, useState, useRef } from 'react'
import { View, StyleSheet, type HostInstance } from 'react-native'
import type { QuickComment } from '../../../src/shared/quick-comments'
import { useMobileColors } from '../theme/use-mobile-color-scheme'

export type CommentMarks = { comments: readonly QuickComment[]; active?: string }
export const MobileCommentMarksContext = createContext<CommentMarks>({ comments: [] })

function commentRange(source: Element, item: QuickComment): Range | null {
  const at = item.location
  if (at?.kind !== 'chat' || source.getAttribute('data-comment-message') !== at.messageId) {
    return null
  }
  const text = at.text ?? item.quote
  const content = source.textContent
  if (!content || !text) {
    return null
  }
  let offset = at.offset
  if (offset === undefined || !content.startsWith(text, offset)) {
    offset = content.indexOf(text)
    // A changed reply must not silently move a comment to a different occurrence.
    if (offset < 0 || content.includes(text, offset + 1)) {
      return null
    }
  }
  const walker = document.createTreeWalker(source, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let pos = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const end = pos + (node.textContent?.length ?? 0)
    if (pos <= offset && offset < end) {
      range.setStart(node, offset - pos)
    }
    if (end >= offset + text.length) {
      range.setEnd(node, offset + text.length - pos)
      return range
    }
    pos = end
  }
  return null
}

export function mobilePassageBounds(row: unknown, item: QuickComment) {
  if (typeof Element === 'undefined' || !(row instanceof Element)) {
    return null
  }
  for (const source of row.querySelectorAll('[data-comment-message]')) {
    const range = commentRange(source, item)
    if (range) {
      return range.getBoundingClientRect()
    }
  }
  return null
}

// The full-screen picker has plain-text line breaks and markup that the rendered reply may omit.
export function mobilePickerOffset(
  messageId: string,
  text: string,
  quote: string,
  offset?: number
) {
  if (
    typeof document === 'undefined' ||
    offset === undefined ||
    !quote ||
    !text.startsWith(quote, offset)
  ) {
    return undefined
  }
  const source = Array.from(document.querySelectorAll('[data-comment-message]')).find(
    (el) => el.getAttribute('data-comment-message') === messageId
  )
  const rendered = source?.textContent
  if (!rendered || rendered === text) {
    return offset
  }
  const parts = rendered.split(quote)
  if (parts.length !== text.split(quote).length) {
    return undefined
  }
  const count = text.slice(0, offset).split(quote).length
  return parts.slice(0, count).join(quote).length
}

type Props = { messageId: string }
type Rect = { left: number; top: number; width: number; height: number; active: boolean }
export function MobileCommentMarks(props: Props) {
  const { comments, active } = useContext(MobileCommentMarksContext)
  if (
    !comments.some(
      ({ location }) => location?.kind === 'chat' && location.messageId === props.messageId
    )
  ) {
    return null
  }
  return <Marks comments={comments} active={active} />
}

function Marks({ comments, active }: CommentMarks) {
  const colors = useMobileColors()
  const [rects, setRects] = useState<Rect[]>([])
  const overlay = useRef<HostInstance>(null)
  useLayoutEffect(() => {
    const layer: unknown = overlay.current
    if (
      typeof HTMLElement === 'undefined' ||
      !(layer instanceof HTMLElement) ||
      !layer.parentElement
    ) {
      return
    }
    const element = layer.parentElement
    let frame = 0
    function measure() {
      frame = 0
      const base = element.getBoundingClientRect()
      const next: Rect[] = []
      for (const comment of comments) {
        const range = commentRange(element, comment)
        if (!range) {
          continue
        }
        for (const box of range.getClientRects()) {
          if (box.width && box.height) {
            next.push({
              top: box.top - base.top,
              left: box.left - base.left,
              width: box.width,
              height: box.height,
              active: comment.id === active
            })
          }
        }
      }
      setRects(next)
    }
    const schedule = () => {
      if (!frame) {
        frame = requestAnimationFrame(measure)
      }
    }
    const resize = new ResizeObserver(schedule)
    resize.observe(element)
    const mutations = new MutationObserver((records) => {
      if (records.some((record) => !layer.contains(record.target))) {
        schedule()
      }
    })
    mutations.observe(element, { childList: true, subtree: true, characterData: true })
    element.addEventListener('scroll', schedule, true)
    measure()
    return () => {
      resize.disconnect()
      mutations.disconnect()
      element.removeEventListener('scroll', schedule, true)
      cancelAnimationFrame(frame)
    }
  }, [comments, active])
  return (
    <View ref={overlay} pointerEvents="none" style={StyleSheet.absoluteFill} aria-hidden>
      {rects.map(({ active: highlighted, ...rect }, i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            ...rect,
            backgroundColor: colors.accentBlue,
            opacity: highlighted ? 0.36 : 0.18
          }}
        />
      ))}
    </View>
  )
}
