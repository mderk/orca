import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject
} from 'react'
import { MessageSquare, Mic, Pencil, Square, X } from 'lucide-react'
import { createDomTextSearchHighlights } from '@/lib/text-search/dom-text-search-highlights'
import './native-chat-quick-comments.css'
import { useQuickCommentsEnabled } from '@/components/quick-comments/use-quick-comments-enabled'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import type { NativeChatStructuredViewProps } from '../native-chat-view-types'
import { Button } from '@/components/ui/button'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { quickComments, type QuickComment } from '#shared/quick-comments'
import { useNativeChatDictation } from '../composer/editor/use-native-chat-dictation'
import type { QuotableSelection } from './SelectionAddToChatPopover'

type CommentAnchor = { range: Range; originalText: string }

type CommentEdit = {
  quote: string
  anchor?: CommentAnchor
  original?: QuickComment
}

const highlights = createDomTextSearchHighlights({
  match: 'native-chat-comment',
  active: 'native-chat-comment-active'
})

function liveAnchor(anchor: CommentAnchor | undefined): Range | null {
  return anchor &&
    anchor.range.startContainer.isConnected &&
    !anchor.range.collapsed &&
    anchor.originalText === anchor.range.toString()
    ? anchor.range
    : null
}

const panelWidth = 'w-80 max-w-[calc(100vw-1rem)]'

function CommentQuote({ quote }: { quote: string }): React.JSX.Element {
  return (
    <blockquote className="line-clamp-3 min-w-0 border-l-2 border-border pl-2 text-xs break-words whitespace-pre-wrap text-muted-foreground">
      {quote}
    </blockquote>
  )
}

export function useStructuredChatQuickComments(
  pane: Pick<
    NativeChatStructuredViewProps,
    'sessionId' | 'target' | 'isVisible' | 'isFocusedGroup'
  >,
  composerShown: boolean,
  composerReady: boolean
) {
  const enabled = useQuickCommentsEnabled()
  const scope = `chat:${JSON.stringify([
    pane.target.kind === 'local' ? null : pane.target.environmentId,
    structuredAgentSessionDraftScopeKey(pane.sessionId)
  ])}`
  const review = useNativeChatQuickComments(
    scope,
    enabled && pane.isVisible && pane.isFocusedGroup && composerReady
  )
  return {
    ...review,
    scope: enabled ? scope : undefined,
    list: enabled && composerShown ? review.list : null
  }
}

export function useNativeChatQuickComments(scope: string, enabled: boolean) {
  const anchors = useRef(new Map<string, CommentAnchor>())
  const highlightInstance = useRef({})
  const fallbackAnchor = useRef<HTMLButtonElement>(null)
  const sequence = useRef(0)
  const [selection, setSelection] = useState<{
    scope: string
    key: number
    edit: CommentEdit
  } | null>(null)
  const openSelection = useCallback(
    ({ text, range }: QuotableSelection): boolean => {
      if (!enabled || range.startContainer.parentElement?.closest('[aria-modal="true"]')) {
        return false
      }
      setSelection({
        scope,
        key: ++sequence.current,
        edit: { quote: text, anchor: { range: range.cloneRange(), originalText: range.toString() } }
      })
      return true
    },
    [enabled, scope]
  )

  const refreshHighlights = useCallback(() => {
    const ranges: Range[] = []
    const current = new Set(quickComments.list(scope).map(({ id }) => id))
    for (const [id, anchor] of anchors.current) {
      const range = liveAnchor(anchor)
      if (!current.has(id) || !range) {
        anchors.current.delete(id)
      } else {
        ranges.push(range)
      }
    }
    highlights.setMatches(highlightInstance.current, ranges)
  }, [scope])

  useEffect(() => {
    if (!enabled) {
      return
    }
    const registered = highlightInstance.current
    refreshHighlights()
    const unsubscribe = quickComments.subscribe(refreshHighlights)
    return () => {
      unsubscribe()
      highlights.clear(registered)
    }
  }, [enabled, refreshHighlights])

  if (selection && (selection.scope !== scope || !enabled)) {
    setSelection(null)
  }

  return {
    openSelection,
    list: (
      <NativeChatQuickCommentList
        key={scope}
        scope={scope}
        triggerRef={fallbackAnchor}
        onEdit={(comment) => {
          const anchor = anchors.current.get(comment.id)
          liveAnchor(anchor)?.startContainer.parentElement?.scrollIntoView({ block: 'nearest' })
          setSelection({
            scope,
            key: ++sequence.current,
            edit: { quote: comment.quote, anchor, original: comment }
          })
        }}
      />
    ),
    editor:
      enabled && selection?.scope === scope ? (
        <NativeChatQuickCommentEditor
          key={selection.key}
          scope={scope}
          edit={selection.edit}
          fallbackAnchor={fallbackAnchor}
          onSaved={(id, anchor) => {
            anchors.current.set(id, anchor)
            refreshHighlights()
          }}
          onClose={() => setSelection((current) => (current === selection ? null : current))}
        />
      ) : null
  }
}

