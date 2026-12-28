import { useState } from 'react'
import { Clock, MessageSquare, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import type { QuickComment } from '#shared/quick-comments'

type Props = {
  open: boolean
  setOpen: (open: boolean) => void
  comments: readonly QuickComment[]
  onEdit: (id: string) => void
  onRemove: (id: string) => void
  prompt: string
  setPrompt: (prompt: string) => void
  pasting: boolean
  pendingItems: ReadonlySet<QuickComment>
  pending: boolean
  submitted: boolean
  pasteStatus: 'pasted' | 'refused' | 'unknown' | null
  onCheck: () => Promise<void>
  canPaste: boolean
  onCopy: () => void
  onSubmit: () => void
  onPaste: () => void
  onReset: () => void
  shouldKeepFocus: () => boolean
}

export function TerminalQuickCommentsReview({
  open,
  setOpen,
  comments,
  onEdit,
  onRemove,
  prompt,
  setPrompt,
  pasting,
  pending,
  pendingItems,
  submitted,
  pasteStatus,
  onCheck,
  canPaste,
  onCopy,
  onSubmit,
  onPaste,
  onReset,
  shouldKeepFocus
}: Props): React.JSX.Element {
  const t = useTranslate()
  const title = t('components.terminal.quickComments.count', 'Comments ({{count}})', {
    count: comments.length
  })
  const close = t('common.close', 'Close')
  const [checking, setChecking] = useState(false)
  const [checked, setChecked] = useState(false)
  const slash = prompt.trimStart().startsWith('/')
  return (
    <div className="absolute right-2 bottom-2 z-20 flex rounded-md bg-popover shadow-floating">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" size="xs" variant="outline" aria-label={title}>
            <MessageSquare />
            {comments.length}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          side="top"
          tone="panel"
          className="w-80 max-w-[calc(100vw-2rem)]"
          onCloseAutoFocus={(event) => {
            if (shouldKeepFocus()) {
              event.preventDefault()
            }
          }}
        >
          <div className="grid gap-2 p-2">
            <div className="flex items-center justify-between pl-1.5">
              <h3 className="text-sm font-medium">{title}</h3>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={close}
                    onClick={() => setOpen(false)}
                  >
                    <X />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{close}</TooltipContent>
              </Tooltip>
            </div>
            <CommentList
              pendingItems={pendingItems}
              comments={comments}
              onEdit={onEdit}
              onRemove={onRemove}
            />
            {pending ? (
              <>
                <p className="text-xs text-muted-foreground" role="status">
                  {pasteStatus === 'unknown'
                    ? t(
                        'components.terminal.quickComments.unknown',
                        'Check the terminal. The paste may have completed.'
                      )
                    : submitted
                      ? t(
                          'components.terminal.quickComments.submitted',
                          'Waiting for the prompt to appear in the agent history.'
                        )
                      : t(
                          'components.terminal.quickComments.pasted',
                          'Review the prompt in the terminal and press Enter there. Comments stay here until the prompt appears in the agent history.'
                        )}
                </p>
                {checked && !checking ? (
                  <p className="text-xs text-muted-foreground" role="status">
                    {t(
                      'components.terminal.quickComments.unconfirmed',
                      'The submitted prompt has yet to be verified.'
                    )}
                  </p>
                ) : null}
                <div className="flex flex-wrap justify-end gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={checking || pasting}
                    onClick={() => {
                      setChecked(false)
                      onReset()
                    }}
                  >
                    {t('components.terminal.quickComments.allowPaste', 'Allow another paste')}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={checking || pasting}
                    onClick={() => {
                      setChecking(true)
                      void onCheck()
                        .catch(() => {})
                        .finally(() => {
                          setChecking(false)
                          setChecked(true)
                        })
                    }}
                  >
                    {t('components.terminal.quickComments.check', 'Check history')}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <CommentPrompt
                  prompt={prompt}
                  setPrompt={setPrompt}
                  canPaste={canPaste}
                  pasting={pasting}
                  slash={slash}
                  hasComments={comments.length > 0}
                  onSubmit={onSubmit}
                />
                {slash ? (
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'components.terminal.quickComments.slash',
                      'Use slash commands from the terminal.'
                    )}
                  </p>
                ) : null}
                {pasteStatus === 'refused' ? (
                  <p className="text-xs text-muted-foreground" role="alert">
                    {t(
                      'components.terminal.quickComments.refused',
                      'Could not verify an active agent input. Comments were kept.'
                    )}
                  </p>
                ) : null}
                <div className="flex flex-wrap justify-end gap-1">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={onCopy}
                    disabled={slash || !comments.length}
                  >
                    {t('components.terminal.quickComments.copy', 'Copy')}
                  </Button>
                  {canPaste ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={pasting || slash || !comments.length}
                      onClick={() => {
                        setChecked(false)
                        onPaste()
                      }}
                    >
                      {t('components.terminal.quickComments.paste', 'Paste prompt with comments')}
                    </Button>
                  ) : null}
                </div>
              </>
            )}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}

function CommentPrompt({
  prompt,
  setPrompt,
  canPaste,
  pasting,
  onSubmit,
  slash,
  hasComments
}: Pick<Props, 'prompt' | 'setPrompt' | 'canPaste' | 'pasting' | 'onSubmit'> & {
  slash: boolean
  hasComments: boolean
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <Textarea
      rows={2}
      value={prompt}
      onKeyDown={(event) => {
        if (
          event.key === 'Enter' &&
          !event.nativeEvent.isComposing &&
          !event.shiftKey &&
          !event.altKey &&
          !event.metaKey &&
          !event.ctrlKey &&
          canPaste
        ) {
          event.preventDefault()
          event.stopPropagation()
          if (!pasting && !slash && !event.repeat && hasComments) {
            onSubmit()
          }
        }
      }}
      onChange={(event) => setPrompt(event.currentTarget.value)}
      aria-label={t('components.terminal.quickComments.prompt', 'Next prompt')}
      placeholder={t('components.terminal.quickComments.promptPlaceholder', 'Optional next prompt')}
    />
  )
}

function CommentList({
  pendingItems,
  comments,
  onEdit,
  onRemove
}: Pick<Props, 'pendingItems' | 'comments' | 'onEdit' | 'onRemove'>): React.JSX.Element {
  const t = useTranslate()
  const remove = t('components.terminal.quickComments.remove', 'Remove comment')
  return (
    <ul className="scrollbar-sleek grid max-h-44 gap-1 overflow-y-auto">
      {comments.map((comment) => (
        <li key={comment.id} className="flex items-center gap-1">
          {pendingItems.has(comment) ? (
            <Clock
              className="size-3 shrink-0 text-muted-foreground"
              aria-label={t(
                'components.terminal.quickComments.submitted',
                'Waiting for the prompt to appear in the agent history.'
              )}
            />
          ) : null}
          <button
            type="button"
            className="grid min-w-0 flex-1 rounded-md p-1.5 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => onEdit(comment.id)}
          >
            <span className="truncate font-mono text-xs text-muted-foreground">
              {comment.quote}
            </span>
            <span className="truncate text-sm">{comment.body}</span>
          </button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost-muted-destructive"
                size="icon-sm"
                type="button"
                aria-label={remove}
                onClick={() => onRemove(comment.id)}
              >
                <Trash2 />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{remove}</TooltipContent>
          </Tooltip>
        </li>
      ))}
    </ul>
  )
}
