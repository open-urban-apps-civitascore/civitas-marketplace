'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { ListingRefresh } from '@/components/export/listing-refresh'
import { useShareView } from '@/components/export/share-listing-provider'
import type { ShareTab, ShareTabs } from '@/lib/export/share-tabs'
import { cn } from '@/lib/utils'

// Links, not ARIA tabs: each tab has its own address, and browser back moves between them.
// Labels reserve their bold width and counts two digits, so the bar never shifts when counts arrive.

export const SHARE_TAB_LINKS: readonly { tab: ShareTab; label: string; href: string }[] = [
    { tab: 'in-progress', label: 'In Arbeit', href: '/export' },
    { tab: 'published', label: 'Veröffentlicht', href: '/export/shared' },
    { tab: 'ended', label: 'Beendet', href: '/export/ended' },
]

export function activeShareTab(pathname: string): ShareTab | undefined {
    const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
    return SHARE_TAB_LINKS.find((link) => link.href === path)?.tab
}

export interface TabCounts {
    inProgress?: number
    published?: number
}

/** No counts while GitLab is unread or failed: the started shares alone would count too low. */
export function tabCounts(view: {
    enabled: boolean
    draftsReady: boolean
    drafts: number
    rows: unknown[] | null
    error?: string
    counts: ShareTabs['counts']
}): TabCounts | undefined {
    if (!view.draftsReady) return undefined
    if (!view.enabled) return { inProgress: view.drafts }
    if (view.rows === null || view.error) return undefined
    return { inProgress: view.counts.inProgress, published: view.counts.published }
}

const entries = (count: number) => `${count} ${count === 1 ? 'Eintrag' : 'Einträge'}`

function Count({ total }: { total?: number }) {
    return (
        <span className="inline-block min-w-[2ch] text-left text-xs font-normal tabular-nums text-muted-foreground">
            {total !== undefined && (
                <>
                    <span aria-hidden>{total}</span>
                    <span className="sr-only">{`, ${entries(total)}`}</span>
                </>
            )}
        </span>
    )
}

function Label({ text }: { text: string }) {
    return (
        <span className="inline-grid">
            <span className="col-start-1 row-start-1">{text}</span>
            <span aria-hidden className="invisible col-start-1 row-start-1 font-semibold">
                {text}
            </span>
        </span>
    )
}

export function ShareTabsNav({ active, counts, refresh }: { active?: ShareTab; counts?: TabCounts; refresh?: ReactNode }) {
    return (
        // The refresh sits on the bar's line: both bottom borders meet.
        <div className="flex flex-wrap items-end">
        {/* `relative`: the links' offsets are measured from the bar, to scroll the active one into it. */}
        <nav aria-label="Bereiche von Teilen" className="relative min-w-0 flex-1 overflow-x-auto">
            <ul className="flex min-w-max gap-6 border-b">
                {SHARE_TAB_LINKS.map((link) => {
                    const current = link.tab === active
                    return (
                        <li key={link.tab}>
                            {/* Focus ring inside: the scrolling bar would cut one drawn outside. */}
                            <Link
                                href={link.href}
                                aria-current={current ? 'page' : undefined}
                                className={cn(
                                    '-mb-px flex items-baseline gap-1.5 whitespace-nowrap border-b-2 py-2 text-sm transition-colors focus-visible:-outline-offset-2',
                                    current
                                        ? 'border-foreground font-semibold text-foreground'
                                        : 'border-transparent text-muted-foreground hover:text-foreground',
                                )}
                            >
                                <Label text={link.label} />
                                {link.tab === 'in-progress' && <Count total={counts?.inProgress} />}
                                {link.tab === 'published' && <Count total={counts?.published} />}
                            </Link>
                        </li>
                    )
                })}
            </ul>
        </nav>
        {refresh && <div className="flex border-b pb-1.5 pl-6">{refresh}</div>}
        </div>
    )
}

export function ShareTabsBar({ enabled }: { enabled: boolean }) {
    const pathname = usePathname()
    const view = useShareView(enabled)
    const active = activeShareTab(pathname)
    const frame = useRef<HTMLDivElement>(null)

    // scrollLeft, not scrollIntoView: only the bar may scroll, never the page.
    useEffect(() => {
        const link = frame.current?.querySelector<HTMLElement>('[aria-current="page"]')
        const bar = link?.closest('nav')
        if (!link || !bar || bar.scrollWidth <= bar.clientWidth) return
        bar.scrollLeft = Math.max(0, link.offsetLeft - (bar.clientWidth - link.offsetWidth) / 2)
    }, [active])

    const counts = tabCounts({
        enabled,
        draftsReady: view.draftsReady,
        drafts: view.drafts.length,
        rows: view.rows,
        error: view.error,
        counts: view.tabs.counts,
    })
    return (
        <div ref={frame}>
            <ShareTabsNav active={active} counts={counts} refresh={<ListingRefresh enabled={enabled} />} />
        </div>
    )
}
