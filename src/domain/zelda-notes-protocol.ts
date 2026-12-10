import { z } from 'zod'
import { parseZeldaNotesSnapshot } from './zelda-notes'

export const notesChannel = 'wilds-atlas:zelda-notes:v1'
export const notesCommands = ['status', 'login', 'read-progress', 'logout'] as const
export type NotesCommand = typeof notesCommands[number]
export const notesErrors = ['extension-unavailable', 'client-not-configured', 'consent-required', 'login-required', 'login-cancelled', 'login-expired', 'invalid-callback', 'busy', 'timeout', 'network-error', 'auth-error', 'helper-unavailable', 'notes-unavailable', 'invalid-progress', 'invalid-response'] as const
export type NotesErrorCode = typeof notesErrors[number]

export class NotesConnectionError extends Error {
  constructor(public readonly code: NotesErrorCode) {
    super(code)
    this.name = 'NotesConnectionError'
  }
}

export const notesRequestSchema = z.object({
  channel: z.literal(notesChannel),
  direction: z.literal('request'),
  id: z.uuid(),
  command: z.enum(notesCommands),
  allowAuthenticationHelper: z.boolean().optional(),
}).strict()
export type NotesRequest = z.infer<typeof notesRequestSchema>
export interface NotesStatus { configured: boolean, authenticated: boolean, authenticating: boolean, error?: NotesErrorCode }
export type NotesReply = { channel: typeof notesChannel, direction: 'response', id: string } & (
  | { ok: true, data: unknown }
  | { ok: false, error: NotesErrorCode }
)

export function parseNotesResult(command: NotesCommand, input: unknown) {
  if (command === 'read-progress')
    return parseZeldaNotesSnapshot(input)
  return z.object({ configured: z.boolean(), authenticated: z.boolean(), authenticating: z.boolean(), error: z.enum(notesErrors).optional() }).strict().parse(input)
}
