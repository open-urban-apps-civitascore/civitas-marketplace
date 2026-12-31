import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { LogicModel } from '@/components/catalog/logic-model'
import { TechnicalFacts } from '@/components/catalog/technical-facts'
import { UseCaseInfobox } from '@/components/catalog/use-case-infobox'
import type { CatalogSummary } from '@/lib/catalog/types'
import { destinations } from '@/lib/installed-destinations'
import { datasetHref } from '@/lib/portal-links'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
const entry = (more: Partial<CatalogSummary> = {}) =>
    ({ id: 'urn:stadt:usecase:baeume', displayName: 'Bäume', description: 'Bäume', maintainer: 'Stadt Musterhausen', license: 'EUPL-1.2', version: '1.0.0', keywords: [], ...more }) as CatalogSummary

describe('what the use case changes', () => {
    const html = renderToStaticMarkup(
        createElement(LogicModel, {
            entry: entry({ implementation: { logicModel: { input: '12 Regenmesser\n20.000 Euro Förderung', output: 'Dashboard', impact: 'Weniger Schäden' } } } as Partial<CatalogSummary>),
        }),
    )

    it('names the steps of the field, each explained by a question, one bullet per line, an empty step left out', () => {
        expect([...html.matchAll(/<h3[^>]*>([^<]+)<\/h3>/g)].map((match) => match[1])).toEqual(['Input', 'Output', 'Impact'])
        expect(text(html)).toContain('Input Was wurde eingesetzt? 12 Regenmesser 20.000 Euro Förderung')
        expect(html.match(/<li>/g)).toHaveLength(4)
    })

    it('shows Output as something to open and the impact as a goal', () => {
        expect(html).toMatch(/lucide-coins[\s\S]*lucide-app-window[\s\S]*lucide-flag/)
        expect(html).not.toMatch(/lucide-circle-check|lucide-trending-up/)
    })
})

describe('„Auf einen Blick“ stays calm', () => {
    const html = renderToStaticMarkup(
        createElement(UseCaseInfobox, {
            entry: entry({ implementation: { status: 'prototyp', collaboration: { wanted: true, seeking: 'Eine zweite Stadt' }, resources: { setupCost: 'm' } } } as Partial<CatalogSummary>),
            demoData: true,
        }),
    )

    it('has one heading, groups named for screen readers only, no eyebrows, tiles or bold values', () => {
        expect(html.match(/<h[23]/g)).toHaveLength(1)
        expect(html).toContain('<section aria-label="Einordnung"')
        expect(html).not.toMatch(/uppercase|size-7|lucide-clipboard-list|lucide-play-circle|lucide-handshake|font-medium/)
        expect(html).not.toMatch(/>M<\/span>/)
    })

    it('says the need for cooperation as a row like the others', () => {
        expect(text(html)).toMatch(/Kooperationsbedarf.*Eine zweite Stadt/)
    })
})

describe('the technical facts', () => {
    const html = renderToStaticMarkup(
        createElement(TechnicalFacts, {
            entry: entry({ keywords: ['baum'] }),
            contents: {
                parts: [
                    { type: 'source', label: 'Datenquelle', one: 'Datenquelle', names: ['Baumliste'] },
                    { type: 'api', label: 'API', one: 'API', names: ['Bäume'] },
                ],
                apis: [{ name: 'Bäume', standard: 'OWS' }],
            },
        }),
    )

    it('are small print at the end: a small heading, small values, no box', () => {
        expect(html).toMatch(/^<section[^>]*class="border-t pt-4"/)
        expect(html).toMatch(/<h2[^>]*class="mb-3 text-xs font-medium text-muted-foreground"[^>]*>Technische Eckdaten<\/h2>/)
        expect(html).toContain('[&amp;_dd]:text-xs')
        expect(html).not.toMatch(/rounded-lg|bg-muted|lucide-cpu/)
    })

    it('name the package parts and interfaces as rows, not as tiles', () => {
        expect(text(html)).toMatch(/Datenquelle Baumliste/)
        expect(text(html)).toMatch(/Schnittstellen Bäume \(Kartendienst\)/)
        expect(text(html)).not.toMatch(/API Bäume/)
    })
})

describe('the ways on after installing', () => {
    const installed = (status: 'AVAILABLE' | 'DRAFT', pendingOperation?: 'CREATE') =>
        destinations({
            datasets: [{ id: 'd1', overview: { status, pendingOperation } as never }],
            dashboards: [{ id: 'b', title: 'Bäume', released: true, url: 'https://superset.example/d/1' }],
            streams: [{ streamName: 'baeume', status: { id: 'sim-1' } } as never],
            simulatorUiBase: 'https://simulator.example',
        })

    it('lead to what people look at once the data runs', () => {
        expect(installed('AVAILABLE').map(({ place, hint }) => [place, hint])).toEqual([
            ['dashboard', 'Bäume'],
            ['datensatz', 'Im Portal, mit Pipeline und Datenquelle'],
            ['demo-daten', 'Im Simulator starten und anhalten'],
        ])
        expect(installed('AVAILABLE')[2].href).toBe('https://simulator.example/simulations/sim-1')
    })

    it('keep their order while the release is set up, and say the dashboard is still empty', () => {
        expect(installed('AVAILABLE', 'CREATE').map(({ place }) => place)).toEqual(['dashboard', 'datensatz', 'demo-daten'])
        expect(installed('AVAILABLE', 'CREATE')[0].hint).toBe('Noch leer, bis Daten laufen')
    })

    it('do not ask for a release when the status could not be read, and lead to all demo streams at once', () => {
        const unread = destinations({
            datasets: [{ id: 'd1', overview: null }],
            dashboards: [],
            streams: [{ streamName: 'a', status: { id: 'sim-1' } } as never, { streamName: 'b', status: { id: 'sim-2' } } as never],
            simulatorUiBase: 'https://simulator.example',
        })
        expect(unread.map(({ place, hint, href }) => [place, hint, href])).toEqual([
            ['datensatz', 'Im Portal', datasetHref('d1')],
            ['demo-daten', 'Im Simulator starten und anhalten', 'https://simulator.example'],
        ])
    })

    it('lead to the dataset first while it waits for its release', () => {
        expect(installed('DRAFT').map(({ place }) => place)).toEqual(['datensatz', 'demo-daten', 'dashboard'])
        expect(installed('DRAFT')[0].hint).toBe('Im Portal, dort geben Sie ihn frei')
    })

    it('lead to the map while the dashboard does not exist in Superset yet', () => {
        const ways = destinations({
            datasets: [],
            dashboards: [{ id: 'b', title: 'Bäume', released: false }],
            streams: null,
            map: { href: '/karte', title: 'Bäume' },
        })
        expect(ways.map(({ place }) => place)).toEqual(['karte'])
    })

    it('lead to the dataset that still waits, by its name, when a use case has several', () => {
        const two = (second?: string) =>
            destinations({
                datasets: [
                    { id: 'd1', name: 'Bäume', overview: { status: 'AVAILABLE' } as never },
                    { id: 'd2', name: 'Pegel', overview: { status: second } as never },
                ],
                dashboards: [],
                streams: [],
            })
        expect(two('DRAFT')).toMatchObject([{ hint: 'Im Portal, dort geben Sie „Pegel“ frei', href: datasetHref('d2') }])
        expect(two('AVAILABLE')).toMatchObject([{ hint: '„Bäume“ im Portal, mit Pipeline und Datenquelle', href: datasetHref('d1') }])
    })
})
