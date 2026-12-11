import { afterEach, describe, expect, it, vi } from 'vitest'

import { assembleCatalogEntry } from '@/lib/catalog/assemble'
import { packageHasDemoData, summarisePackage } from '@/lib/catalog/package-contents'
import { isDataStructureEntry, type UseCaseEntry } from '@/lib/catalog/types'
import { mockPackages } from '@/lib/mock-catalog'

function fixture(id: string): UseCaseEntry {
    const pkg = mockPackages.find((candidate) => candidate.manifest.id === id)!
    const entry = assembleCatalogEntry(pkg.manifest, (file) => pkg.files[file]!)
    if (isDataStructureEntry(entry)) throw new Error('not a use case')
    return entry
}

describe('summarisePackage', () => {
    const contents = summarisePackage(fixture('urn:openurbanapps:usecase:jungbaum-bewaesserung'))

    it('lists the parts in the order the data passes them, named as the package names them', () => {
        expect(contents.parts.map((part) => [part.label, part.names.length])).toEqual([
            ['Datensatz', 1],
            ['Datenquellen', 2],
            ['Mappings', 2],
            ['Datenstrukturen', 4],
            ['Pipelines', 2],
            ['Datensenke', 1],
        ])
        expect(contents.parts.every((part) => part.names.every((name) => name.length > 0))).toBe(true)
    })

    it('tells that demo data comes along, stream by stream', () => {
        expect(contents.demoStreams.length).toBeGreaterThan(0)
    })

    it('has no interfaces when the package declares none', () => {
        expect(contents.apis).toEqual([])
    })
})

describe('how an install connects the package to its data', () => {
    it('takes a broker address where a source offers one', () => {
        expect(summarisePackage(fixture('urn:openurbanapps:usecase:verkehrszaehlung')).connection).toBe('broker')
    })

    it('leaves a database connection to the portal', () => {
        expect(summarisePackage(fixture('urn:openurbanapps:usecase:kiez-baumkataster')).connection).toBe('database')
    })
})

describe('packageHasDemoData', () => {
    afterEach(() => vi.unstubAllEnvs())

    it('reads it from the package an installation came from', async () => {
        vi.stubEnv('MOCK_CATALOG', '1')
        expect(await packageHasDemoData('urn:openurbanapps:usecase:jungbaum-bewaesserung')).toBe(true)
        expect(await packageHasDemoData('urn:openurbanapps:usecase:kiez-baumkataster')).toBe(false)
    })

    it('says no for a data structure and for a package it cannot find', async () => {
        vi.stubEnv('MOCK_CATALOG', '1')
        expect(await packageHasDemoData('urn:core:standard:openurbanapps:datastructure:environment:airqualitystation:q7it0vhxlx')).toBe(false)
        expect(await packageHasDemoData('urn:unknown')).toBe(false)
    })
})
