import type { CatalogFilterState } from '@/lib/catalog/facets'

/** The search's parameter; every filter uses its own id. */
export const SEARCH_PARAM = 'q'

export const CATALOG_PATH = '/use-cases'

/** Where the tab keeps the list's last query, for the link back from an entry. */
export const CATALOG_QUERY_KEY = 'marketplace.catalog-query.v1'

// Values are joined by a bare comma; the one inside a name („Stadt X, Amt Y“) is followed by a space.
const SEPARATOR = /,(?!\s)/

export function filtersFromQuery(query: Pick<URLSearchParams, 'get'>, facetIds: readonly string[]): CatalogFilterState {
    const facets: CatalogFilterState['facets'] = {}
    for (const id of facetIds) {
        const values = (query.get(id) ?? '').split(SEPARATOR).map((value) => value.trim()).filter(Boolean)
        if (values.length) facets[id] = values
    }
    return { search: query.get(SEARCH_PARAM) ?? '', facets }
}

/** '' when nothing is set, else `?q=baum&kategorie=umwelt-klima,energie-netze`. */
export function filtersToQuery({ search, facets }: CatalogFilterState, facetIds: readonly string[]): string {
    const params = new URLSearchParams()
    if (search) params.set(SEARCH_PARAM, search)
    for (const id of facetIds) {
        if (facets[id]?.length) params.set(id, facets[id].join(','))
    }
    const query = params.toString().replaceAll('%2C', ',')
    return query && `?${query}`
}

/** What the list shows, next to the address, which follows a moment later. */
export interface CatalogAddress {
    filters: CatalogFilterState
    /** The query the address last arrived with. */
    seen: string
    /** The list's own queries that have not arrived yet, oldest first. */
    written: string[]
}

export const openAt = (query: string, facetIds: readonly string[]): CatalogAddress => ({
    filters: filtersFromQuery(new URLSearchParams(query), facetIds),
    seen: query,
    written: [],
})

export const filtersChanged = (list: CatalogAddress, filters: CatalogFilterState, facetIds: readonly string[]): CatalogAddress => ({
    ...list,
    filters,
    written: [...list.written, filtersToQuery(filters, facetIds)],
})

/** An own query changes nothing; any other came from a link, and the list follows it. */
export function addressArrived(list: CatalogAddress, query: string, facetIds: readonly string[]): CatalogAddress {
    const own = list.written.indexOf(query)
    return own < 0 ? openAt(query, facetIds) : { ...list, seen: query, written: list.written.slice(own + 1) }
}

export const catalogHref = (query: string) => `${CATALOG_PATH}${query}`

/** Best effort: without it the link back opens the whole list. */
export function keepCatalogQuery(storage: Pick<Storage, 'setItem'> | undefined, query: string): void {
    try {
        storage?.setItem(CATALOG_QUERY_KEY, query)
    } catch {
        // Full or blocked storage.
    }
}

export const readCatalogQuery = (raw: string | null): string => (raw?.startsWith('?') ? raw : '')
