import { describe, expect, it } from 'vitest'

import { REREAD_AFTER_MS, rereadDue } from '@/components/export/listing-refresh'

const READ = Date.parse('2026-12-10T19:26:00Z')
const later = (ms: number) => READ + REREAD_AFTER_MS + ms

describe('reading the lists again on the way back to the page', () => {
    it('waits for a minute, as the server answers with the same reading until then', () => {
        expect(REREAD_AFTER_MS).toBe(60_000)
        expect(rereadDue({ readAt: READ, pending: false, now: later(-1) })).toBe(false)
        expect(rereadDue({ readAt: READ, pending: false, now: later(0) })).toBe(true)
    })

    it('asks once, not for every sign of the return', () => {
        expect(rereadDue({ readAt: READ, askedAt: later(0), pending: false, now: later(100) })).toBe(false)
    })

    it('waits while a reading is under way', () => {
        expect(rereadDue({ readAt: READ, pending: true, now: later(0) })).toBe(false)
    })

    it('tries again after a reading that failed', () => {
        expect(rereadDue({ pending: false, now: READ })).toBe(true)
    })
})
