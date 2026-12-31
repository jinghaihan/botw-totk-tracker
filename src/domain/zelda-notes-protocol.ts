import { z } from 'zod'
import { parseZeldaNotesSnapshot } from './zelda-notes'

export const notesChannel = 'zelda-notes:bridge:v1'
export const notesCommands = ['status', 'login', 'read-progress', 'logout'] as const
export type NotesCommand = typeof notesCommands[number]
export const notesErrors = ['extension-unavailable', 'extension-outdated', 'client-not-configured', 'consent-required', 'login-required', 'login-cancelled', 'login-expired', 'invalid-callback', 'busy', 'timeout', 'network-error', 'auth-error', 'helper-unavailable', 'notes-unavailable', 'invalid-progress', 'invalid-response'] as const
export type NotesErrorCode = typeof notesErrors[number]

export class NotesConnectionError extends Error {
  constructor(public readonly code: NotesErrorCode) {
    super(code)
    this.name = 'NotesConnectionError'
  }
}

const requestEnvelope = z.object({
  channel: z.literal(notesChannel),
  direction: z.literal('request'),
  id: z.uuid(),
}).strict()
const accountId = z.string().trim().min(1).max(256)
export const notesRequestSchema = z.discriminatedUnion('command', [
  requestEnvelope.extend({ command: z.literal('status') }),
  requestEnvelope.extend({ command: z.literal('login'), allowAuthenticationHelper: z.boolean().optional() }),
  requestEnvelope.extend({ command: z.literal('read-progress'), accountId, game: z.enum(['botw', 'totk']).optional() }),
  requestEnvelope.extend({ command: z.literal('logout'), accountId }),
])
export type NotesRequest = z.infer<typeof notesRequestSchema>
export interface NotesAccount { id: string, nickname: string }
export interface NotesStatus { supportsTotk?: boolean, configured: boolean, authenticated: boolean, authenticating: boolean, accounts: NotesAccount[], error?: NotesErrorCode }
export type NotesReply = { channel: typeof notesChannel, direction: 'response', id: string } & (
  | { ok: true, data: unknown }
  | { ok: false, error: NotesErrorCode }
)

export function parseNotesResult(command: NotesCommand, input: unknown) {
  if (command === 'read-progress')
    return parseZeldaNotesSnapshot(input)
  return z.object({ supportsTotk: z.boolean().optional(), configured: z.boolean(), authenticated: z.boolean(), authenticating: z.boolean(), accounts: z.array(z.object({ id: accountId, nickname: z.string().min(1).max(256) }).strict()).default([]), error: z.enum(notesErrors).optional() }).strict().parse(input)
}
