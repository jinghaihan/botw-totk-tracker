import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createStorageProtection } from '@/composables/storage-protection'
import { createProfile, db, putAnnotation } from '@/storage/profiles'

let protection: ReturnType<typeof createStorageProtection>
const persist = vi.fn(async () => true)
const persisted = vi.fn(async () => false)

beforeEach(async () => {
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', new EventTarget())
  vi.stubGlobal('navigator', { storage: { persist, persisted } })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() })
  persist.mockClear()
  persisted.mockClear()
  protection = createStorageProtection()
  await db.open()
})
afterEach(async () => {
  protection.stop()
  await db.delete()
  vi.unstubAllGlobals()
})

describe('storage protection', () => {
  it('requests persistence on startup without a profile and verifies the result', async () => {
    persisted.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    protection.start()
    await vi.waitFor(() => expect(protection.persistent.value).toBe(true))
    expect(persist).toHaveBeenCalledOnce()
    expect(persisted).toHaveBeenCalledTimes(2)
  })

  it('does not repeat an already granted request', async () => {
    persisted.mockResolvedValueOnce(true).mockResolvedValueOnce(true)
    protection.start()
    await vi.waitFor(() => expect(protection.persistent.value).toBe(true))
    expect(persist).not.toHaveBeenCalled()
  })

  it('keeps the last readable copy after data disappears and reports failed storage', async () => {
    const profile = await createProfile('botw', 'Recovery', 'master')
    protection.start()
    await putAnnotation({ profileId: profile.id, pointId: 'korok:R22', status: 'complete', updatedAt: new Date().toISOString() })
    await vi.waitFor(() => expect(protection.memory.value?.annotations).toHaveLength(1))
    expect(protection.persistent.value).toBe(false)
    await db.transaction('rw', db.profiles, db.annotations, async () => {
      await db.profiles.clear()
      await db.annotations.clear()
    })
    await vi.waitFor(() => expect(protection.missing.value).toBe(true))
    expect(protection.pending.value).toBe(false)
    expect(protection.memory.value?.annotations[0]?.pointId).toBe('korok:R22')
    expect(protection.memory.value?.profiles[0]?.name).toBe('Recovery')
    protection.failed()
    expect(protection.databaseError.value).toBe(true)
    expect(protection.memory.value?.annotations).toHaveLength(1)
  })
})
