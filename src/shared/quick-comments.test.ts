import { describe, expect, it } from 'vitest'
import { createQuickComments } from './quick-comments'

describe('quick comments delivery', () => {
  it('keeps edits and comments created while a prompt is in flight', () => {
    const comments = createQuickComments()
    const first = comments.add('terminal:one', 'selected passage', 'first note')
    const prepared = comments.prepare('terminal:one', 'next request')

    expect(prepared.text).toContain('next request')
    expect(prepared.text).toContain('> selected passage\n\nfirst note')

    comments.edit('terminal:one', first.id, 'edited while sending')
    const later = comments.add('terminal:one', 'another passage', 'second note')
    prepared.acknowledge()

    expect(comments.list('terminal:one')).toEqual([
      { id: first.id, quote: 'selected passage', body: 'edited while sending', revision: 1 },
      later
    ])
  })

  it('makes duplicate acknowledgements harmless and protects a replacement comment', () => {
    const comments = createQuickComments()
    const old = comments.add('chat:one', 'the same passage', 'old note')
    const prepared = comments.prepare('chat:one', 'continue')

    comments.remove('chat:one', old.id)
    const replacement = comments.add('chat:one', 'the same passage', 'new note')
    prepared.acknowledge()
    prepared.acknowledge()

    expect(comments.list('chat:one')).toEqual([replacement])
  })

  it('does not consume comments for a slash command', () => {
    const comments = createQuickComments()
    const note = comments.add('terminal:one', 'selected passage', 'check this')
    const prepared = comments.prepare('terminal:one', '  /clear')

    expect(prepared.text).toBe('  /clear')
    prepared.acknowledge()
    expect(comments.list('terminal:one')).toEqual([note])
  })

  it('isolates the same quote and comment across sessions', () => {
    const comments = createQuickComments()
    const one = comments.add('terminal:one', 'shared quote', 'first session')
    const two = comments.add('terminal:two', 'shared quote', 'second session')
    const prepared = comments.prepare('terminal:one', 'next request')

    expect(prepared.text).toContain('first session')
    expect(prepared.text).not.toContain('second session')
    prepared.acknowledge()
    expect(comments.list('terminal:one')).toEqual([])
    expect(comments.list('terminal:two')).toEqual([two])
    expect(one.id).not.toBe(two.id)
  })

  it('turns each quote line into a markdown quote and strips terminal controls', () => {
    const comments = createQuickComments()
    comments.add(
      'chat:one',
      'first\r\nsecond\rthird\u2028fourth\u2029fifth',
      'note\u0000\u001b\u007f\u0085 text'
    )
    const prepared = comments.prepare('chat:one', '')

    expect(prepared.text).toBe('> first\n> second\n> third\n> fourth\n> fifth\n\nnote  text')
  })

  it('rejects empty comments and ignores edits that would erase a saved note', () => {
    const comments = createQuickComments()

    expect(() => comments.add('chat:one', 'selected passage', '   ')).toThrow(RangeError)
    const note = comments.add('chat:one', 'selected passage', 'saved note')
    comments.edit('chat:one', note.id, '\n \t')

    expect(comments.list('chat:one')).toEqual([note])
  })
})
