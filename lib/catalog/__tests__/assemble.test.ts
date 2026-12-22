import { isSqlSimulation } from '@/lib/catalog/types'
import { describe, expect, it } from 'vitest'

import { assembleCatalogEntry, CatalogIntegrityError, parsePackageManifest } from '@/lib/catalog/assemble'
import { isDataStructureEntry } from '@/lib/catalog/types'
import { mockPackages } from '@/lib/mock-catalog'
import { readDashboardDocument } from '@/lib/superset/bundle'

const readerFor = (files: Record<string, Record<string, unknown>>) => (file: string) => {
    const content = files[file]
    if (!content) throw new CatalogIntegrityError(`no fixture file '${file}'`)
    return content
}

describe('assembleCatalogEntry', () => {
    it('assembles every bundled fixture package without errors', () => {
        for (const pkg of mockPackages) {
            const entry = assembleCatalogEntry(pkg.manifest, readerFor(pkg.files))
            expect(entry.manifest.id).toBe(pkg.manifest.id)
        }
    })

    it('derives structure names from the schema title (single source of truth)', () => {
        const traffic = mockPackages.find(
            (pkg) => pkg.manifest.id === 'urn:openurbanapps:usecase:verkehrszaehlung',
        )!
        const entry = assembleCatalogEntry(traffic.manifest, readerFor(traffic.files))
        expect(isDataStructureEntry(entry)).toBe(false)
        if (!isDataStructureEntry(entry)) {
            expect(entry.bundle.dataStructures.map((structure) => structure.name)).toEqual([
                'Verkehrszählung',
                'Verkehrsmessung (Zielformat)',
            ])
            // Every other member is named by the manifest.
            expect(entry.bundle.pipelines[0].name).toBe('Zählung zu Messung')
        }
    })

    it('takes the description of a structure from its member', () => {
        const traffic = mockPackages.find((pkg) => pkg.manifest.id === 'urn:openurbanapps:usecase:verkehrszaehlung')!
        const withDescriptions = (members: typeof traffic.manifest.members) =>
            members.map((member) => (member.kind === 'datastructure' ? { ...member, description: `Zu ${member.key}` } : member))
        const useCase = assembleCatalogEntry({ ...traffic.manifest, members: withDescriptions(traffic.manifest.members) }, readerFor(traffic.files))
        if (isDataStructureEntry(useCase)) throw new Error('expected a use case')
        expect(useCase.bundle.dataStructures.map((structure) => structure.description)).toEqual(['Zu verkehrszaehlung', 'Zu verkehrsmessung'])

        const airQuality = mockPackages.find((pkg) => pkg.manifest.type === 'datastructure')!
        const structure = assembleCatalogEntry({ ...airQuality.manifest, members: withDescriptions(airQuality.manifest.members) }, readerFor(airQuality.files))
        expect(structure).toMatchObject({ description: 'Zu air-quality-station' })
    })

    it('refuses a datastructure entry whose artifact $id does not match the entry id', () => {
        const airQuality = mockPackages.find((pkg) => pkg.manifest.type === 'datastructure')!
        const files = structuredClone(airQuality.files)
        const [file] = Object.keys(files)
        files[file] = { ...files[file], $id: 'urn:core:standard:openurbanapps:datastructure:x:y:z' }
        expect(() => assembleCatalogEntry(airQuality.manifest, readerFor(files))).toThrow(
            CatalogIntegrityError,
        )
    })

    it('refuses a package with a missing member file', () => {
        const traffic = mockPackages.find(
            (pkg) => pkg.manifest.id === 'urn:openurbanapps:usecase:verkehrszaehlung',
        )!
        const files = structuredClone(traffic.files)
        delete files['zaehlung-zu-messung.mapping.json']
        expect(() => assembleCatalogEntry(traffic.manifest, readerFor(files))).toThrow(
            CatalogIntegrityError,
        )
    })

    it('assembles dashboard members when present in the manifest', () => {
        const traffic = mockPackages.find(
            (pkg) => pkg.manifest.id === 'urn:openurbanapps:usecase:verkehrszaehlung',
        )!
        const entry = assembleCatalogEntry(traffic.manifest, readerFor(traffic.files))
        if (isDataStructureEntry(entry)) throw new Error('expected a use case')
        expect(entry.bundle.dashboards).toHaveLength(1)
        expect(entry.bundle.dashboards?.[0].key).toBe('verkehrsmessung')
        // The fixture is a real Superset export in package form, so the install can import it.
        expect(() => readDashboardDocument(entry.bundle.dashboards?.[0].content)).not.toThrow()
    })
})

