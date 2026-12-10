import type { NotesReply } from '../../src/domain/zelda-notes-protocol'
import { notesChannel, notesRequestSchema } from '../../src/domain/zelda-notes-protocol'
import { allowedWebsite } from './origins'

if (window === window.top && allowedWebsite(location.href)) {
  window.addEventListener('message', async (event) => {
    if (event.source !== window || event.origin !== location.origin)
      return
    const result = notesRequestSchema.safeParse(event.data)
    if (!result.success)
      return
    const request = result.data
    let reply: NotesReply
    try {
      reply = await chrome.runtime.sendMessage(request)
    }
    catch {
      reply = { channel: notesChannel, direction: 'response', id: request.id, ok: false, error: 'extension-unavailable' }
    }
    window.postMessage(reply, location.origin)
  })
}
