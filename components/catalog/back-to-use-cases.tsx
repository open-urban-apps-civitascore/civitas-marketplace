'use client'

import { useSyncExternalStore } from 'react'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'

import { CATALOG_QUERY_KEY, catalogHref, readCatalogQuery } from '@/lib/catalog/filter-address'
import { tabStorage } from '@/lib/tab-storage'

/** The link back to the catalogue, with the search and filters it was left with. */
export function BackToUseCases() {
    const query = useSyncExternalStore(subscribe, keptQuery, () => '')
    return <BackToUseCasesView query={query} />
}

export function BackToUseCasesView({ query }: { query: string }) {
    return (
        <Link href={catalogHref(query)} className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft aria-hidden className="size-4" />
            Zurück zu den Anwendungsfällen
        </Link>
    )
}

const subscribe = () => () => {}

const keptQuery = () => readCatalogQuery(tabStorage()?.getItem(CATALOG_QUERY_KEY) ?? null)