describe('references between members', () => {
    const traffic = mockPackages.find(
        (pkg) => pkg.manifest.id === 'urn:openurbanapps:usecase:verkehrszaehlung',
    )!
    const PIPELINE = 'zaehlung-zu-messung.pipeline.json'
    const nodeOf = (model: Record<string, unknown>, kind: string) =>
        (model.nodes as Record<string, unknown>[]).find((node) => node.kind === kind)!

    const assembleWith = (change: (files: Record<string, Record<string, unknown>>) => void) => {
        const files = structuredClone(traffic.files)
        change(files)
        const entry = assembleCatalogEntry(traffic.manifest, readerFor(files))
        if (isDataStructureEntry(entry)) throw new Error('expected a use case')
        return entry
    }

    it('become the identities of the members they name', () => {
        const { bundle } = assembleWith(() => {})
        const [source] = bundle.dataSources
        const [mapping] = bundle.mappings
        const [sink] = bundle.dataSinks
        const { model } = bundle.pipelines[0]
        expect(nodeOf(model, 'source').sourceRef).toBe(source.urn)
        expect(nodeOf(model, 'mapping').mappingRef).toBe(mapping.urn)
        expect(nodeOf(model, 'sink').sinkRef).toBe(sink.urn)
        expect([source.document.element, mapping.document.source]).toEqual([bundle.dataStructures[0].urn, bundle.dataStructures[0].urn])
        expect([sink.document.element, mapping.document.target]).toEqual([bundle.dataStructures[1].urn, bundle.dataStructures[1].urn])
        for (const { urn } of [source, mapping, sink, bundle.pipelines[0]]) expect(urn).toMatch(/^urn:core:standard:openurbanapps:/)
    })

    it('are refused when no member of that kind has the key, with the place and the key', () => {
        expect(() => assembleWith((files) => { nodeOf(files[PIPELINE], 'sink').sinkRef = 'zaehlstellen-feed' })).toThrow(
            /pipeline 'zaehlung-zu-messung': sinkRef 'zaehlstellen-feed' names no datasink of the package/,
        )
    })

    it('are refused when they lead into another dataset', () => {
        const twoDataSets = mockPackages.find((pkg) => pkg.manifest.id === 'urn:openurbanapps:usecase:luft-und-verkehr')!
        const files = structuredClone(twoDataSets.files)
        nodeOf(files[PIPELINE], 'sink').sinkRef = 'frost-observations'
        expect(() => assembleCatalogEntry(twoDataSets.manifest, readerFor(files))).toThrow(
            /'frost-observations' names a datasink of another dataset, 'luftqualitaet'/,
        )
    })

    it('leave no second place for a name or an identity: the file must not state them', () => {
        expect(() => assembleWith((files) => { files[PIPELINE].name = 'Anderer Name' })).toThrow(/states 'name' in its file/)
        expect(() => assembleWith((files) => { files['zaehlstellen-feed.datasource.json'].id = 'urn:x' })).toThrow(/states 'id' in its file/)
        expect(() => assembleWith((files) => { files['verkehrszaehlung.datastructure.json'].description = 'Zählungen' })).toThrow(
            /datastructure 'verkehrszaehlung' states 'description' in its file/,
        )
    })

    it('need structures with an identity of their own', () => {
        expect(() =>
            assembleWith((files) => {
                files['verkehrsmessung.datastructure.json'].$id = files['verkehrszaehlung.datastructure.json'].$id
            }),
        ).toThrow(/datastructure 'verkehrszaehlung' has the same \$id/)
        expect(() => assembleWith((files) => { files['verkehrsmessung.datastructure.json'].$id = 'verkehrsmessung' })).toThrow(
            /is not a CORE URN/,
        )
    })
})

