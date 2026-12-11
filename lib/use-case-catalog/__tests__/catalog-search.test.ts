import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const address = vi.hoisted(() => ({ query: '' }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(address.query) }))
vi.mock('next/link', () => ({
    default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement('a', { href, ...rest }, children),
}))

import { BackToUseCasesView } from '@/components/catalog/back-to-use-cases'
import { CatalogSearchForm } from '@/components/catalog/catalog-search-form'
import { UseCaseCatalog } from '@/components/catalog/use-case-catalog'
import type { CatalogSummary } from '@/lib/catalog/types'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

function entry(name: string, theme: string): CatalogSummary {
    return {
        id: `urn:example:usecase:${name.toLowerCase()}`,
        displayName: name,
        description: `${name} in Musterhausen`,
        maintainer: 'Stadt Musterhausen',
        keywords: [],
        themes: [theme],
    } as unknown as CatalogSummary
}

const ENTRIES = [entry('Baumkataster', 'umwelt-klima'), entry('Parkleitsystem', 'verkehr-mobilitaet')]

const catalog = (query: string, { entries = ENTRIES, assistant = false } = {}) => {
    address.query = query
    return renderToStaticMarkup(createElement(UseCaseCatalog, { entries, installedIds: [], assistant }))
}

beforeEach(() => {
    address.query = ''
})

describe('the catalogue and its address', () => {
    it('opens with the search and the filters the address names', () => {
        const html = catalog('?q=baum')
        expect(html).toContain('value="baum"')
        expect(text(html)).toContain('1 von 2')
        expect(text(catalog('?kategorie=verkehr-mobilitaet'))).toContain('1 von 2')
        expect(text(catalog(''))).toContain('2 von 2')
    })
})

describe('a search without a result', () => {
    it('repeats the word and offers the way out', () => {
        const page = text(catalog('?q=Parkplatz'))
        expect(page).toContain('Nichts gefunden für „Parkplatz“.')
        expect(page).toContain('Suche zurücksetzen')
        expect(page).not.toContain('Filter zurücksetzen')
    })

    it('says when only the filters are in the way', () => {
        const page = text(catalog('?q=baum&kategorie=verkehr-mobilitaet'))
        expect(page).toContain('Nichts gefunden für „baum“ mit diesen Filtern.')
        expect(page).toContain('Ohne Filter gibt es 1 Treffer.')
        expect(page).toContain('Filter zurücksetzen')
    })

    it('blames the word when it finds nothing without the filters either', () => {
        const page = text(catalog('?q=Parkplatz&kategorie=verkehr-mobilitaet'))
        expect(page).toContain('Nichts gefunden für „Parkplatz“.')
        expect(page).toContain('Suche zurücksetzen')
    })

    it('speaks of the selection when no word was typed', () => {
        const page = text(catalog('?kategorie=energie-netze'))
        expect(page).toContain('Keine Anwendungsfälle mit dieser Auswahl.')
        expect(page).toContain('Filter zurücksetzen')
        expect(page).not.toContain('„“')
    })

    it('offers the assistant only where it is set up', () => {
        expect(catalog('?q=Parkplatz', { assistant: true })).toMatch(/<a[^>]*href="\/assistent"[^>]*>.*Assistent fragen/)
        expect(text(catalog('?q=Parkplatz'))).not.toContain('Assistent')
    })

    it('is something else than an empty catalogue', () => {
        const page = text(catalog('', { entries: [], assistant: true }))
        expect(page).toContain('Der Katalog enthält noch keine Anwendungsfälle.')
        expect(page).not.toMatch(/zurücksetzen|Assistent/)
    })
})

describe('the search on the front page', () => {
    it('opens the catalogue with the word, also without JavaScript', () => {
        const html = renderToStaticMarkup(createElement(CatalogSearchForm))
        expect(html).toMatch(/<form[^>]*action="\/use-cases"/)
        expect(html).toMatch(/<input[^>]*name="q"/)
        expect(text(html)).toBe('Was möchten Sie lösen? Suchen')
        const id = html.match(/<input[^>]*id="([^"]+)"/)?.[1]
        expect(html).toContain(`for="${id}"`)
    })
})

describe('the link back from an entry', () => {
    it('keeps its words and leads to the list as it was left', () => {
        const html = renderToStaticMarkup(createElement(BackToUseCasesView, { query: '?q=baum' }))
        expect(html).toContain('href="/use-cases?q=baum"')
        expect(text(html)).toBe('Zurück zu den Anwendungsfällen')
    })
})
