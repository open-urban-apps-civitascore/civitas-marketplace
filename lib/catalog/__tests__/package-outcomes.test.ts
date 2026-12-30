import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { PackageOutcomes } from '@/components/catalog/package-outcomes'
import { assembleCatalogEntry } from '@/lib/catalog/assemble'
import { summarisePackage } from '@/lib/catalog/package-contents'
import { isDataStructureEntry } from '@/lib/catalog/types'
import { mockPackages } from '@/lib/mock-catalog'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

function outcomes(name: string) {
    const pkg = mockPackages.find((candidate) => candidate.manifest.id === `urn:openurbanapps:usecase:${name}`)!
    const entry = assembleCatalogEntry(pkg.manifest, (file) => pkg.files[file]!)
    if (isDataStructureEntry(entry)) throw new Error('not a use case')
    return summarisePackage(entry).outcomes
}

describe('„Das bekommen Sie“: what a person has once the package runs', () => {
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

    it('says in plain words what each one is good for', () => {
        const said = text(renderToStaticMarkup(createElement(PackageOutcomes, { outcomes: outcomes('kiez-baumkataster') })))
        expect(said).toContain('Das bekommen Sie')
        expect(said).toContain('Karte „Kiez-Bäume“')
        expect(said).toContain('Kartendienst')
        expect(said).toContain('Datentabelle')
        expect(said).not.toMatch(/PostGIS|OWS|Datensenke|Layer|—/)
    })

    it('says that the platform does not take a dashboard over yet', () => {
        const said = text(renderToStaticMarkup(createElement(PackageOutcomes, { outcomes: outcomes('verkehrszaehlung') })))
        expect(said).toContain('Diese Version der Plattform übernimmt sie noch nicht.')
    })

    it('shows nothing for a package that says nothing', () => {
        expect(renderToStaticMarkup(createElement(PackageOutcomes, { outcomes: [] }))).toBe('')
    })
})
