'use client'

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'

import { Notice } from '@/components/ui/notice'
import { afterReading, parseSeen, seenSharesKey, withoutArrived, type SeenShares } from '@/lib/export/arrived-shares'
import type { ShareTabs } from '@/lib/export/share-tabs'
import { catalogEntryHref } from '@/lib/use-case-catalog/path'

const CHANGED = 'marketplace:seen-shares'

function read(ownerTag: string | undefined): string | null {
    try {
        return ownerTag ? window.localStorage.getItem(seenSharesKey(ownerTag)) : null
    } catch {
        return null
    }
}

function write(ownerTag: string, seen: SeenShares): void {
    const next = JSON.stringify(seen)
    if (read(ownerTag) === next) return
    try {
        window.localStorage.setItem(seenSharesKey(ownerTag), next)
    } catch {
        // Without storage there is nothing to tell later.
    }
    window.dispatchEvent(new Event(CHANGED))
}

/** Remembers each complete reading; on every share page, so a share is known before „In Arbeit“ is opened. */
export function useRememberShares(ownerTag: string | undefined, tabs: ShareTabs | undefined): void {
    useEffect(() => {
        if (!ownerTag || !tabs) return
        const keys = (rows: ShareTabs['inProgress']) => rows.map(({ row }) => row.key)
        write(ownerTag, afterReading(parseSeen(read(ownerTag)), { inProgress: keys(tabs.inProgress), published: keys(tabs.published) }))
    }, [ownerTag, tabs])
}

export interface ArrivedShare {
    key: string
    name: string
    href: string
}

export function ArrivedShares({ ownerTag, published }: { ownerTag?: string; published: ShareTabs['published'] }) {
    const raw = useSyncExternalStore(subscribe, () => read(ownerTag), () => null)
    const shares = useMemo(() => {
        const arrived = new Set(parseSeen(raw).arrived)
        return published.flatMap(({ row }): ArrivedShare[] =>
            arrived.has(row.key) ? [{ key: row.key, name: `${row.displayName} ${row.version}`, href: row.packageId ? catalogEntryHref(row.packageId) : '/export/shared' }] : [],
        )
    }, [raw, published])
    const close = useCallback(() => {
        if (ownerTag) write(ownerTag, withoutArrived(parseSeen(read(ownerTag))))
    }, [ownerTag])
    return <ArrivedNotice shares={shares} onClose={close} />
}

const LINK = 'font-medium text-primary underline-offset-2 hover:underline'

export function ArrivedNotice({ shares, onClose }: { shares: ArrivedShare[]; onClose: () => void }) {
    if (shares.length === 0) return null
    const [first] = shares
    return (
        <div className="relative">
            <Notice tone="success" live className="pr-12" title={shares.length === 1 ? `${first.name} steht jetzt im Katalog.` : `${shares.length} Anwendungsfälle stehen jetzt im Katalog:`}>
                {shares.length === 1 ? (
                    <Link href={first.href} className={LINK}>
                        Im Katalog ansehen
                    </Link>
                ) : (
                    <ul>
                        {shares.map((share) => (
                            <li key={share.key}>
                                <Link href={share.href} className={LINK}>
                                    {share.name}
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
            </Notice>
            <button type="button" onClick={onClose} aria-label="Hinweis schließen" className="absolute top-2.5 right-2.5 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                <X aria-hidden className="size-4" />
            </button>
        </div>
    )
}

function subscribe(onChange: () => void): () => void {
    window.addEventListener('storage', onChange)
    window.addEventListener(CHANGED, onChange)
    return () => {
        window.removeEventListener('storage', onChange)
        window.removeEventListener(CHANGED, onChange)
    }
}
