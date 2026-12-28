import { useState, type ReactNode } from 'react'
import { Bookmark, BookmarkCheck, Clock, CornerUpLeft, Pencil, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { QuickComment } from '#shared/quick-comments'
import {
  forgetComment,
  toggleBookmark,
  type SavedComment,
  type useCommentLibrary
} from './comment-library'

function Action({
  label,
  children,
  onClick,
  destructive = false
}: {
  label: string
  children: ReactNode
  onClick: () => void
  destructive?: boolean
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          size="icon-xs"
          variant={destructive ? 'ghost-muted-destructive' : 'ghost-muted'}
          aria-label={label}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export function BookmarkAction({ pinned, onClick }: { pinned: boolean; onClick: () => void }) {
  const t = useTranslate()
  return (
    <Action
      label={
        pinned
          ? t('quickComments.unpin', 'Remove bookmark')
          : t('quickComments.pin', 'Bookmark selection')
      }
      onClick={onClick}
    >
      {pinned ? <BookmarkCheck /> : <Bookmark />}
    </Action>
  )
}

function SavedLabel({ entry, scope }: { entry: SavedComment; scope: string }) {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const label =
    entry.scope !== scope
      ? t('quickComments.other', 'Another session')
      : entry.state === 'sent'
        ? t('quickComments.sent', 'Sent')
        : entry.state === 'unconfirmed'
          ? t('quickComments.unknown', 'Delivery unconfirmed')
          : t('quickComments.bookmark', 'Bookmark')
  return (
    <div className="flex items-center gap-1 text-xs text-muted-foreground">
      {entry.pinned ? <BookmarkCheck className="size-3" /> : null}
      <span>{label}</span>
      <time className="ml-auto">
        {new Date(entry.time).toLocaleString(intlLocale, {
          dateStyle: 'short',
          timeStyle: 'short'
        })}
      </time>
    </div>
  )
}

type Props = {
  scope: string
  library: ReturnType<typeof useCommentLibrary>
  comments: readonly QuickComment[]
  pendingItems?: ReadonlySet<QuickComment>
  onEdit: (item: QuickComment) => void
  onReuse: (item: QuickComment) => void
  onJump: (item: QuickComment) => boolean
  onRemove: (id: string) => void
  onClose: () => void
  children?: ReactNode
}

export function CommentReview({
  scope,
  library,
  comments,
  pendingItems,
  onEdit,
  onReuse,
  onJump,
  onRemove,
  onClose,
  children
}: Props) {
  const t = useTranslate()
  const [past, setPast] = useState(false)
  const [missing, setMissing] = useState<string>()
  const history = (!comments.length || past) && library.history.length > 0
  const rows = history
    ? library.history.map((entry) => ({ item: entry.item, entry }))
    : comments.map((item) => ({ item, entry: undefined }))
  const jump = t('quickComments.jump', 'Go to selection')
  return (
    <>
      <div className="flex items-center gap-1">
        <Button
          type="button"
          size="xs"
          variant={history ? 'ghost-muted' : 'secondary'}
          aria-pressed={!history}
          disabled={!comments.length}
          onClick={() => setPast(false)}
        >
          {t('quickComments.queue', 'Pending ({{count}})', { count: comments.length })}
        </Button>
        <Button
          type="button"
          size="xs"
          variant={history ? 'secondary' : 'ghost-muted'}
          aria-pressed={history}
          disabled={!library.history.length}
          onClick={() => setPast(true)}
        >
          <Clock />
          {t('quickComments.history', 'History')}
        </Button>
        <div className="ml-auto">
          <Action label={t('common.close', 'Close')} onClick={onClose}>
            <X />
          </Action>
        </div>
      </div>
      <ul className="scrollbar-sleek grid max-h-60 gap-2 overflow-y-auto">
        {rows.map(({ item, entry }) => {
          const other = entry && entry.scope !== scope
          const expanded = missing === item.id || other
          return (
            <li key={item.id} className="grid min-w-0 gap-1 rounded-md border border-border p-2">
              {entry ? <SavedLabel entry={entry} scope={scope} /> : null}
              <button
                type="button"
                className="min-w-0 border-l-2 border-border pl-2 text-left text-xs break-words whitespace-pre-wrap text-muted-foreground enabled:hover:text-foreground enabled:hover:underline"
                title={other ? undefined : jump}
                disabled={other}
                onClick={() => {
                  if (onJump(item)) {
                    onClose()
                  } else {
                    setMissing(item.id)
                  }
                }}
              >
                <span className={expanded ? '' : 'line-clamp-2'}>{item.quote}</span>
              </button>
              {missing === item.id ? (
                <p role="status" className="text-xs text-muted-foreground">
                  {t('quickComments.missing', 'Original unavailable. Showing the saved quote.')}
                </p>
              ) : null}
              {item.body ? (
                <p className="text-sm break-words whitespace-pre-wrap">{item.body}</p>
              ) : null}
              <div className="flex items-center justify-end gap-1">
                {pendingItems?.has(item) ? (
                  <Clock
                    className="mr-auto size-3 text-muted-foreground"
                    aria-label={t('quickComments.unknown', 'Delivery unconfirmed')}
                  />
                ) : null}
                {entry?.state !== 'bookmark' ? (
                  <BookmarkAction
                    pinned={entry?.pinned ?? library.pinned.has(item.id)}
                    onClick={() => toggleBookmark(item.id)}
                  />
                ) : null}
                {entry ? (
                  <Action
                    label={t('quickComments.reuse', 'Use in next message')}
                    onClick={() => onReuse(other ? { ...item, location: undefined } : item)}
                  >
                    <CornerUpLeft />
                  </Action>
                ) : (
                  <Action
                    label={t('quickComments.edit', 'Edit comment')}
                    onClick={() => onEdit(item)}
                  >
                    <Pencil />
                  </Action>
                )}
                {!other || entry.state === 'bookmark' ? (
                  <Action
                    label={t('quickComments.remove', 'Remove comment')}
                    destructive
                    onClick={() => (entry ? forgetComment(entry) : onRemove(item.id))}
                  >
                    <Trash2 />
                  </Action>
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
      {!history ? children : null}
    </>
  )
}
