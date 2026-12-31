import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { HowItWorks } from '@/components/catalog/how-it-works'
import { assembleCatalogEntry } from '@/lib/catalog/assemble'
import { summarisePackage } from '@/lib/catalog/package-contents'
import { isDataStructureEntry } from '@/lib/catalog/types'
import { mockPackages } from '@/lib/mock-catalog'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

function contents(name: string) {
    const pkg = mockPackages.find((candidate) => candidate.manifest.id === `urn:openurbanapps:usecase:${name}`)!
    const entry = assembleCatalogEntry(pkg.manifest, (file) => pkg.files[file]!)
    if (isDataStructureEntry(entry)) throw new Error('not a use case')
    return summarisePackage(entry)
}
const outcomes = (name: string) => contents(name).outcomes

describe('what a person has once the package runs', () => {
    it('reads it from the package, what can be looked at first', () => {
        expect(outcomes('kiez-baumkataster')).toEqual([
            { kind: 'map', names: ['Kiez-Bäume'] },
            { kind: 'map-service', names: ['Kiez-Bäume Karte'] },
            { kind: 'table', names: ['Kiez-Bäume-Tabelle'] },
        ])
        expect(outcomes('verkehrszaehlung').map(({ kind }) => kind)).toEqual(['dashboard', 'table', 'demo'])
        expect(outcomes('jungbaum-bewaesserung').map(({ kind }) => kind)).toEqual(['table', 'demo'])
    })

    it('counts a SensorThings store as an interface to the readings, not as a table', () => {
        const id = mockPackages.map((pkg) => pkg.manifest.id).find((candidate) => candidate.includes('luftqualitaet'))!
        expect(outcomes(id.split(':').at(-1)!).map(({ kind }) => kind)).toEqual(['dashboard', 'sensorthings', 'demo'])
    })

    it('is shown as the way of the data, in plain words, without technical names', () => {
        const html = renderToStaticMarkup(createElement(HowItWorks, { contents: contents('kiez-baumkataster') }))
        const said = text(html)
        expect(said).toContain('So funktioniert es')
        expect(said).toMatch(/Gespeichert als Tabelle in der Datenbank „Kiez-Bäume-Tabelle“/)
        expect(said).toMatch(/Zu sehen als Karte und Kartendienst „Kiez-Bäume“ und „Kiez-Bäume Karte“/)
        expect(said).not.toMatch(/PostGIS|OWS|Datensenke|Layer|—|Das bekommen Sie/)
        expect(html).toContain('lucide-workflow')
    })

    it('says that the platform does not take a dashboard over yet', () => {
        const said = text(renderToStaticMarkup(createElement(HowItWorks, { contents: contents('verkehrszaehlung') })))
        expect(said).toContain('Diese Version der Plattform übernimmt Dashboards noch nicht.')
    })

    it('shows nothing where the package says too little for a way', () => {
        expect(renderToStaticMarkup(createElement(HowItWorks, { contents: null }))).toBe('')
        expect(renderToStaticMarkup(createElement(HowItWorks, { contents: { parts: [], outcomes: [], connection: 'other' } }))).toBe('')
    })
})
