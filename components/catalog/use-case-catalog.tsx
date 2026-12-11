'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { Sparkles } from 'lucide-react'

import { CatalogFilters } from '@/components/catalog/catalog-filters'
import { useCatalogFilters } from '@/components/catalog/use-catalog-filters'
import { UseCaseCard } from '@/components/catalog/use-case-card'
import { Button, buttonClass } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/layout'
import { emptyResult, type EmptyResult } from '@/lib/catalog/empty-result'
import { applyCatalogFilters, type CatalogFilterState } from '@/lib/catalog/facets'
import { buildSearchIndex } from '@/lib/catalog/search'
import type { CatalogSummary } from '@/lib/catalog/types'
import { USE_CASE_FACETS, useCaseSearchText } from '@/lib/use-case-catalog/facets'
import { catalogEntryHref } from '@/lib/use-case-catalog/path'

const keyOf = (entry: CatalogSummary) => entry.id
const FACET_IDS = USE_CASE_FACETS.map((facet) => facet.id)

/**
 * The use-case catalogue as the clickdummy shows it: search and filters on
 * one bar, the result count, the cards. Filtering runs in the browser, over
 * the rows the page already has: the whole catalogue is one index file.
 *
 * Search and filters live in the address (`?q=baum&kategorie=umwelt-klima`).
 */
export function UseCaseCatalog({
    entries,
    installedIds,
    assistant = false,
}: {
    entries: CatalogSummary[]
    /** Catalogue ids already installed in this instance. */
    installedIds: string[]
    /** Whether this instance has the assistant, to offer it when a search finds nothing. */
    assistant?: boolean
}) {
    const [filters, setFilters] = useCatalogFilters(FACET_IDS)
    const installed = useMemo(() => new Set(installedIds), [installedIds])

    // Built once per list, not per keystroke: typing then costs one substring
    // check per word per entry instead of a walk over nested objects.
    const index = useMemo(() => buildSearchIndex(entries, keyOf, useCaseSearchText), [entries])
    const list = useMemo(() => ({ entries, facets: USE_CASE_FACETS, state: filters, index, keyOf }), [entries, filters, index])
    const shown = useMemo(() => applyCatalogFilters(list), [list])

    return (
        <div className="flex flex-col gap-6">
            <CatalogFilters
                value={filters}
                onChange={setFilters}
                facets={USE_CASE_FACETS}
                entries={entries}
                searchIndex={index}
                keyOf={keyOf}
                searchPlaceholder="Anwendungsfall suchen …"
            />

            <p className="text-sm text-muted-foreground">
                <span className="font-semibold text-foreground">{shown.length}</span> von {entries.length}
            </p>

            {shown.length > 0 ? (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                    {shown.map((entry) => (
                        <UseCaseCard key={entry.id} entry={entry} href={catalogEntryHref(entry.id)} installed={installed.has(entry.id)} />
                    ))}
                </div>
            ) : entries.length > 0 ? (
                <NothingFound result={emptyResult(list)} assistant={assistant && filters.search.trim() !== ''} onReset={setFilters} />
            ) : (
                <EmptyState>Der Katalog enthält noch keine Anwendungsfälle.</EmptyState>
            )}
        </div>
    )
}

function NothingFound({ result, assistant, onReset }: { result: EmptyResult; assistant: boolean; onReset: (next: CatalogFilterState) => void }) {
    return (
        <EmptyState
            action={
                <div className="flex flex-wrap justify-center gap-2">
                    <Button onClick={() => onReset(result.reset.state)}>{result.reset.label}</Button>
                    {assistant && (
                        <Link href="/assistent" className={buttonClass('secondary')}>
                            <Sparkles aria-hidden className="size-4" />
                            Assistent fragen
                        </Link>
                    )}
                </div>
            }
        >
            <span className="mb-1 block break-words text-base font-medium text-foreground">{result.title}</span>
            {result.hint}
        </EmptyState>
    )
}
