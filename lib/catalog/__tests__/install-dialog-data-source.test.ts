import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// The dialog installs only on a click, which a static render never makes.
vi.mock('@/lib/install-actions', () => ({ installEntry: vi.fn() }))

import { DataSourceStep, initialDataSourceMode } from '@/components/catalog/install-dialog'
import type { SourceConnection } from '@/lib/catalog/package-contents'
import type { DemoDataState } from '@/lib/demo-data'

/** What a reader meets: the text, without markup. */
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

const step = (demo: DemoDataState, connection: SourceConnection = 'broker') =>
    renderToStaticMarkup(
        createElement(DataSourceStep, {
            mode: initialDataSourceMode(demo),
            onMode: () => {},
            brokerUrl: '',
            onBrokerUrl: () => {},
            demo,
            connection,
        }),
    )

describe('the own data source in the first step', () => {
    it('asks for a broker address where the package takes one', () => {
        expect(text(step('ready'))).toContain('Eigene Datenquelle anbinden')
    })

    it('offers one choice for a package that reads a database, and says where its connection goes', () => {
        const page = text(step('none', 'database'))
        expect(page).not.toMatch(/Eigene Datenquelle anbinden|MQTT|Broker/)
        expect(page).toContain('Die Datenbank-Verbindung tragen Sie nach der Installation im Portal ein.')
    })

    it('says the same in general words for any other source', () => {
        expect(text(step('none', 'other'))).toContain('Die Verbindung zu Ihrer Datenquelle tragen Sie nach der Installation im Portal ein.')
    })
})

describe('the first install step, „Woher kommen die Daten?“', () => {
    it('offers no demo data for a package that brings none, and says so', () => {
        const html = step('none')
        expect(text(html)).toContain('Dieses Paket bringt keine Demo-Daten mit - es arbeitet mit Ihren eigenen Daten.')
        expect(text(html)).not.toContain('Mit Demo-Daten starten')
        expect(text(html)).not.toContain('Empfohlen')
    })

    it('shows the demo choice without offering it when the instance has no simulator, and says why in plain words', () => {
        const html = step('no-simulator')
        expect(text(html)).toContain('Mit Demo-Daten starten')
        expect(text(html)).toContain('Auf dieser Instanz ist aber kein Demo-Daten-Simulator eingerichtet.')
        const radios = html.match(/<input type="radio"[^>]*>/g) ?? []
        expect(radios.filter((radio) => radio.includes('disabled=""'))).toEqual([radios[0]])
        expect(text(html)).not.toMatch(/Empfohlen|SIMULATOR_API_URL|Zum Ausprobieren brauchen Sie/)
    })

    it('recommends the demo data when the package brings it and the instance can run it', () => {
        const html = step('ready')
        expect(text(html)).toContain('Empfohlen zum Ausprobieren')
        expect(text(html)).toContain('Zum Ausprobieren brauchen Sie noch keine eigenen.')
    })
})

describe('initialDataSourceMode', () => {
    it('preselects the demo data only where it can run', () => {
        expect(initialDataSourceMode('ready')).toBe('demo')
        expect(initialDataSourceMode('no-simulator')).toBe('later')
        expect(initialDataSourceMode('none')).toBe('later')
    })
})
