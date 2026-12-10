import type { CatalogPoint, GameMode } from '@/domain/game'
import type { ZeldaNotesMapping, ZeldaNotesSnapshot } from '@/domain/zelda-notes'
import { mapZeldaNotesProgress } from '@/domain/zelda-notes'
import { NotesConnectionError } from '@/domain/zelda-notes-protocol'
import { planZeldaNotesSync } from '@/domain/zelda-notes-sync'
import { db } from './profiles'

export interface ZeldaNotesSyncInput {
  profileId: string
  accountId: string
  mode: GameMode
  snapshot: ZeldaNotesSnapshot
  mapping: ZeldaNotesMapping
  catalog: CatalogPoint[]
}

export function applyZeldaNotesProgress(input: ZeldaNotesSyncInput) {
  return db.transaction('rw', db.profiles, db.annotations, async () => {
    const profile = await db.profiles.get(input.profileId)
    // A rebind, deletion or mode change during the request invalidates its result.
    if (!profile || profile.game !== 'botw' || profile.mode !== input.mode || profile.zeldaNotesAccountId !== input.accountId || (input.snapshot.mode !== 'unknown' && input.snapshot.mode !== profile.mode))
      throw new NotesConnectionError('invalid-progress')
    const mapped = mapZeldaNotesProgress(input.snapshot, input.mapping, input.catalog)
    if (mapped.issues.some(issue => issue.reason === 'unexpected-flag-length') || !Object.keys(mapped.completion).length)
      throw new NotesConnectionError('invalid-progress')
    const syncedAt = new Date().toISOString()
    const annotations = await db.annotations.where('profileId').equals(profile.id).toArray()
    const plan = planZeldaNotesSync(mapped, input.catalog, annotations, profile.id, syncedAt)
    if (!plan.upsert.length)
      throw new NotesConnectionError('invalid-progress')
    await db.annotations.bulkDelete(plan.remove.map(id => [profile.id, id]))
    await db.annotations.bulkPut(plan.upsert)
    await db.profiles.update(profile.id, { updatedAt: syncedAt, zeldaNotesSyncedAt: syncedAt })
    return syncedAt
  })
}
