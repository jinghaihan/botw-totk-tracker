import type { CatalogPoint, GameMode } from '@/domain/game'
import type { ZeldaNotesMapping, ZeldaNotesSnapshot } from '@/domain/zelda-notes'
import type { ZeldaNotesConflict, ZeldaNotesSyncDecision } from '@/domain/zelda-notes-sync'
import { mapZeldaNotesProgress } from '@/domain/zelda-notes'
import { NotesConnectionError } from '@/domain/zelda-notes-protocol'
import { planZeldaNotesSync, sameZeldaNotesConflicts } from '@/domain/zelda-notes-sync'
import { db } from './profiles'

export interface ZeldaNotesSyncInput {
  profileId: string
  accountId: string
  mode: GameMode
  snapshot: ZeldaNotesSnapshot
  mapping: ZeldaNotesMapping
  catalog: CatalogPoint[]
}

export type ZeldaNotesSyncResult = { state: 'synced', syncedAt: string } | { state: 'conflicts', profileName: string, conflicts: ZeldaNotesConflict[] }

export function applyZeldaNotesProgress(input: ZeldaNotesSyncInput, decision?: ZeldaNotesSyncDecision): Promise<ZeldaNotesSyncResult> {
  return db.transaction('rw', db.profiles, db.annotations, async () => {
    const profile = await db.profiles.get(input.profileId)
    // A rebind, deletion or mode change during the request invalidates its result.
    if (!profile || profile.game !== input.snapshot.game || input.mapping.game !== profile.game || profile.mode !== input.mode || profile.zeldaNotesAccountId !== input.accountId || (input.snapshot.mode !== 'unknown' && input.snapshot.mode !== profile.mode))
      throw new NotesConnectionError('invalid-progress')
    const mapped = mapZeldaNotesProgress(input.snapshot, input.mapping, input.catalog)
    if (mapped.issues.some(issue => issue.reason === 'unexpected-flag-length'))
      throw new NotesConnectionError('invalid-progress')
    const syncedAt = new Date().toISOString()
    const annotations = await db.annotations.where('profileId').equals(profile.id).toArray()
    const plan = planZeldaNotesSync(mapped, input.catalog, annotations, profile.id, syncedAt, { snapshot: profile.snapshot, adoptOfficial: decision?.adoptOfficial })
    if (!plan.coveredCount)
      throw new NotesConnectionError('invalid-progress')
    // Recompute inside the write transaction: a stale review must never authorize
    // clearing progress that changed while the confirmation dialog was open.
    if (plan.conflicts.length && (!decision || !sameZeldaNotesConflicts(plan.conflicts, decision.reviewed)))
      return { state: 'conflicts', profileName: profile.name, conflicts: plan.conflicts }
    await db.annotations.bulkDelete(plan.remove.map(id => [profile.id, id]))
    await db.annotations.bulkPut(plan.upsert)
    await db.profiles.update(profile.id, { updatedAt: syncedAt, zeldaNotesSyncedAt: syncedAt })
    return { state: 'synced', syncedAt }
  })
}
