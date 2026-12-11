import { activeFacetCount, applyCatalogFilters, type CatalogFilterState } from '@/lib/catalog/facets'

export interface EmptyResult {
    title: string
    hint: string
    reset: { label: string; state: CatalogFilterState }
}

/** Why a list shows nothing, and the way out that does show something: the word or the filters. */
export function emptyResult<T>(list: Parameters<typeof applyCatalogFilters<T>>[0]): EmptyResult {
    const { search, facets } = list.state
    const word = search.trim()
    const withoutFilters: CatalogFilterState = { search, facets: {} }
    const filtered = activeFacetCount(facets) > 0

    if (!word) {
        return {
            title: 'Keine Anwendungsfälle mit dieser Auswahl.',
            hint: 'Versuchen Sie es mit weniger Filtern.',
            reset: { label: 'Filter zurücksetzen', state: withoutFilters },
        }
    }
    const hits = filtered ? applyCatalogFilters({ ...list, state: withoutFilters }).length : 0
    if (hits > 0) {
        return {
            title: `Nichts gefunden für „${word}“ mit diesen Filtern.`,
            hint: `Ohne Filter gibt es ${hits} Treffer.`,
            reset: { label: 'Filter zurücksetzen', state: withoutFilters },
        }
    }
    return {
        title: `Nichts gefunden für „${word}“.`,
        hint: 'Versuchen Sie ein anderes oder allgemeineres Wort.',
        reset: { label: 'Suche zurücksetzen', state: { search: '', facets } },
    }
}
