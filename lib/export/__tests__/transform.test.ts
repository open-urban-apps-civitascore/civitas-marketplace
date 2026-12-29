import { describe, expect, it } from 'vitest'

import { fileOf, membersOf } from '@/lib/catalog/package-manifest'
import { readmeSourceOf } from '@/lib/export/merge-request-text'
import { checkPackage } from '@/lib/export/package-check'
import type { InstanceSnapshot } from '@/lib/export/portal-reader'
import { transformSnapshot, type ExportOptions } from '@/lib/export/transform'

import { portalModel } from './portal-structure'

/**
 * A Kiez-Baumkataster as a running instance holds it: the target structure
 * came from the catalogue (scope `standard`, must be kept), the source
 * structure and the mapping were modelled by hand (instance-minted, must be
 * re-identified), the source carries credentials, the pipeline references
 * everything by versioned URN.
 */
const ZEILE_INSTANCE = 'urn:core:instance:musterstadt:datastructure:default:baumkatasterzeile:q1w2e3r4t5:1.0.0'
const KIEZBAUM_CATALOG = 'urn:core:standard:openurbanapps:datastructure:environment:kiezbaum:f1i2sjhgvq'
const MAPPING_INSTANCE = 'urn:core:instance:musterstadt:mapping:default:katasterimport:z9x8c7v6b5'
const SOURCE_URN = 'urn:core:instance:musterstadt:datasource:default:baumkatasterdb:a1s2d3f4g5:1.0.0'
const SINK_URN = 'urn:core:instance:musterstadt:datasink:default:kiezbaeumetabelle:h6j7k8l9m0:1.0.0'

function snapshot(): InstanceSnapshot {
    return {
        dataset: { id: 'ds-1', name: 'Kiez-Baumkataster', description: 'Bäume im Kiez' },
        structures: [
            {
                versionId: 'v-zeile',
                dataStructureId: 's-zeile',
                name: 'Baumkataster-Zeile',
                description: 'Eine Zeile des Katasters',
                modelUrn: ZEILE_INSTANCE,
                model: portalModel('Baumkataster-Zeile', {
                    Zeile: { type: 'object', properties: { baum_id: { type: 'string' }, lon: { type: 'number' }, lat: { type: 'number' } } },
                }),
            },
            {
                versionId: 'v-kiez',
                dataStructureId: 's-kiez',
                name: 'Kiez-Baum',
                modelUrn: `${KIEZBAUM_CATALOG}:1.0.0`,
                model: portalModel('Kiez-Baum', {
                    KiezBaum: { type: 'object', properties: { baumId: { type: 'string' }, position: { $ref: '#/$defs/Position' } } },
                    Position: { type: 'object', properties: { type: { type: 'string' }, coordinates: { type: 'array', items: { type: 'number' } } } },
                }),
            },
        ],
        sources: [
            {
                id: 'src-1',
                name: 'Baumkataster-DB',
                description: 'Liest das Kataster',
                connectorType: 'SQL',
                configuration: {
                    driver: 'postgres',
                    dsn: 'postgres://kataster:geheim@baumkataster-db:5432/fachverfahren',
                    table: 'kataster.kiez_baeume',
                    user: 'kataster',
                    password: '********',
                    // A field the platform masked on read whose NAME does not say secret.
                    zugang: '********',
                },
                configurationUrn: SOURCE_URN,
                structureVersionId: 'v-zeile',
            },
        ],
        mappings: [
            {
                urn: MAPPING_INSTANCE,
                document: {
                    $schema: 'https://civitasconnect.digital/core/mapping/v1',
                    id: `${MAPPING_INSTANCE}:1.0.0`,
                    title: 'Kataster-Import',
                    source: ZEILE_INSTANCE,
                    target: `${KIEZBAUM_CATALOG}:1.0.0`,
                    fields: { '$.baumId': '$.baum_id', '$.position': { op: 'geoPoint', lon: '$.lon', lat: '$.lat' } },
                    positions: { a: 1 },
                },
            },
        ],
        sinks: [
            {
                id: 'sink-1',
                name: 'Kiez-Bäume-Tabelle',
                description: 'Die Bäume mit ihrem Standort',
                dataSinkType: 'POSTGIS',
                configurationUrn: SINK_URN,
                tables: [{ id: 'table-1', name: 'kiez_baeume', element: `${KIEZBAUM_CATALOG}:1.0.0`, structureVersionId: 'v-kiez' }],
            },
        ],
        pipelines: [
            {
                id: 'p-1',
                name: 'Kataster-Import',
                model: {
                    nodes: [
                        { id: 'n-source', kind: 'source', sourceRef: SOURCE_URN },
                        { id: 'n-mapping', kind: 'mapping', mappingRef: `${MAPPING_INSTANCE}:1.0.0` },
                        { id: 'n-sink', kind: 'sink', sinkRef: SINK_URN, tableId: 'table-1' },
                    ],
                    edges: [],
                },
                styles: { nodes: [{ id: 'n-source', position: { x: 0, y: 120 } }] },
                dataSourceIds: ['src-1'],
                dataSinkIds: ['sink-1'],
            },
        ],
        warnings: [],
    }
}

