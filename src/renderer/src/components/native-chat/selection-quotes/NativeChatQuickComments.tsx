import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject
} from 'react'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { MessageSquare, Mic, Quote, Square } from 'lucide-react'
import {
  commentLocation,
  liveAnchor,
  NativeChatCommentMarks,
  type CommentAnchor
} from './NativeChatCommentMarks'
import { useQuickCommentsEnabled } from '@/components/quick-comments/use-quick-comments-enabled'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import type { NativeChatStructuredViewProps } from '../native-chat-view-types'
import { Button } from '@/components/ui/button'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { CommentReview, BookmarkAction } from '@/components/quick-comments/CommentReview'
import {
  bookmarkQuote,
  toggleBookmark,
  useCommentLibrary,
  useHasCommentHistory
} from '@/components/quick-comments/comment-library'
import { requestNativeChatMessageReveal } from '../composer/reply/native-chat-reply-context'
import { quickComments, type CommentLocation, type QuickComment } from '#shared/quick-comments'
import { useNativeChatDictation } from '../composer/editor/use-native-chat-dictation'
import type { NativeChatCommentSelection } from './NativeChatSelectionQuote'

type CommentEdit = {
  quote: string
  addToChat?: () => boolean
  anchor?: CommentAnchor
  original?: QuickComment
  location?: CommentLocation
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
  composerReady: boolean,
  focusComposer: () => void,
  worktreeId?: string | null
) {
  const enabled = useQuickCommentsEnabled()
  const scope = `chat:${JSON.stringify([
    worktreeId,
    pane.target.kind === 'local' ? null : pane.target.environmentId,
    structuredAgentSessionDraftScopeKey(pane.sessionId)
  ])}`
  const review = useNativeChatQuickComments(
    scope,
    enabled && pane.isVisible && pane.isFocusedGroup && composerReady,
    focusComposer
  )
  return {
    ...review,
    scope: enabled ? scope : undefined,
    renderMarks: (rootRef: RefObject<HTMLElement | null>) =>
      enabled && review.hasMarks && pane.isVisible ? (
        <NativeChatCommentMarks key={scope} rootRef={rootRef} {...review.marks} />
      ) : null,
    list: enabled && composerShown ? review.list : null
  }
}

export function useNativeChatQuickComments(
  scope: string,
  enabled: boolean,
  focusComposer: () => void
) {
  const attached = useSyncExternalStore(
    quickComments.subscribe,
    () => quickComments.list(scope).length > 0
  )
  const hasHistory = useHasCommentHistory(scope)
  const anchors = useRef(new Map<string, CommentAnchor>())
  useEffect(() => {
    if (!attached && !hasHistory) {
      anchors.current.clear()
    }
  }, [attached, hasHistory])
  const fallbackAnchor = useRef<HTMLButtonElement>(null)
  const openList = useRef<((id?: string) => void) | null>(null)
  const sequence = useRef(0)
  const [selection, setSelection] = useState<{
    scope: string
    key: number
    edit: CommentEdit
  } | null>(null)
  const openSelection = useCallback(
    ({ text, range, addToChat }: NativeChatCommentSelection): boolean => {
      if (!enabled || range.startContainer.parentElement?.closest('[aria-modal="true"]')) {
        return false
      }
      setSelection({
        scope,
        key: ++sequence.current,
        edit: {
          quote: text,
          addToChat,
          location: commentLocation(range, text),
          anchor: { range: range.cloneRange(), originalText: range.toString() }
        }
      })
      return true
    },
    [enabled, scope]
  )

  if (selection && (selection.scope !== scope || !enabled)) {
    setSelection(null)
  }

  function onEdit(comment: QuickComment): void {
    const anchor = anchors.current.get(comment.id)
    liveAnchor(anchor)?.startContainer.parentElement?.scrollIntoView({ block: 'nearest' })
    setSelection({
      scope,
      key: ++sequence.current,
      edit: { quote: comment.quote, anchor, original: comment }
    })
  }

  const preview = selection?.scope === scope ? selection.edit.anchor : undefined
  return {
    openSelection,
    hasMarks: attached || hasHistory || !!preview,
    marks: {
      scope,
      anchors,
      onEdit,
      preview,
      showList: (id?: string) => openList.current?.(id)
    },
    attached,
    list: (
      <NativeChatQuickCommentList
        key={scope}
        scope={scope}
        openList={openList}
        triggerRef={fallbackAnchor}
        onJump={(item) => {
          const range = liveAnchor(anchors.current.get(item.id))
          if (range) {
            range.startContainer.parentElement?.scrollIntoView({ block: 'center' })
            return true
          }
          if (
            item.location?.kind === 'chat' &&
            requestNativeChatMessageReveal(
              fallbackAnchor.current,
              { messageId: item.location.messageId },
              { probe: false }
            )
          ) {
            return true
          }
          return false
        }}
        onReuse={(item) => {
          const original = item.body
            ? quickComments.add(scope, item.quote, item.body, item.location)
            : undefined
          setSelection({
            scope,
            key: ++sequence.current,
            edit: { quote: item.quote, original, location: item.location }
          })
        }}
        onEdit={onEdit}
      />
    ),
    editor:
      enabled && selection?.scope === scope ? (
        <NativeChatQuickCommentEditor
          key={selection.key}
          scope={scope}
          edit={selection.edit}
          fallbackAnchor={fallbackAnchor}
          focusComposer={focusComposer}
          onSaved={(id, anchor) => {
            anchors.current.set(id, anchor)
          }}
          onClose={() => setSelection((current) => (current === selection ? null : current))}
        />
      ) : null
  }
}

