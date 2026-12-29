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

    it('refuses a mapping whose rules are no object', () => {
        const traffic = mockPackages.find((pkg) => pkg.manifest.id === 'urn:openurbanapps:usecase:verkehrszaehlung')!
        for (const fields of [undefined, []]) {
            const files = structuredClone(traffic.files)
            files['zaehlung-zu-messung.mapping.json'].fields = fields
            expect(() => assembleCatalogEntry(traffic.manifest, readerFor(files))).toThrow(
                /mapping 'zaehlung-zu-messung': field 'fields' is missing or not an object/,
            )
        }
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
    const twoDataSets = mockPackages.find((pkg) => pkg.manifest.id === 'urn:openurbanapps:usecase:luft-und-verkehr')!
    const PIPELINE = 'zaehlung-zu-messung.pipeline.json'
    const SINK = 'verkehrsmessung-tabelle.datasink.json'
    const tableOf = (sink: Record<string, unknown>) => (sink.tables as Record<string, unknown>[])[0]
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
        const [table] = sink.document.tables as Record<string, unknown>[]
        expect([table.element, mapping.document.target]).toEqual([bundle.dataStructures[1].urn, bundle.dataStructures[1].urn])
        for (const { urn } of [source, mapping, sink, bundle.pipelines[0]]) expect(urn).toMatch(/^urn:core:standard:openurbanapps:/)
    })

    it('are refused when no member of that kind has the key, with the place and the key', () => {
        expect(() => assembleWith((files) => { nodeOf(files[PIPELINE], 'sink').sinkRef = 'zaehlstellen-feed' })).toThrow(
            /pipeline 'zaehlung-zu-messung': sinkRef 'zaehlstellen-feed' names no datasink of the package/,
        )
    })

    it('are refused when they lead into another dataset', () => {
        const files = structuredClone(twoDataSets.files)
        nodeOf(files[PIPELINE], 'sink').sinkRef = 'frost-observations'
        expect(() => assembleCatalogEntry(twoDataSets.manifest, readerFor(files))).toThrow(
            /'frost-observations' names a datasink of another dataset, 'luftqualitaet'/,
        )
    })

    it('name a table inside the storage they name, and nowhere else', () => {
        const { bundle } = assembleWith(() => {})
        const [table] = bundle.dataSinks[0].document.tables as Record<string, unknown>[]
        expect(nodeOf(bundle.pipelines[0].model, 'sink').tableRef).toBe(table.key)

        expect(() => assembleWith((files) => { nodeOf(files[PIPELINE], 'sink').tableRef = 'andere' })).toThrow(
            /pipeline 'zaehlung-zu-messung': tableRef 'andere' names no table of datasink 'verkehrsmessung-tabelle'/,
        )
        const files = structuredClone(twoDataSets.files)
        nodeOf(files['luftqualitaets-import.pipeline.json'], 'sink').tableRef = table.key
        expect(() => assembleCatalogEntry(twoDataSets.manifest, readerFor(files))).toThrow(
            /tableRef 'verkehrsmessung' names no table of datasink 'frost-observations'/,
        )
    })

    it('are resolved in the table of a storage and at the node that writes to FROST', () => {
        expect(() => assembleWith((files) => { tableOf(files[SINK]).element = 'gibt-es-nicht' })).toThrow(
            /datasink 'verkehrsmessung-tabelle': element 'gibt-es-nicht' names no datastructure of the package/,
        )
        const entry = assembleCatalogEntry(twoDataSets.manifest, readerFor(twoDataSets.files))
        if (isDataStructureEntry(entry)) throw new Error('expected a use case')
        const air = entry.bundle.pipelines.find((pipeline) => pipeline.dataSet === 'luftqualitaet')!
        const station = entry.bundle.dataStructures.find((structure) => structure.key === 'luftstation')!
        expect(nodeOf(air.model, 'sink')).toMatchObject({ port: 'ThingTree', element: station.urn })
    })

    describe('to the API calls of a source', () => {
        const SOURCE = 'zaehlstellen-feed.datasource.json'
        const CALLS = [
            { key: 'zaehlungen', name: 'Zählungen', path: '/zaehlungen' },
            { key: 'messungen', name: 'Messungen', path: '/messungen', element: 'verkehrsmessung' },
        ]
        // The simulator feeds MQTT and SQL sources, so this variant of the package has no demo data.
        const manifest = { ...traffic.manifest, members: traffic.manifest.members.filter((member) => member.kind !== 'simulation') }
        const overHttp = (apiCalls: unknown[], apiCallRef: string) => {
            const files = structuredClone(traffic.files)
            files[SOURCE] = { connectionType: 'http', element: 'verkehrszaehlung', baseUrl: 'https://verkehr.example', apiCalls }
            nodeOf(files[PIPELINE], 'source').apiCallRef = apiCallRef
            const entry = assembleCatalogEntry(manifest, readerFor(files))
            if (isDataStructureEntry(entry)) throw new Error('expected a use case')
            return entry.bundle
        }

        it('name one inside the source they name, and nowhere else', () => {
            const { dataSources, pipelines } = overHttp(CALLS, 'messungen')
            expect(nodeOf(pipelines[0].model, 'source')).toMatchObject({ sourceRef: dataSources[0].urn, apiCallRef: 'messungen' })

            expect(() => overHttp(CALLS, 'andere')).toThrow(
                /pipeline 'zaehlung-zu-messung': apiCallRef 'andere' names no API call of datasource 'zaehlstellen-feed'/,
            )
            expect(() => assembleWith((files) => { nodeOf(files[PIPELINE], 'source').apiCallRef = 'messungen' })).toThrow(
                /apiCallRef 'messungen' names no API call of datasource 'zaehlstellen-feed'/,
            )
        })

        it('are resolved in the structure that an API call has of its own', () => {
            const { dataSources, dataStructures } = overHttp(CALLS, 'zaehlungen')
            expect(dataSources[0].document).toMatchObject({ element: dataStructures[0].urn })
            expect(dataSources[0].document.apiCalls).toEqual([CALLS[0], { ...CALLS[1], element: dataStructures[1].urn }])

            expect(() => overHttp([CALLS[0], { ...CALLS[1], element: 'gibt-es-nicht' }], 'zaehlungen')).toThrow(
                /datasource 'zaehlstellen-feed': element 'gibt-es-nicht' names no datastructure of the package/,
            )
        })

        it('need API calls that the format allows', () => {
            expect(() => overHttp([{ ...CALLS[0], id: '5b0f2a4e-6a1d-4c39-9a51-1d1c33a0b0aa' }], 'zaehlungen')).toThrow(
                /datasource 'zaehlstellen-feed': apiCalls\[0\]\.id: belongs to one instance/,
            )
        })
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

describe('data sinks', () => {
    const watering = mockPackages.find((pkg) => pkg.manifest.id === 'urn:openurbanapps:usecase:jungbaum-bewaesserung')!
    const member = (key: string) => ({ kind: 'datasink' as const, key, name: 'Zweiter Speicher', dataSet: 'jungbaumbewaesserung' })
    const assembleWithSink = (key: string, content: Record<string, unknown>) =>
        assembleCatalogEntry(
            { ...watering.manifest, members: [...watering.manifest.members, member(key)] },
            readerFor({ ...watering.files, [`${key}.datasink.json`]: content }),
        )

    it('are one of a type in a dataset, however many tables they hold', () => {
        expect(() => assembleWithSink('messreihen', { connectionType: 'frost' })).not.toThrow()
        expect(() => assembleWithSink('zweite-datenbank', { connectionType: 'postgis', tables: [] })).toThrow(
            /datasink 'zweite-datenbank': dataset 'jungbaumbewaesserung' has a postgis datasink already, 'geodaten-speicher'/,
        )
    })

    it('are refused with everything that is wrong in their file', () => {
        expect(() => assembleWithSink('messreihen', { connectionType: 'frost', port: 'Observations' })).toThrow(
            /datasink 'messreihen': Unrecognized key: "port"/,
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
