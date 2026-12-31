import type { GameId } from '@/domain/game'
import type { ZeldaNotesSnapshot } from '@/domain/zelda-notes'
import type { NotesCommand, NotesReply, NotesStatus } from '@/domain/zelda-notes-protocol'
import { useEventListener } from '@vueuse/core'
import { notesChannel, NotesConnectionError, notesErrors, notesRequestSchema, parseNotesResult } from '@/domain/zelda-notes-protocol'

/** This bridge only returns data. It never imports, maps, or persists progress. */
export function createZeldaNotesConnection(target: Window = window) {
  async function request(command: NotesCommand, options: { allowAuthenticationHelper?: boolean, accountId?: string, game?: GameId } = {}) {
    const id = crypto.randomUUID()
    const message = notesRequestSchema.parse({ channel: notesChannel, direction: 'request', id, command, ...options })
    const timeout = command === 'status' ? 2000 : command === 'login' ? 10 * 60_000 : 120_000
    return new Promise<unknown>((resolve, reject) => {
      let probing = false
      const stopListening = useEventListener(target, 'message', receive)
      const timer = setTimeout(() => finish(new NotesConnectionError(command === 'status' ? 'extension-unavailable' : 'timeout')), timeout)
      function finish(error?: Error, value?: unknown) {
        clearTimeout(timer)
        stopListening()
        if (error)
          reject(error)
        else resolve(value)
      }
      function receive(event: MessageEvent) {
        if (event.source !== target || event.origin !== target.location.origin)
          return
        const data = event.data as Partial<NotesReply> | undefined
        if (!data || data.channel !== notesChannel || data.direction !== 'response' || data.id !== id)
          return
        if (data.ok === false) {
          // An invalidated 0.1.0 script can reply before the newly installed
          // bridge. Give status its normal timeout and never replay a user action.
          if (data.error === 'extension-unavailable') {
            if (command !== 'status' && !probing) {
              probing = true
              void request('status').catch(() => finish(new NotesConnectionError('extension-unavailable')))
            }
            return
          }
          finish(new NotesConnectionError(notesErrors.includes(data.error!) ? data.error! : 'invalid-response'))
          return
        }
        try {
          if (data.ok !== true)
            throw new Error('Invalid extension response')
          finish(undefined, parseNotesResult(command, data.data))
        }
        catch { finish(new NotesConnectionError('invalid-response')) }
      }
      target.postMessage(message, target.location.origin)
    })
  }
  return Object.freeze({
    status: () => request('status') as Promise<NotesStatus>,
    login: (options: { allowAuthenticationHelper: boolean }) => request('login', options) as Promise<NotesStatus>,
    async readProgress(options: { accountId: string, game?: GameId }) {
      const snapshot = await request('read-progress', options) as ZeldaNotesSnapshot
      if (snapshot.game !== (options.game ?? 'botw'))
        throw new NotesConnectionError('invalid-progress')
      return snapshot
    },
    logout: (options: { accountId: string }) => request('logout', options) as Promise<NotesStatus>,
  })
}

declare global {
  interface Window { zeldaNotes: ReturnType<typeof createZeldaNotesConnection> }
}