function NativeChatQuickCommentList({
  scope,
  onEdit,
  triggerRef
}: {
  scope: string
  onEdit: (comment: QuickComment) => void
  triggerRef: RefObject<HTMLButtonElement | null>
}): React.JSX.Element | null {
  const t = useTranslate()
  const comments = useSyncExternalStore(quickComments.subscribe, () => quickComments.list(scope))
  const [open, setOpen] = useState(false)
  if (comments.length === 0) {
    if (open) {
      setOpen(false)
    }
    return null
  }

  return (
    <div className="native-chat-composer-gutter mx-auto flex w-full max-w-(--chat-content-max-width) shrink-0 justify-end">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button ref={triggerRef} type="button" variant="ghost-muted" size="xs">
            <MessageSquare className="size-3.5" />
            {t('quickComments.count', 'Comments ({{count}})', { count: comments.length })}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          side="top"
          className={panelWidth}
          data-focus-behavior="page"
          aria-label={t('quickComments.label', 'Comments for your next message')}
          onCloseAutoFocus={(event) => {
            // An Edit press may already have handed focus to the anchored editor.
            if (document.activeElement?.closest('[data-native-chat-quick-comment-editor]')) {
              event.preventDefault()
            }
          }}
          scrollable
        >
          <div className="p-3">
            <p className="mb-2 text-xs text-muted-foreground">
              {t('quickComments.label', 'Comments for your next message')}
            </p>
            <ul className="grid gap-2">
              {comments.map((comment) => (
                <li key={comment.id} className="rounded-md border border-border p-2">
                  <CommentQuote quote={comment.quote} />
                  <div className="mt-1 flex items-start gap-1">
                    <p className="min-w-0 flex-1 text-sm break-words whitespace-pre-wrap">
                      {comment.body}
                    </p>
                    <Button
                      type="button"
                      variant="ghost-muted"
                      size="icon-xs"
                      aria-label={t('quickComments.edit', 'Edit comment')}
                      title={t('quickComments.edit', 'Edit comment')}
                      onClick={() => {
                        setOpen(false)
                        onEdit(comment)
                      }}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost-muted-destructive"
                      size="icon-xs"
                      aria-label={t('quickComments.remove', 'Remove comment')}
                      title={t('quickComments.remove', 'Remove comment')}
                      onClick={() => quickComments.remove(scope, comment.id)}
                    >
                      <X className="size-3.5" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}

function NativeChatQuickCommentEditor({
  scope,
  edit,
  fallbackAnchor,
  onClose,
  onSaved
}: {
  scope: string
  edit: CommentEdit
  fallbackAnchor: RefObject<HTMLButtonElement | null>
  onClose: () => void
  onSaved: (id: string, anchor: CommentAnchor) => void
}): React.JSX.Element {
  const t = useTranslate()
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const savedRef = useRef(edit.original)
  const [body, setBody] = useState(edit.original?.body ?? '')
  const [anchor] = useState(() => ({
    current: {
      getBoundingClientRect: () =>
        liveAnchor(edit.anchor)?.getBoundingClientRect() ??
        fallbackAnchor.current?.getBoundingClientRect() ??
        new DOMRect(),
      contextElement:
        liveAnchor(edit.anchor)?.startContainer.parentElement ?? fallbackAnchor.current ?? undefined
    }
  }))
  const dictation = useNativeChatDictation(inputRef, false)
  const micLabel = dictation.isDictating
    ? t('quickComments.finishDictation', 'Finish dictation')
    : t('quickComments.dictate', 'Dictate comment')

  function update(value: string): void {
    setBody(value)
    const normalized = value.trim()
    if (normalized === '') {
      return
    }
    const saved = savedRef.current
    if (
      saved &&
      quickComments.list(scope).find((entry) => entry.id === saved.id)?.revision !== saved.revision
    ) {
      onClose()
      return
    }
    if (saved) {
      quickComments.edit(scope, saved.id, normalized)
      savedRef.current = quickComments.list(scope).find((entry) => entry.id === saved.id)
    } else {
      const comment = quickComments.add(scope, edit.quote, normalized)
      savedRef.current = comment
      if (edit.anchor) {
        onSaved(comment.id, edit.anchor)
      }
    }
  }

  function cancel(): void {
    const saved = savedRef.current
    if (
      saved &&
      quickComments.list(scope).find((entry) => entry.id === saved.id)?.revision === saved.revision
    ) {
      if (edit.original) {
        quickComments.edit(scope, saved.id, edit.original.body)
      } else {
        quickComments.remove(scope, saved.id)
      }
    }
    onClose()
  }

  return (
    <Popover open onOpenChange={(open) => !open && onClose()}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        data-native-chat-quick-comment-editor=""
        align="start"
        side="top"
        className={panelWidth}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          inputRef.current?.focus({ preventScroll: true })
          inputRef.current?.setSelectionRange(body.length, body.length)
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          event.preventDefault()
          cancel()
        }}
        aria-label={t('quickComments.comment', 'Comment')}
        data-focus-behavior="page"
      >
        <div className="grid gap-2 p-3">
          <CommentQuote quote={edit.quote} />
          <Textarea
            ref={inputRef}
            className="resize-y"
            aria-label={t('quickComments.comment', 'Comment')}
            placeholder={t('quickComments.placeholder', 'Add a comment…')}
            value={body}
            onChange={(event) => update(event.currentTarget.value)}
            onCopy={(event) => {
              if (body === '' && !edit.original) {
                event.preventDefault()
                event.clipboardData.setData('text/plain', edit.quote)
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !dictation.isDictating) {
                event.preventDefault()
                event.stopPropagation()
                onClose()
              }
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost-muted"
              size="icon-xs"
              disabled={dictation.dictationDisabled}
              aria-label={micLabel}
              title={micLabel}
              onClick={dictation.toggleDictation}
            >
              {dictation.isDictating ? (
                <Square className="size-3.5" />
              ) : (
                <Mic className="size-3.5" />
              )}
            </Button>
            <div className="flex gap-1">
              <Button type="button" variant="ghost" size="xs" onClick={cancel}>
                {t('quickComments.cancel', 'Cancel')}
              </Button>
              <Button type="button" size="xs" onClick={onClose} disabled={dictation.isDictating}>
                {t('quickComments.done', 'Done')}
              </Button>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
