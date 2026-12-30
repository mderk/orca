import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { Check, Loader2, Quote } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { cn } from '@/lib/class-names'
import { MENU_SURFACE_CLASS } from '@/components/ui/menu-surface'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { NativeChatDictationButton } from '@/components/native-chat/composer/controls/NativeChatDictationButton'
import { useNativeChatDictation } from '@/components/native-chat/composer/editor/use-native-chat-dictation'
import { BookmarkAction } from '@/components/quick-comments/CommentReview'
import { bookmarkQuote, toggleBookmark } from '@/components/quick-comments/comment-library'
import { locateTerminalComment, terminalLocation } from './terminal-comment-jump'
import { quickComments, type QuickComment, type CommentLocation } from '#shared/quick-comments'
import { useTerminalCommentPositions } from './use-terminal-comment-positions'
import {
  useTerminalCommentSelection,
  type TerminalCommentAnchor
} from './terminal-quick-comment-anchor'

type Editor = {
  id: string | null
  quote: string
  body: string
  anchor: TerminalCommentAnchor | undefined
  location?: CommentLocation
}

const DRAFT_ANCHOR = 'draft'
const REVEAL = 'reveal'

export function useTerminalCommentEditing({
  pane,
  scope,
  show,
  capture,
  hasComments,
  closeReview
}: {
  pane: ManagedPane
  scope: string
  show: boolean
  capture: boolean
  hasComments: boolean
  closeReview: () => void
}) {
  const [editor, setEditor] = useState<Editor | null>(null)
  const editorRef = useRef<Editor | null>(null)
  const [anchors, setAnchors] = useState<Map<string, TerminalCommentAnchor>>(() => new Map())
  const anchorsRef = useRef(anchors)
  const [revealed, setRevealed] = useState<TerminalCommentAnchor>()
  const editorField = useRef<HTMLTextAreaElement>(null)

  const replaceEditor = (next: Editor | null): void => {
    editorRef.current = next
    setEditor(next)
  }
  const replaceAnchor = (id: string, anchor?: TerminalCommentAnchor): void => {
    const next = new Map(anchorsRef.current)
    const previous = next.get(id)
    if (previous === anchor) {
      return
    }
    if (previous?.marker !== anchor?.marker) {
      previous?.marker?.dispose()
    }
    if (anchor) {
      next.set(id, anchor)
    } else {
      next.delete(id)
    }
    anchorsRef.current = next
    setAnchors(next)
  }
  useEffect(
    () => () => {
      for (const anchor of anchorsRef.current.values()) {
        anchor.marker?.dispose()
      }
      anchorsRef.current.clear()
    },
    []
  )

  useEffect(() => {
    if (!revealed) {
      return
    }
    const timer = window.setTimeout(() => {
      setRevealed(undefined)
      replaceAnchor(REVEAL)
    }, 1800)
    return () => window.clearTimeout(timer)
  }, [revealed])

  const { positions, attachmentTop } = useTerminalCommentPositions(
    pane,
    anchors,
    show,
    !editor && hasComments
  )
  useTerminalCommentSelection(pane, show && capture, (quote, anchor) => {
    closeReview()
    replaceAnchor(DRAFT_ANCHOR, anchor)
    replaceEditor({
      id: null,
      quote,
      body: '',
      anchor,
      location: terminalLocation(pane.terminal, anchor)
    })
    editorField.current?.focus({ preventScroll: true })
  })

  const closeEditor = (focusTerminal: boolean): void => {
    replaceEditor(null)
    replaceAnchor(DRAFT_ANCHOR)
    if (focusTerminal) {
      pane.terminal.focus()
    }
  }
  const updateBody = (body: string): void => {
    const current = editorRef.current
    if (!current) {
      return
    }
    let id = current.id
    if (id) {
      quickComments.edit(scope, id, body)
    } else if (body.trim()) {
      try {
        id = quickComments.add(scope, current.quote, body, current.location).id
      } catch (error) {
        if (!(error instanceof RangeError)) {
          throw error
        }
        replaceEditor({ ...current, body })
        return
      }
      const next = new Map(anchorsRef.current)
      next.delete(DRAFT_ANCHOR)
      if (current.anchor) {
        next.set(id, current.anchor)
      }
      anchorsRef.current = next
      setAnchors(next)
    }
    replaceEditor({ ...current, id, body })
  }
  const editComment = (id: string): void => {
    const comment = quickComments.list(scope).find((candidate) => candidate.id === id)
    if (comment) {
      closeReview()
      replaceEditor({
        ...comment,
        anchor: anchorsRef.current.get(id)
      })
    }
  }

  const pruneAnchors = useCallback((): void => {
    const retainedIds = new Set(quickComments.list(scope).map(({ id }) => id))
    const next = new Map(anchorsRef.current)
    for (const [id, anchor] of next) {
      if (id !== DRAFT_ANCHOR && !retainedIds.has(id)) {
        anchor.marker?.dispose()
        next.delete(id)
      }
    }
    anchorsRef.current = next
    setAnchors(next)
  }, [scope])

  const removeComment = (id: string): void => {
    quickComments.remove(scope, id)
    replaceAnchor(id)
  }
  const jump = (item: QuickComment): boolean => {
    const anchor = locateTerminalComment(pane.terminal, item, anchorsRef.current.get(item.id))
    if (!anchor) {
      return false
    }
    const active = quickComments.list(scope).includes(item)
    replaceAnchor(active ? item.id : REVEAL, anchor)
    if (!active) {
      setRevealed(anchor)
    }
    pane.terminal.scrollToLine(
      Math.max(0, (anchor.marker?.line ?? anchor.row) - Math.floor(pane.terminal.rows / 3))
    )
    return true
  }
  const reuse = (item: QuickComment): void => {
    closeReview()
    if (item.body) {
      const copy = quickComments.add(scope, item.quote, item.body, item.location)
      editComment(copy.id)
    } else {
      replaceEditor({
        id: null,
        quote: item.quote,
        body: '',
        anchor: undefined,
        location: item.location
      })
    }
  }
  const bookmark = (): void => {
    const draft = editorRef.current
    if (!draft) {
      return
    }
    if (draft.id) {
      toggleBookmark(draft.id)
    } else {
      bookmarkQuote(scope, draft.quote, draft.location)
    }
    closeEditor(true)
  }
  const activePosition = editor
    ? (positions.get(editor.id ?? DRAFT_ANCHOR) ?? positions.get(DRAFT_ANCHOR))
    : undefined

  return {
    editor,
    editorField,
    jump,
    reuse,
    bookmark,
    reveal: revealed ? positions.get(REVEAL) : undefined,
    positions,
    attachmentTop,
    activePosition,
    isEditing: () => editorRef.current !== null,
    isCurrentEditor: () => !!editor && editorRef.current === editor,
    closeEditor,
    updateBody,
    editComment,
    removeComment,
    pruneAnchors
  }
}

