import { describe, expect, it } from 'vitest'

import {
    addressArrived,
    CATALOG_QUERY_KEY,
    catalogHref,
    filtersChanged,
    filtersFromQuery,
    filtersToQuery,
    keepCatalogQuery,
    openAt,
    readCatalogQuery,
} from '@/lib/catalog/filter-address'

const FACETS = ['kategorie', 'herausgeber']
const read = (query: string) => filtersFromQuery(new URLSearchParams(query), FACETS)

describe('search and filters in the address', () => {
    it('come back as they were written', () => {
        const state = { search: 'grünflächen & bäume', facets: { kategorie: ['umwelt-klima', 'energie-netze'], herausgeber: ['Stadt Musterhausen'] } }
        expect(read(filtersToQuery(state, FACETS))).toEqual(state)
    })

    it('leave the address empty when nothing is set', () => {
        expect(filtersToQuery({ search: '', facets: {} }, FACETS)).toBe('')
        expect(filtersToQuery({ search: '', facets: { kategorie: [] } }, FACETS)).toBe('')
        expect(read('')).toEqual({ search: '', facets: {} })
    })

    it('stay readable, as in the links people already have', () => {
        expect(filtersToQuery({ search: 'baum', facets: { kategorie: ['umwelt-klima', 'energie-netze'] } }, FACETS)).toBe('?q=baum&kategorie=umwelt-klima,energie-netze')
        expect(read('?kategorie=umwelt-klima,energie-netze').facets).toEqual({ kategorie: ['umwelt-klima', 'energie-netze'] })
    })

    it('keep a publisher whose name has a comma in one piece', () => {
        const state = { search: '', facets: { herausgeber: ['Stadt Musterhausen, Tiefbauamt', 'Stadtwerke Beispiel'] } }
        expect(read(filtersToQuery(state, FACETS))).toEqual(state)
    })

    it('keep the space typed before the next word', () => {
        expect(read(filtersToQuery({ search: 'baum ', facets: {} }, FACETS)).search).toBe('baum ')
    })

    it('ignore a parameter that is no filter', () => {
        expect(read('?utm_source=mail&q=baum')).toEqual({ search: 'baum', facets: {} })
    })
})

describe('the list and an address that follows it a moment later', () => {
    const typed = (search: string) => ({ search, facets: {} })
    const typing = ['?q=b', '?q=ba', '?q=bau'].reduce((list, query) => filtersChanged(list, read(query), FACETS), openAt('', FACETS))

    it('keeps what was typed while earlier letters still arrive', () => {
        const afterFirst = addressArrived(typing, '?q=b', FACETS)
        expect(afterFirst.filters).toEqual(typed('bau'))
        expect(addressArrived(afterFirst, '?q=bau', FACETS).filters).toEqual(typed('bau'))
    })

    it('keeps it too when the address skips some', () => {
        const settled = addressArrived(typing, '?q=bau', FACETS)
        expect(settled.filters).toEqual(typed('bau'))
        expect(settled.written).toEqual([])
    })

    it('follows a link that moved the address, such as the menu’s „Anwendungsfälle“', () => {
        const settled = addressArrived(typing, '?q=bau', FACETS)
        expect(addressArrived(settled, '', FACETS).filters).toEqual(typed(''))
        expect(addressArrived(settled, '?kategorie=umwelt-klima', FACETS).filters).toEqual({ search: '', facets: { kategorie: ['umwelt-klima'] } })
    })
})

describe('the way back to the list', () => {
    it('leads to the list as it was left', () => {
        const values = new Map<string, string>()
        const storage = { setItem: (key: string, value: string) => void values.set(key, value) }
        keepCatalogQuery(storage, '?q=baum')
        expect(catalogHref(readCatalogQuery(values.get(CATALOG_QUERY_KEY) ?? null))).toBe('/use-cases?q=baum')
        keepCatalogQuery(storage, '')
        expect(catalogHref(readCatalogQuery(values.get(CATALOG_QUERY_KEY) ?? null))).toBe('/use-cases')
    })

    it('leads to the whole list when the browser kept nothing, or something else', () => {
        expect(catalogHref(readCatalogQuery(null))).toBe('/use-cases')
        expect(catalogHref(readCatalogQuery('/../installed'))).toBe('/use-cases')
        expect(() => keepCatalogQuery({ setItem: () => { throw new Error('full') } }, '?q=baum')).not.toThrow()
        expect(() => keepCatalogQuery(undefined, '?q=baum')).not.toThrow()
    })
})