function NativeChatQuickCommentList({
  scope,
  openList,
  onEdit,
  onJump,
  onReuse,
  triggerRef
}: {
  scope: string
  openList: RefObject<((id?: string) => void) | null>
  onEdit: (comment: QuickComment) => void
  onReuse: (item: QuickComment) => void
  onJump: (item: QuickComment) => boolean
  triggerRef: RefObject<HTMLButtonElement | null>
}): React.JSX.Element | null {
  const t = useTranslate()
  const comments = useSyncExternalStore(quickComments.subscribe, () => quickComments.list(scope))
  const library = useCommentLibrary(scope)
  const [open, setOpen] = useState(false)
  const [historyId, setHistoryId] = useState<string>()
  useImperativeHandle(
    openList,
    () => (id?: string) => {
      setHistoryId(id)
      setOpen(true)
    },
    []
  )
  if (comments.length === 0 && !library.history.length) {
    if (open) {
      setOpen(false)
    }
    return null
  }

  return (
    <div
      className={
        comments.length
          ? undefined
          : 'native-chat-composer-gutter mx-auto flex w-full max-w-(--chat-content-max-width) shrink-0 justify-end'
      }
    >
      <Popover
        open={open}
        onOpenChange={(next) => {
          setHistoryId(undefined)
          setOpen(next)
        }}
      >
        <PopoverTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant={comments.length ? 'outline' : 'ghost-muted'}
            size="xs"
          >
            <MessageSquare className="size-3.5" />
            {comments.length
              ? t('quickComments.count', 'Comments ({{count}})', { count: comments.length })
              : t('quickComments.title', 'Quick Comments')}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          side="top"
          className={panelWidth}
          data-focus-behavior="page"
          aria-label={t('quickComments.title', 'Quick Comments')}
          onCloseAutoFocus={(event) => {
            // An Edit press may already have handed focus to the anchored editor.
            if (document.activeElement?.closest('[data-native-chat-quick-comment-editor]')) {
              event.preventDefault()
            }
          }}
          scrollable
        >
          <div className="grid gap-2 p-2">
            <CommentReview
              key={historyId}
              historyId={historyId}
              library={library}
              comments={comments}
              onEdit={(item) => {
                setOpen(false)
                onEdit(item)
              }}
              onJump={onJump}
              onReuse={(item) => {
                setOpen(false)
                onReuse(item)
              }}
              onRemove={(id) => quickComments.remove(scope, id)}
              onClose={() => setOpen(false)}
            />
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
  focusComposer,
  onClose,
  onSaved
}: {
  scope: string
  edit: CommentEdit
  fallbackAnchor: RefObject<HTMLButtonElement | null>
  focusComposer: () => void
  onClose: () => void
  onSaved: (id: string, anchor: CommentAnchor) => void
}): React.JSX.Element {
  const t = useTranslate()
  const library = useCommentLibrary(scope)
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
      const comment = quickComments.add(scope, edit.quote, normalized, edit.location)
      savedRef.current = comment
      if (edit.anchor) {
        onSaved(comment.id, edit.anchor)
      }
    }
  }

  function done(): void {
    onClose()
    focusComposer()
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
          <div className="flex items-start justify-between gap-2">
            <CommentQuote quote={edit.quote} />
            <BookmarkAction
              pinned={!!edit.original && library.pinned.has(edit.original.id)}
              onClick={() => {
                const saved = savedRef.current
                if (saved) {
                  toggleBookmark(saved.id)
                } else {
                  bookmarkQuote(scope, edit.quote, edit.location)
                }
                onClose()
              }}
            />
          </div>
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
              if (
                event.key === 'Enter' &&
                !event.shiftKey &&
                !isImeOwnedKeyboardEvent(event) &&
                !dictation.isDictating
              ) {
                event.preventDefault()
                event.stopPropagation()
                done()
              }
            }}
          />
          <div className="flex flex-wrap items-center gap-1">
            {edit.addToChat && !body.trim() ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={dictation.isDictating}
                onClick={() => {
                  if (edit.addToChat?.()) {
                    cancel()
                  }
                }}
              >
                <Quote />
                {t('components.native-chat.addSelectionToChat', 'Add to Chat')}
              </Button>
            ) : null}
            <div className="ml-auto flex items-center gap-1">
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
              <Button type="button" variant="ghost" size="xs" onClick={cancel}>
                {t('quickComments.cancel', 'Cancel')}
              </Button>
              <Button type="button" size="xs" onClick={done} disabled={dictation.isDictating}>
                {t('quickComments.done', 'Done')}
              </Button>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
