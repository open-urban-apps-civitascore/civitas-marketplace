'use client'

import { useEffect, useRef } from 'react'
import { RefreshCw } from 'lucide-react'

import { useShareView } from '@/components/export/share-listing-provider'
import { Button } from '@/components/ui/button'
import { timeOf } from '@/lib/export/dates'

const CLOCK = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })

/** As long as the server answers with the same reading (`/api/shares`): asked earlier, it would show nothing new. */
export const REREAD_AFTER_MS = 60_000

/** Whether a return to the page reads the lists again. `askedAt`: when the page last asked by itself. */
export function rereadDue({ readAt, askedAt, pending, now }: { readAt?: number; askedAt?: number; pending: boolean; now: number }): boolean {
    if (pending) return false
    return now - Math.max(readAt ?? -Infinity, askedAt ?? -Infinity) >= REREAD_AFTER_MS
}

/** Back from GitLab in another tab or window: the lists are read again, so nobody has to look for the button. */
export function useRereadOnReturn(enabled: boolean, readAt: string | undefined, pending: boolean, reread: () => void) {
    const askedAt = useRef<number | undefined>(undefined)
    useEffect(() => {
        if (!enabled) return
        const back = () => {
            if (document.visibilityState !== 'visible') return
            const now = Date.now()
            if (!rereadDue({ readAt: timeOf(readAt), askedAt: askedAt.current, pending, now })) return
            askedAt.current = now
            reread()
        }
        document.addEventListener('visibilitychange', back)
        window.addEventListener('focus', back)
        return () => {
            document.removeEventListener('visibilitychange', back)
            window.removeEventListener('focus', back)
        }
    }, [enabled, readAt, pending, reread])
}

/** While a share waits for the catalogue team, an open page reads once a minute, so the arrival shows by itself. */
export function useRereadWhileWaiting(waiting: boolean, reread: () => void) {
    useEffect(() => {
        if (!waiting) return
        const timer = setInterval(() => {
            if (document.visibilityState === 'visible') reread()
        }, REREAD_AFTER_MS)
        return () => clearInterval(timer)
    }, [waiting, reread])
}

/** The time of the last reading and the button; server-renderable, for the bar and its tests. */
export function ListingRefreshView({ readAt, pending, onReload }: { readAt?: string | number; pending: boolean; onReload: () => void }) {
    return (
        <div className="flex shrink-0 items-center gap-3">
            {readAt !== undefined && <span className="text-xs text-muted-foreground">Stand {CLOCK.format(new Date(readAt))}</span>}
            <Button icon={RefreshCw} pending={pending} onClick={onReload}>
                Aktualisieren
            </Button>
        </div>
    )
}

/**
 * „Stand 14:32“ and „Aktualisieren“ at the end of the tab bar: one place to
 * ask GitLab again, instead of a button per row. Nothing for a person who may
 * not see what was submitted.
 */
export function ListingRefresh({ enabled }: { enabled: boolean }) {
    const view = useShareView(enabled)
    useRereadOnReturn(enabled, view.readAt, view.pending, view.reread)
    if (!enabled) return null
    return <ListingRefreshView readAt={view.readAt ?? undefined} pending={view.pending} onReload={view.reload} />
}
