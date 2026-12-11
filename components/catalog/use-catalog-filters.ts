'use client'

import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'

import type { CatalogFilterState } from '@/lib/catalog/facets'
import { addressArrived, filtersChanged, filtersFromQuery, filtersToQuery, keepCatalogQuery, openAt } from '@/lib/catalog/filter-address'
import { tabStorage } from '@/lib/tab-storage'

/**
 * Search and filters, kept in the address: back, a reload and a shared link
 * show the same list. `facetIds` has to be a constant list.
 */
export function useCatalogFilters(facetIds: readonly string[]) {
    const params = useSearchParams()
    const query = filtersToQuery(filtersFromQuery(params, facetIds), facetIds)
    const [list, setList] = useState(() => openAt(query, facetIds))
    if (query !== list.seen) setList(addressArrived(list, query, facetIds))

    useEffect(() => keepCatalogQuery(tabStorage(), query), [query])

    const change = useCallback(
        (next: CatalogFilterState) => {
            setList((shown) => filtersChanged(shown, next, facetIds))
            try {
                window.history.replaceState(null, '', `${window.location.pathname}${filtersToQuery(next, facetIds)}`)
            } catch {
                // Safari limits how often an address may change; the list is right all the same.
            }
        },
        [facetIds],
    )

    return [list.filters, change] as const
}