const options: ExportOptions = {
    publisher: 'openurbanapps',
    slug: 'kiez-baumkataster',
    version: '1.0.0',
    displayName: 'Kiez-Baumkataster',
    description: 'Baumkataster aus einer Fachverfahrens-Datenbank.',
    maintainer: 'Open Urban Apps',
    license: 'EUPL-1.2',
    keywords: ['baumkataster', 'karte'],
    domain: 'environment',
    provenance: { datasetId: 'ds-1', datasetName: 'Kiez-Baumkataster', exportedAt: '2026-09-08' },
}

const parse = (files: Record<string, string>, path: string) => JSON.parse(files[path]) as Record<string, unknown>

/** The snapshot with another node at the end of its pipeline. */
function writingTo(target: Record<string, unknown>): InstanceSnapshot {
    const changed = snapshot()
    const { model } = changed.pipelines[0]
    const [source, mapping] = model.nodes as Record<string, unknown>[]
    model.nodes = [source, mapping, { id: 'n-sink', kind: 'sink', sinkRef: SINK_URN, ...target }]
    return changed
}
const sinkNodeOf = (files: Record<string, string>) =>
    (parse(files, 'core-ir/kataster-import.pipeline.json').nodes as Record<string, unknown>[]).at(-1)

describe('transformSnapshot', () => {
    const pkg = transformSnapshot(snapshot(), options)

    it('lays the package out like the artifact repositories', () => {
        expect(Object.keys(pkg.files).sort()).toEqual([
            'README.md',
            'ci/validate-bundle.py',
            'core-ir/baumkataster-db.datasource.json',
            'core-ir/baumkataster-zeile.datastructure.json',
            'core-ir/kataster-import.mapping.json',
            'core-ir/kataster-import.pipeline.json',
            'core-ir/kiez-baeume-tabelle.datasink.json',
            'core-ir/kiez-baum.datastructure.json',
            'core-ir/manifest.json',
        ])
        expect(pkg.manifest.id).toBe('urn:openurbanapps:usecase:kiez-baumkataster')
        expect(membersOf(pkg.manifest, 'datastructure').map(fileOf)).toEqual([
            'baumkataster-zeile.datastructure.json',
            'kiez-baum.datastructure.json',
        ])
    })

    it('names the dataset in its README the way the share pages read it back for an older share', () => {
        expect(readmeSourceOf(pkg.files['README.md'])).toEqual({ kind: 'dataset', id: 'ds-1' })
        const named = transformSnapshot(snapshot(), { ...options, provenance: { ...options.provenance, instance: 'https://portal.demo.example', exportedBy: 'Ewa' } })
        expect(readmeSourceOf(named.files['README.md'])).toEqual({ kind: 'dataset', id: 'ds-1', instance: 'https://portal.demo.example' })
    })

    it('passes the package validator — the round trip is installable', () => {
        expect(pkg.refusals).toEqual([])
        expect(checkPackage(pkg.files)).toEqual([])
    })

    it('writes a FROST storage as its type alone, and at the node its port and the key of the structure', () => {
        const frost = writingTo({ port: 'Things', element: `${KIEZBAUM_CATALOG}:1.0.0` })
        frost.sinks[0] = { ...frost.sinks[0], dataSinkType: 'FROST', tables: [] }
        const out = transformSnapshot(frost, options)
        expect(parse(out.files, 'core-ir/kiez-baeume-tabelle.datasink.json')).toEqual({ connectionType: 'frost' })
        expect(sinkNodeOf(out.files)).toEqual({ id: 'n-sink', kind: 'sink', sinkRef: 'kiez-baeume-tabelle', port: 'Things', element: 'kiez-baum' })
        expect(checkPackage(out.files)).toEqual([])
    })

    it('tells the tables of a storage apart by a key that comes from their name', () => {
        const several = snapshot()
        const [table] = several.sinks[0].tables
        several.sinks[0].tables = [table, { ...table, id: 'table-2', name: 'kiezbaeume' }, { ...table, id: 'table-3', name: 'Alte_Baeume' }]
        const out = transformSnapshot(several, options)
        expect(parse(out.files, 'core-ir/kiez-baeume-tabelle.datasink.json').tables).toEqual([
            { key: 'kiez-baeume', name: 'kiez_baeume', element: 'kiez-baum' },
            { key: 'kiezbaeume-2', name: 'kiezbaeume', element: 'kiez-baum' },
            { key: 'alte-baeume', name: 'Alte_Baeume', element: 'kiez-baum' },
        ])
        expect(checkPackage(out.files)).toEqual([])
    })

    it('says so when a node writes to a table that does not travel, and the package check refuses it', () => {
        const out = transformSnapshot(writingTo({ tableId: 'table-weg' }), options)
        expect(sinkNodeOf(out.files)).toEqual({ id: 'n-sink', kind: 'sink', sinkRef: 'kiez-baeume-tabelle' })
        expect(out.warnings).toEqual(['kataster-import.pipeline.json: die Tabelle table-weg gehört zu keiner Senke des Pakets'])
        expect(checkPackage(out.files)).toEqual([
            "core-ir/kataster-import.pipeline.json: sink node 'n-sink' names no table, its tableRef is missing",
        ])
    })

    it('refuses a storage of a type that no package can have', () => {
        const broker = writingTo({ entityTypeId: 'type-1' })
        broker.sinks[0] = { ...broker.sinks[0], dataSinkType: 'NGSI_LD', tables: [] }
        expect(transformSnapshot(broker, options).refusals).toEqual([
            'Datensenke „Kiez-Bäume-Tabelle“ lässt sich nicht teilen: Ein Paket kann nur nach PostGIS und FROST schreiben, diese Senke ist vom Typ NGSI_LD.',
        ])
    })

    describe('a source over HTTP', () => {
        const KIEZ_CALL = { id: 'call-kiez', name: 'Bäume im Kiez', method: 'GET', path: '/kiez', headers: null, pagination: null, dataStructureVersionId: 'v-kiez' }
        const TREE_CALL = { id: 'call-baeume', name: 'Bäume', method: 'GET', path: '/baeume', headers: null, pagination: null, dataStructureVersionId: null }

        /** The Kataster behind a REST interface, as the platform answers: a field without a value is null. */
        function overHttp(connector: Record<string, unknown> = {}): InstanceSnapshot {
            const http = snapshot()
            http.sources[0] = {
                ...http.sources[0],
                connectorType: 'HTTP',
                configuration: { baseUrl: 'https://daten.example', authentication: { type: 'NONE' }, apiCalls: [KIEZ_CALL, TREE_CALL], ...connector },
            }
            const { model } = http.pipelines[0]
            const [source, ...others] = model.nodes as Record<string, unknown>[]
            model.nodes = [{ ...source, apiCallId: TREE_CALL.id }, ...others]
            return http
        }
        const sourceOf = (files: Record<string, string>) => parse(files, 'core-ir/baumkataster-db.datasource.json')
        const sourceNodeOf = (files: Record<string, string>) =>
            (parse(files, 'core-ir/kataster-import.pipeline.json').nodes as Record<string, unknown>[])[0]

        it('names its API calls by key, at the source and at the node that reads one, and so the structure of an answer', () => {
            const out = transformSnapshot(overHttp(), options)
            expect(sourceOf(out.files)).toEqual({
                connectionType: 'http',
                element: 'baumkataster-zeile',
                baseUrl: 'https://daten.example',
                authentication: { type: 'NONE' },
                apiCalls: [
                    { key: 'baeume-im-kiez', name: 'Bäume im Kiez', method: 'GET', path: '/kiez', element: 'kiez-baum' },
                    { key: 'baeume', name: 'Bäume', method: 'GET', path: '/baeume' },
                ],
            })
            expect(sourceNodeOf(out.files)).toEqual({
                id: 'n-source', kind: 'source', sourceRef: 'baumkataster-db', apiCallRef: 'baeume', 'x-ui-position': { x: 0, y: 120 },
            })
            expect(out.warnings).toEqual([])
            expect(checkPackage(out.files)).toEqual([])
        })

        it('says so when a node reads an API call that does not travel, and the package check refuses it', () => {
            const out = transformSnapshot(overHttp({ apiCalls: [KIEZ_CALL] }), options)
            expect(sourceNodeOf(out.files)).not.toHaveProperty('apiCallRef')
            expect(out.warnings).toEqual(['kataster-import.pipeline.json: der API-Aufruf call-baeume gehört zu keiner Quelle des Pakets'])
            expect(checkPackage(out.files)).toEqual([
                "core-ir/kataster-import.pipeline.json: source node 'n-source' names no API call, its apiCallRef is missing",
            ])
        })

        it('says so when the structure of an API call could not be read, and the package check refuses it', () => {
            const out = transformSnapshot(overHttp({ apiCalls: [{ ...TREE_CALL, dataStructureVersionId: 'v-weg' }] }), options)
            expect(out.warnings).toEqual(['baumkataster-db.datasource.json: die Datenstruktur v-weg des API-Aufrufs Bäume ist nicht im Paket'])
            expect(checkPackage(out.files)).toEqual([
                expect.stringContaining("datasource 'baumkataster-db': element 'v-weg' names no datastructure of the package"),
            ])
        })

        it.each([
            [{ type: 'BASIC', username: 'kataster' }, { password: '********' }],
            [{ type: 'BEARER_TOKEN' }, { token: '********' }],
            [{ type: 'API_TOKEN', name: 'appid', in: 'QUERY' }, { value: '********' }],
            [{ type: 'OAUTH2', tokenUrl: 'https://anmeldung.example/token', clientId: 'kataster', scope: 'lesen' }, { clientSecret: '********' }],
            [{ type: 'CLIENT_CERTIFICATE' }, { certificate: '********', privateKey: '********' }],
        ])('shares its authentication $type without the credentials', (open, credentials) => {
            const out = transformSnapshot(overHttp({ authentication: { ...open, ...credentials } }), options)
            expect(sourceOf(out.files).authentication).toEqual(open)
            expect(out.stripped.map(({ field }) => field)).toEqual(Object.keys(credentials).map((field) => `authentication.${field}`))
        })

        it('strips a header and a parameter that carry a credential, and declares no install parameter for them', () => {
            const call = {
                ...TREE_CALL,
                queryParameters: [{ name: 'bezirk', value: 'mitte' }, { name: 'api_key', value: 'geheim' }],
                headers: [{ name: 'X-Auth-Token', value: 'geheim' }],
            }
            const out = transformSnapshot(overHttp({ apiCalls: [call] }), options)
            expect(sourceOf(out.files).apiCalls).toMatchObject([
                { queryParameters: [{ name: 'bezirk', value: 'mitte' }, { name: 'api_key' }], headers: [{ name: 'X-Auth-Token' }] },
            ])
            expect(JSON.stringify(out.files)).not.toContain('geheim')
            expect(out.stripped.map(({ field, reason }) => [field, reason])).toEqual([
                ['apiCalls[0].headers[0].value', 'secret'],
                ['apiCalls[0].queryParameters[1].value', 'secret'],
            ])
            // An install parameter sets a top-level field. What lies deeper is entered in the portal.
            expect(membersOf(out.manifest, 'datasource')[0]).not.toHaveProperty('parameters')
        })
    })

    it('keeps catalogue identities and derives instance-minted ones to the published values', () => {
        const zeile = parse(pkg.files, 'core-ir/baumkataster-zeile.datastructure.json')
        const kiez = parse(pkg.files, 'core-ir/kiez-baum.datastructure.json')
        // Same publisher and name as the hand-authored package → the very same URN.
        expect(zeile.$id).toBe('urn:core:standard:openurbanapps:datastructure:environment:baumkatasterzeile:ny4qd9zowt')
        expect(zeile.title).toBe('Baumkataster-Zeile')
        expect(kiez.$id).toBe(KIEZBAUM_CATALOG)
        expect(pkg.identities.find((i) => i.title === 'Kiez-Baum')?.kept).toBe(true)
        expect(pkg.identities.find((i) => i.title === 'Baumkataster-Zeile')?.kept).toBe(false)
    })

    it('writes a structure as a library of classes that refer to each other, without the identities of the instance', () => {
        expect(parse(pkg.files, 'core-ir/kiez-baum.datastructure.json')).toEqual({
            $schema: 'https://json-schema.org/draft/2020-12/schema',
            $id: KIEZBAUM_CATALOG,
            title: 'Kiez-Baum',
            $ref: '#/$defs/KiezBaum',
            $defs: {
                KiezBaum: { title: 'KiezBaum', type: 'object', properties: { baumId: { type: 'string' }, position: { $ref: '#/$defs/Position' } } },
                Position: { title: 'Position', type: 'object', properties: { type: { type: 'string' }, coordinates: { type: 'array', items: { type: 'number' } } } },
            },
        })
    })

    it('describes a structure in the manifest, and one without a description not at all', () => {
        expect(membersOf(pkg.manifest, 'datastructure')).toEqual([
            { kind: 'datastructure', key: 'baumkataster-zeile', description: 'Eine Zeile des Katasters' },
            { kind: 'datastructure', key: 'kiez-baum' },
        ])
        expect(parse(pkg.files, 'core-ir/baumkataster-zeile.datastructure.json')).not.toHaveProperty('description')
    })

    it('names the structures of a mapping by key and keeps only its rules', () => {
        // No identity, no title and no editor state: the manifest has the name, the rest is the instance's.
        expect(parse(pkg.files, 'core-ir/kataster-import.mapping.json')).toEqual({
            source: 'baumkataster-zeile',
            target: 'kiez-baum',
            fields: { '$.baumId': '$.baum_id', '$.position': { op: 'geoPoint', lon: '$.lon', lat: '$.lat' } },
        })
        expect(membersOf(pkg.manifest, 'mapping')).toEqual([
            { kind: 'mapping', key: 'kataster-import', name: 'Kataster-Import', dataSet: 'kiez-baumkataster' },
        ])
    })

    it('strips credentials and declares them as install parameters', () => {
        const source = parse(pkg.files, 'core-ir/baumkataster-db.datasource.json')
        expect(source).not.toHaveProperty('password')
        expect(source).not.toHaveProperty('zugang')
        // The instance's host gives way to the neutral default; the database name stays.
        expect(source.dsn).toBe('postgres://localhost:5432/fachverfahren')
        expect(source.connectionType).toBe('sql')
        expect(source.element).toBe('baumkataster-zeile')
        expect(JSON.stringify(pkg.files)).not.toContain('geheim')
        const [member] = membersOf(pkg.manifest, 'datasource')
        expect(member.parameters?.map((p) => p.field).sort()).toEqual(['dsn', 'password', 'user', 'zugang'])
        // The field name decides first (password → secret), the masked value second (zugang → masked).
        expect(pkg.stripped.map((s) => s.reason).sort()).toEqual(['credential-in-url', 'masked', 'secret'])
    })

    it('leaves out what a source does not state, and asks for no credential that it never had', () => {
        const open = snapshot()
        const configuration = { urls: ['tcp://broker.intern:1883'], topics: ['baeume/+'], user: null, password: null }
        open.sources[0] = { ...open.sources[0], connectorType: 'MQTT', configuration }
        const out = transformSnapshot(open, options)
        expect(parse(out.files, 'core-ir/baumkataster-db.datasource.json')).toEqual({
            connectionType: 'mqtt', element: 'baumkataster-zeile', urls: ['tcp://civitas-mosquitto:1883'], topics: ['baeume/+'],
        })
        expect(out.stripped).toEqual([])
        expect(membersOf(out.manifest, 'datasource')[0].parameters?.map(({ field }) => field)).toEqual(['urls'])
    })

    it('rewrites the pipeline graph to the keys of its siblings, and keeps the layout', () => {
        expect(parse(pkg.files, 'core-ir/kataster-import.pipeline.json')).toEqual({
            nodes: [
                { id: 'n-source', kind: 'source', sourceRef: 'baumkataster-db', 'x-ui-position': { x: 0, y: 120 } },
                { id: 'n-mapping', kind: 'mapping', mappingRef: 'kataster-import' },
                { id: 'n-sink', kind: 'sink', sinkRef: 'kiez-baeume-tabelle', tableRef: 'kiez-baeume' },
            ],
            edges: [],
        })
        expect(parse(pkg.files, 'core-ir/kiez-baeume-tabelle.datasink.json')).toEqual({
            connectionType: 'postgis',
            tables: [{ key: 'kiez-baeume', name: 'kiez_baeume', element: 'kiez-baum' }],
        })
        expect(membersOf(pkg.manifest, 'datasink')).toEqual([
            { kind: 'datasink', key: 'kiez-baeume-tabelle', name: 'Kiez-Bäume-Tabelle', description: 'Die Bäume mit ihrem Standort', dataSet: 'kiez-baumkataster' },
        ])
    })

    it('resolves the platform form of a reference, by the id of the source or sink', () => {
        const byId = snapshot()
        byId.pipelines[0].model = {
            nodes: [
                { id: 'n-source', kind: 'source', sourceRef: 'urn:core:platform:civitas:datasource:common:src-1:latest' },
                { id: 'n-lookup', kind: 'lookup', lookupSourceRef: 'urn:core:platform:civitas:datasource:common:src-1:latest' },
                { id: 'n-sink', kind: 'sink', sinkRef: 'urn:core:platform:civitas:datasink:common:sink-1:latest' },
            ],
        }
        const out = transformSnapshot(byId, options)
        const nodes = parse(out.files, 'core-ir/kataster-import.pipeline.json').nodes as Record<string, unknown>[]
        expect(nodes.map((node) => node.sourceRef ?? node.lookupSourceRef ?? node.sinkRef)).toEqual([
            'baumkataster-db',
            'baumkataster-db',
            'kiez-baeume-tabelle',
        ])
        expect(out.warnings.filter((w) => w.includes('Ref '))).toEqual([])
    })

    it('warns instead of failing when a reference cannot be resolved', () => {
        const broken = snapshot()
        broken.pipelines[0].model = {
            nodes: [{ id: 'n', kind: 'source', sourceRef: 'urn:core:instance:x:datasource:d:n:0000000000:1.0.0' }],
        }
        const out = transformSnapshot(broken, options)
        expect(out.warnings.some((w) => w.includes('sourceRef'))).toBe(true)
    })
})


it('keeps catalog metadata in an installable, validator-compatible package', () => {
    const metadata = { contact: { email: 'amt@stadt.example' }, implementation: { operator: 'Stadtverwaltung', collaboration: { wanted: false } } }
    const pkg = transformSnapshot(snapshot(), { ...options, metadata })
    expect(JSON.parse(pkg.files['core-ir/manifest.json'])).toMatchObject(metadata)
    expect(checkPackage(pkg.files)).toEqual([])
})
