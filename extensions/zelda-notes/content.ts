import type { NotesReply } from '../../src/domain/zelda-notes-protocol'
import { notesChannel, notesRequestSchema } from '../../src/domain/zelda-notes-protocol'
import { allowedWebsite } from './origins'

// A navigation can trigger both document_start and the install-time injection.
const scope = globalThis as typeof globalThis & { zeldaNotesBridgeInstalled?: boolean }
if (window === window.top && allowedWebsite(location.href) && !scope.zeldaNotesBridgeInstalled) {
  scope.zeldaNotesBridgeInstalled = true
  window.addEventListener('message', async (event) => {
    if (event.source !== window || event.origin !== location.origin || !chrome.runtime?.id)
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
      if (!chrome.runtime?.id)
        return
      reply = { channel: notesChannel, direction: 'response', id: request.id, ok: false, error: 'extension-unavailable' }
    }
    window.postMessage(reply, location.origin)
  })
}
