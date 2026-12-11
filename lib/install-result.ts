import type { InstallOutcome } from '@/lib/install-actions'
import { isRecord } from '@/lib/guards'

/** The last install's result, kept for this tab: „Installiert“ shows it on the new card. */
export const INSTALL_RESULT_KEY = 'marketplace.install-result.v1'

/** „Installiert“, opened at what was just installed. */
export const newInstallationHref = (installationId: string) => `/installed?new=${encodeURIComponent(installationId)}`

/** Best effort: without it the card is still marked „Neu“. */
export function keepInstallOutcome(storage: Pick<Storage, 'setItem'> | undefined, installationId: string, outcome: InstallOutcome): void {
    try {
        storage?.setItem(INSTALL_RESULT_KEY, JSON.stringify({ installationId, outcome }))
    } catch {
        // Full or blocked storage.
    }
}

export function readInstallOutcome(raw: string | null, installationId: string): InstallOutcome | undefined {
    if (!raw) return undefined
    try {
        const kept: unknown = JSON.parse(raw)
        if (!isRecord(kept) || kept.installationId !== installationId || !isRecord(kept.outcome)) return undefined
        const { title, version, counts, steps } = kept.outcome
        return typeof title === 'string' && typeof version === 'string' && Array.isArray(counts) && Array.isArray(steps)
            ? (kept.outcome as unknown as InstallOutcome)
            : undefined
    } catch {
        return undefined
    }
}
