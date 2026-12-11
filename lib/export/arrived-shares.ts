import { isRecord } from '@/lib/guards'

/** What this browser last saw of the shares, to tell which one reached the catalogue since. Row keys. */
export interface SeenShares {
    waiting: string[]
    /** In the catalogue meanwhile, until the person closes the notice. */
    arrived: string[]
}

export const NOTHING_SEEN: SeenShares = { waiting: [], arrived: [] }

export const seenSharesKey = (ownerTag: string) => `marketplace.seen-shares.v1:${ownerTag}`

export function afterReading(seen: SeenShares, now: { inProgress: readonly string[]; published: readonly string[] }): SeenShares {
    const published = new Set(now.published)
    return { waiting: [...now.inProgress], arrived: [...new Set([...seen.arrived, ...seen.waiting])].filter((key) => published.has(key)) }
}

export const withoutArrived = (seen: SeenShares): SeenShares => ({ ...seen, arrived: [] })

export function parseSeen(raw: string | null): SeenShares {
    if (!raw) return NOTHING_SEEN
    try {
        const kept: unknown = JSON.parse(raw)
        const keys = (value: unknown) => (Array.isArray(value) ? value.filter((key) => typeof key === 'string') : [])
        return isRecord(kept) ? { waiting: keys(kept.waiting), arrived: keys(kept.arrived) } : NOTHING_SEEN
    } catch {
        return NOTHING_SEEN
    }
}