describe('simulation validation', () => {
    const traffic = mockPackages.find(
        (pkg) => pkg.manifest.id === 'urn:openurbanapps:usecase:verkehrszaehlung',
    )!
    const SIM_FILE = 'zaehlstellen.simulation.json'

    const withSimulation = (mutate: (simulation: Record<string, unknown>) => void) => {
        const files = structuredClone(traffic.files)
        mutate(files[SIM_FILE] as Record<string, unknown>)
        return () => assembleCatalogEntry(traffic.manifest, readerFor(files))
    }

    it('assembles the fixture simulations and exposes them on the bundle', () => {
        const entry = assembleCatalogEntry(traffic.manifest, readerFor(traffic.files))
        if (isDataStructureEntry(entry)) throw new Error('expected a use case')
        expect(entry.bundle.simulations).toHaveLength(1)
        const first = entry.bundle.simulations[0]
        if (isSqlSimulation(first)) throw new Error('expected an mqtt scenario')
        expect(first.streams.length).toBeGreaterThanOrEqual(3)
    })

    it('refuses a sourceRef that names no source of the package', () => {
        expect(withSimulation((s) => { s.sourceRef = 'gibt-es-nicht' })).toThrow(
            /sourceRef 'gibt-es-nicht' names no datasource/,
        )
    })

    it('refuses a messageClass pointer that does not resolve', () => {
        expect(withSimulation((s) => { s.messageClass = '#/$defs/Nirwana' })).toThrow(
            /does not resolve/,
        )
    })

    it('refuses a field that is not a property of the message class', () => {
        expect(
            withSimulation((s) => {
                const stream = (s.streams as Record<string, unknown>[])[0]
                ;(stream.fields as Record<string, unknown>).tippfehler = { kind: 'now' }
            }),
        ).toThrow(/'tippfehler' is not a property/)
    })

    it('refuses a stream that omits a required field of the message class', () => {
        expect(
            withSimulation((s) => {
                const stream = (s.streams as Record<string, unknown>[])[0]
                delete (stream.fields as Record<string, unknown>).vehicleCount
            }),
        ).toThrow(/does not produce required field 'vehicleCount'/)
    })

    it('refuses an unknown generator kind and a generator missing its operands', () => {
        expect(
            withSimulation((s) => {
                const stream = (s.streams as Record<string, unknown>[])[0]
                ;(stream.fields as Record<string, unknown>).direction = { kind: 'wuerfeln' }
            }),
        ).toThrow(/unknown generator kind/)
        expect(
            withSimulation((s) => {
                const stream = (s.streams as Record<string, unknown>[])[0]
                ;(stream.fields as Record<string, unknown>).avgSpeedKmh = { kind: 'randomWalk', min: 1 }
            }),
        ).toThrow(/missing 'max'/)
    })

    it('checks nested requireds of objects a dotted path steps into', () => {
        const air = mockPackages.find(
            (pkg) => pkg.manifest.id === 'urn:openurbanapps:usecase:luftqualitaet-sta',
        )!
        const files = structuredClone(air.files)
        const simulation = files['luftmessung.simulation.json'] as Record<string, unknown>
        const stream = (simulation.streams as Record<string, unknown>[])[0]
        // Producing pm25.value while dropping pm25.unit ships a message the
        // structure itself declares invalid (Measurement requires both).
        delete (stream.fields as Record<string, unknown>)['pm25.unit']
        expect(() => assembleCatalogEntry(air.manifest, readerFor(files))).toThrow(
            /does not produce required field 'pm25.unit'/,
        )
    })
})

describe('parsePackageManifest', () => {
    it('accepts every bundled fixture manifest', () => {
        for (const pkg of mockPackages) {
            expect(() => parsePackageManifest(pkg.manifest, pkg.manifest.id)).not.toThrow()
        }
    })

    it('refuses a manifest without members', () => {
        const withoutMembers: Record<string, unknown> = { ...mockPackages[0].manifest }
        delete withoutMembers.members
        expect(() => parsePackageManifest(withoutMembers, 'test')).toThrow(CatalogIntegrityError)
    })

    it('refuses an unknown entry type', () => {
        expect(() =>
            parsePackageManifest({ ...mockPackages[0].manifest, type: 'plugin' }, 'test'),
        ).toThrow(CatalogIntegrityError)
    })
})