export function TerminalQuickCommentEditor({
  editor,
  field,
  style,
  onChange,
  onInsertQuote,
  pasting,
  onBookmark,
  pinned,
  onClose
}: {
  editor: Editor
  field: RefObject<HTMLTextAreaElement | null>
  style?: CSSProperties
  onBookmark: () => void
  onInsertQuote?: () => void
  pasting: boolean
  pinned: boolean
  onChange: (body: string) => void
  onClose: (focusTerminal: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const dictation = useNativeChatDictation(field, false)
  const done = t('components.terminal.quickComments.done', 'Done')
  const editorLabel = t('components.terminal.quickComments.editor', 'Comment on selected text')
  return (
    <form
      className={cn(
        MENU_SURFACE_CLASS,
        'absolute z-30 flex w-80 max-w-[calc(100%-1rem)] flex-col gap-1',
        !style && 'right-2 bottom-10'
      )}
      style={style}
      onBlur={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          onClose(false)
        }
      }}
      onSubmit={(event) => {
        event.preventDefault()
        onClose(true)
      }}
    >
      <div className="flex items-start justify-between gap-1">
        <blockquote
          className="line-clamp-2 min-w-0 border-l-2 border-border pl-2 text-xs break-words text-muted-foreground"
          title={editor.quote}
        >
          {editor.quote}
        </blockquote>
        <BookmarkAction pinned={pinned} onClick={onBookmark} />
      </div>
      <Textarea
        autoFocus
        variant="composite"
        ref={field}
        value={editor.body}
        className="min-h-6 max-h-24 field-sizing-content"
        aria-label={editorLabel}
        placeholder={editorLabel}
        rows={1}
        onChange={(event) => onChange(event.currentTarget.value)}
        onCopy={(event) => {
          if (
            event.currentTarget.selectionStart === event.currentTarget.selectionEnd &&
            !editor.body
          ) {
            event.preventDefault()
            event.clipboardData.setData('text/plain', editor.quote)
          }
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onClose(true)
          } else if (event.key === 'Enter' && !event.shiftKey && !dictation.isDictating) {
            event.preventDefault()
            event.stopPropagation()
            onClose(true)
          }
        }}
      />

      <div className="flex items-center justify-end gap-1">
        {onInsertQuote && !editor.id && !editor.body.trim() ? (
          <Button
            type="button"
            className="mr-auto"
            variant="ghost"
            size="xs"
            disabled={dictation.isDictating}
            aria-disabled={pasting}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => !pasting && onInsertQuote()}
          >
            {pasting ? <Loader2 className="animate-spin" /> : <Quote />}
            {t('components.terminal.quickComments.insertQuote', 'Insert quote')}
          </Button>
        ) : null}
        {!dictation.dictationDisabled ? (
          <NativeChatDictationButton
            compact
            disabled={dictation.dictationDisabled}
            isDictating={dictation.isDictating}
            isHoldMode={dictation.isDictationHoldMode}
            onToggle={dictation.toggleDictation}
            onHoldStart={dictation.startHoldDictation}
            onHoldEnd={dictation.stopHoldDictation}
          />
        ) : null}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button type="submit" size="icon-xs" aria-label={done} disabled={dictation.isDictating}>
              <Check />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{done}</TooltipContent>
        </Tooltip>
      </div>
    </form>
  )
}
