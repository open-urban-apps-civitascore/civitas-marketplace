import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { isSafeDatasetId, listDatasets, PortalReadError, readUseCase } from '@/lib/export/portal-reader'
import { transformSnapshot, type ExportOptions } from '@/lib/export/transform'

import { portalModel } from './portal-structure'
import { logicalUrn } from '@/lib/export/urn'

/**
 * A dataset id is interpolated into the portal's REST paths, so the rule is
 * asserted directly rather than through `readUseCase`: going via the fetch made
 * the "accepted" cases depend on API_BASE_URL being unset under vitest, which is
 * a test that passes for the wrong reason.
 */
describe('isSafeDatasetId', () => {
    it('refuses the dot segments a URL parser folds away', () => {
        // `/v1/datasets/../pipelines` resolves to `/v1/pipelines`, which is why a
        // leading dot cannot be allowed — the earlier rule admitted exactly this.
        expect(new URL('http://h/v1/datasets/../pipelines').pathname).toBe('/v1/pipelines')
        for (const id of ['.', '..', '....', '../admin', './x']) {
            expect(isSafeDatasetId(id), id).toBe(false)
        }
    })

    it('refuses anything that could leave the segment', () => {
        for (const id of ['a/b', 'a\\b', 'a?b', 'a#b', 'a b', '', 'ä', '-lead']) {
            expect(isSafeDatasetId(id), JSON.stringify(id)).toBe(false)
        }
    })

    it('allows the shapes a portal actually issues', () => {
        // Dots inside the id are harmless: it is one segment and cannot hold a slash.
        for (const id of ['a..b', 'urn:core:dataset:x', '3f2b9c1a-0e4d-4a11-9d2e-7b6c5a4f3e21', 'v1.2']) {
            expect(isSafeDatasetId(id), id).toBe(true)
        }
    })

    it('stops at 200 characters', () => {
        expect(isSafeDatasetId('a'.repeat(200))).toBe(true)
        expect(isSafeDatasetId('a'.repeat(201))).toBe(false)
    })
})

/**
 * The Jungbaum use case as an instance holds it after install: two sources and
 * a PostGIS storage with two tables, whose outputs embed a version summary, a
 * FROST storage and four mappings. Four of the six structures are known from
 * summaries; the two that are written to FROST stand at the pipeline nodes
 * only and must be found by URN, through routes the platform actually serves.
 */
const BASE = 'http://portal.test:8080'
const DATASET = 'ds-jungbaum'
const urnOf = (type: string, name: string, version?: string) =>
    `urn:core:instance:musterbach:${type}:default:${name}:a1b2c3d4e5${version ? `:${version}` : ''}`

interface FakeStructure {
    id: string
    name: string
    key: string
    versions: string[]
}

// Newest first, as the platform lists them; the unrelated rows bracket the use case's own.
const STRUCTURES: FakeStructure[] = [
    { id: 's-fremd-neu', name: 'Parkplatz', key: 'parkplatz', versions: ['v-parkplatz'] },
    { id: 's-beobachtung', name: 'Bodenfeuchte-Beobachtung', key: 'bodenfeuchtebeobachtung', versions: ['v-beobachtung'] },
    { id: 's-wert', name: 'Bodenfeuchte-Wert', key: 'bodenfeuchtewert', versions: ['v-wert'] },
    { id: 's-messung', name: 'Bodenfeuchte-Messung', key: 'bodenfeuchtemessung', versions: ['v-messung'] },
    { id: 's-sensorbaum', name: 'Sensor-Jungbaum', key: 'sensorjungbaum', versions: ['v-sensorbaum-1', 'v-sensorbaum-2'] },
    { id: 's-jungbaum', name: 'Jungbaum', key: 'jungbaum', versions: ['v-jungbaum'] },
    { id: 's-zeile', name: 'Jungbaum-Zeile', key: 'jungbaumzeile', versions: ['v-zeile'] },
    { id: 's-fremd-alt', name: 'Laterne', key: 'laterne', versions: ['v-laterne'] },
]
const structure = (key: string, version = '1.0.0') => urnOf('datastructure', key, version)
const USE_CASE_KEYS = ['jungbaumzeile', 'jungbaum', 'sensorjungbaum', 'bodenfeuchtemessung', 'bodenfeuchtewert', 'bodenfeuchtebeobachtung']

const summary = (versionId: string, dataStructureId: string) => ({ id: versionId, dataStructureId, version: '1.0.0' })

const TABLES = [
    { id: 'table-jungbaeume', name: 'jungbaeume', element: structure('jungbaum'), dataStructureVersion: summary('v-jungbaum', 's-jungbaum'), status: 'PROVISIONED' },
    { id: 'table-feuchte', name: 'bodenfeuchte', element: structure('bodenfeuchtewert'), dataStructureVersion: summary('v-wert', 's-wert'), status: 'PROVISIONED' },
]
// One storage per type, as the platform keeps them. Every output has both lists.
const SINKS = [
    {
        id: 'sink-geodaten',
        name: 'Geodaten-Speicher',
        description: 'Jungbäume und ihre Bodenfeuchte',
        dataSinkType: 'POSTGIS',
        status: 'PROVISIONED',
        configurationUrn: urnOf('datasink', 'geodatenspeicher', '1.0.0'),
        configuration: { tables: TABLES, entityTypes: [] },
    },
    {
        id: 'sink-sensordaten',
        name: 'Sensordaten-Speicher',
        dataSinkType: 'FROST',
        status: 'PROVISIONED',
        configurationUrn: urnOf('datasink', 'sensordatenspeicher', '1.0.0'),
        configuration: { tables: [], entityTypes: [] },
    },
]
/** The answer of the platform with other tables in the PostGIS storage. */
const sinksWithTables = (tables: unknown[]) => ({
    content: SINKS.map((sink) => (sink.id === 'sink-geodaten' ? { ...sink, configuration: { tables, entityTypes: [] } } : sink)),
    last: true,
})

const MAPPINGS = [
    { key: 'katasterzujungbaum', title: 'Kataster → Jungbaum', source: structure('jungbaumzeile'), target: structure('jungbaum') },
    { key: 'katasterzusensorbaum', title: 'Kataster → Sensor-Jungbaum', source: structure('jungbaumzeile'), target: structure('sensorjungbaum', '2.0.0') },
    { key: 'messungzufeuchtewert', title: 'Messung → Feuchtewert', source: structure('bodenfeuchtemessung'), target: structure('bodenfeuchtewert') },
    { key: 'messungzufrostmesswert', title: 'Messung → Messwert am Baum', source: structure('bodenfeuchtemessung'), target: structure('bodenfeuchtebeobachtung') },
]

const PIPELINES = [
    { id: 'p-kataster-import', source: 'src-kataster', sourceKey: 'jungbaumkatasterdb', mapping: 'katasterzujungbaum', sink: 'sink-geodaten', sinkKey: 'geodatenspeicher', target: { tableId: 'table-jungbaeume' } },
    // Pins the second version, so the older one must not win.
    { id: 'p-kataster-sensorik', source: 'src-kataster', sourceKey: 'jungbaumkatasterdb', mapping: 'katasterzusensorbaum', sink: 'sink-sensordaten', sinkKey: 'sensordatenspeicher', target: { port: 'ThingTree', element: structure('sensorjungbaum', '2.0.0') } },
    { id: 'p-feuchte-import', source: 'src-feed', sourceKey: 'bodenfeuchtefeed', mapping: 'messungzufeuchtewert', sink: 'sink-geodaten', sinkKey: 'geodatenspeicher', target: { tableId: 'table-feuchte' } },
    { id: 'p-feuchte-sensorik', source: 'src-feed', sourceKey: 'bodenfeuchtefeed', mapping: 'messungzufrostmesswert', sink: 'sink-sensordaten', sinkKey: 'sensordatenspeicher', target: { port: 'Observations', element: structure('bodenfeuchtebeobachtung') } },
]

type Route = unknown | (() => Response)

function instanceRoutes(structures: FakeStructure[] = STRUCTURES): Record<string, Route> {
    const routes: Record<string, Route> = {
        [`/v1/datasets/${DATASET}`]: { id: DATASET, name: 'Jungbaum-Bewässerung' },
        [`/v1/datasets/${DATASET}/pipelines?size=200&page=0`]: { content: PIPELINES.map(({ id }) => ({ id, name: id })), last: true },
        [`/v1/datasets/${DATASET}/datasinks?size=200&page=0`]: { content: SINKS, last: true },
        '/v1/datasources/src-kataster': {
            id: 'src-kataster',
            name: 'Jungbaumkataster-DB',
            // As the platform answers: settings in `connector`, the kind inside it.
            connector: { connectorType: 'SQL', dsn: 'postgres://db:5432/fachverfahren', table: 'kataster.jungbaeume', password: '********' },
            configurationUrn: urnOf('datasource', 'jungbaumkatasterdb', '1.0.0'),
            dataStructureVersion: summary('v-zeile', 's-zeile'),
        },
        '/v1/datasources/src-feed': {
            id: 'src-feed',
            name: 'Bodenfeuchte-Feed',
            connector: { connectorType: 'MQTT', urls: ['mqtt://broker:1883'], topics: ['bodenfeuchte/+'] },
            configurationUrn: urnOf('datasource', 'bodenfeuchtefeed', '1.0.0'),
            dataStructureVersion: summary('v-messung', 's-messung'),
        },
        '/v1/datastructures?size=200&page=0': {
            content: structures.map(({ id, name, versions }) => ({
                id,
                name,
                dataStructureVersions: versions.map((versionId, index) => ({
                    id: versionId,
                    dataStructureId: id,
                    version: `${index + 1}.0.0`,
                    dataStructureVersionStatus: 'RELEASED',
                })),
            })),
            last: true,
            totalPages: 1,
        },
    }
    for (const pipeline of PIPELINES) {
        routes[`/v1/datasets/${DATASET}/pipelines/${pipeline.id}`] = {
            id: pipeline.id,
            name: pipeline.id,
            model: {
                nodes: [
                    { id: 'n-source', kind: 'source', sourceRef: urnOf('datasource', pipeline.sourceKey, '1.0.0') },
                    { id: 'n-mapping', kind: 'mapping', mappingRef: urnOf('mapping', pipeline.mapping, '1.0.0') },
                    { id: 'n-sink', kind: 'sink', sinkRef: urnOf('datasink', pipeline.sinkKey, 'latest'), ...pipeline.target },
                ],
                edges: [],
            },
            dataSourceIds: [pipeline.source],
            dataSinkIds: [pipeline.sink],
        }
    }
    // As the platform serves them: a list with the logical URN, the content by id, with the
    // instance's own identities and the editor's positions.
    routes[`/v1/datasets/${DATASET}/mappings`] = MAPPINGS.map((mapping) => ({
        mappingId: `m-${mapping.key}`,
        logicalUrn: urnOf('mapping', mapping.key),
        title: mapping.title,
    }))
    for (const mapping of MAPPINGS) {
        routes[`/v1/datasets/${DATASET}/mappings/m-${mapping.key}`] = {
            mappingId: `m-${mapping.key}`,
            logicalUrn: urnOf('mapping', mapping.key),
            versionedUrn: urnOf('mapping', mapping.key, '1.0.0'),
            version: '1.0.0',
            title: mapping.title,
            source: mapping.source,
            target: mapping.target,
            fields: {},
            positions: {},
        }
    }
    for (const { id, name, key, versions } of structures) {
        for (const [index, versionId] of versions.entries()) {
            const modelUrn = structure(key, `${index + 1}.0.0`)
            routes[`/v1/datastructures/${id}/versions/${versionId}`] = {
                id: versionId,
                modelUrn,
                model: portalModel(name, { [key]: { type: 'object', properties: { id: { type: 'string' } } } }),
                dataStructure: { id, name },
            }
        }
    }
    return routes
}

const problem = (status: number, detail: string) => () =>
    new Response(JSON.stringify({ detail }), { status, headers: { 'Content-Type': 'application/problem+json' } })

/** Serves the routes and records every URL; the version list answers 405, as the platform does. */
function fakePortal(routes: Record<string, Route>): string[] {
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
        const url = String(input)
        calls.push(url)
        const path = url.slice(BASE.length)
        if (/\/versions(\?|$)/.test(path)) return problem(405, "Request method 'GET' is not supported.")()
        const route = routes[path]
        if (route === undefined) return new Response('', { status: 404 })
        if (typeof route === 'function') return (route as () => Response)()
        return new Response(JSON.stringify(route), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }))
    return calls
}

const versionReads = (calls: string[]) => calls.filter((url) => /\/v1\/datastructures\/[^/]+\/versions\/[^/?]+$/.test(url))

const options: ExportOptions = {
    publisher: 'openurbanapps',
    slug: 'jungbaum-bewaesserung',
    version: '1.0.0',
    displayName: 'Jungbaum-Bewässerung',
    description: 'Jungbäume und ihre Bodenfeuchte.',
    maintainer: 'Open Urban Apps',
    license: 'EUPL-1.2',
    keywords: ['baum'],
    domain: 'environment',
    provenance: { datasetId: DATASET, datasetName: 'Jungbaum-Bewässerung', exportedAt: '2026-10-11' },
}

beforeEach(() => {
    vi.stubEnv('API_BASE_URL', 'http://portal.test')
    vi.stubEnv('API_PORT', '8080')
})
afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

describe('listDatasets', () => {
    it('reads what tells the datasets apart: name, status and data pool', async () => {
        fakePortal({
            '/v1/datasets?size=200&page=0': {
                content: [
                    { id: 'a', name: 'Bäume', description: 'Alle Bäume', dataSetStatus: 'AVAILABLE', datapool: { id: 'p', name: 'Umwelt' } },
                    { id: 'b', name: 'Luft', dataSetStatus: 'DRAFT', datapool: null },
                ],
                last: true,
            },
        })
        expect(await listDatasets('token')).toEqual([
            { id: 'a', name: 'Bäume', description: 'Alle Bäume', status: 'AVAILABLE', pool: 'Umwelt' },
            { id: 'b', name: 'Luft', status: 'DRAFT' },
        ])
    })
})

describe('readUseCase', () => {

    it('reads all six structures, each in the version that a source, a table or a node pins', async () => {
        fakePortal(instanceRoutes())
        const snapshot = await readUseCase('token', DATASET)
        expect(snapshot.warnings).toEqual([])
        expect(snapshot.structures.map((s) => logicalUrn(s.modelUrn)).sort()).toEqual(
            USE_CASE_KEYS.map((key) => logicalUrn(structure(key))).sort(),
        )
        expect(snapshot.structures.map((s) => s.versionId).sort()).toEqual(
            ['v-beobachtung', 'v-jungbaum', 'v-messung', 'v-sensorbaum-2', 'v-wert', 'v-zeile'],
        )
        expect(snapshot.mappings).toHaveLength(4)
    })

    it('reads a storage with its description and tables, each table with the structure of its rows', async () => {
        fakePortal(instanceRoutes())
        const snapshot = await readUseCase('token', DATASET)
        expect(snapshot.sinks).toEqual([
            {
                id: 'sink-geodaten',
                name: 'Geodaten-Speicher',
                description: 'Jungbäume und ihre Bodenfeuchte',
                dataSinkType: 'POSTGIS',
                configurationUrn: urnOf('datasink', 'geodatenspeicher', '1.0.0'),
                tables: [
                    { id: 'table-jungbaeume', name: 'jungbaeume', element: structure('jungbaum'), structureVersionId: 'v-jungbaum' },
                    { id: 'table-feuchte', name: 'bodenfeuchte', element: structure('bodenfeuchtewert'), structureVersionId: 'v-wert' },
                ],
            },
            {
                id: 'sink-sensordaten',
                name: 'Sensordaten-Speicher',
                description: undefined,
                dataSinkType: 'FROST',
                configurationUrn: urnOf('datasink', 'sensordatenspeicher', '1.0.0'),
                tables: [],
            },
        ])
    })

    it('reads the structure that an API call has of its own, next to the one of its source', async () => {
        const routes = instanceRoutes()
        routes['/v1/datasources/src-feed'] = {
            id: 'src-feed',
            name: 'Bodenfeuchte-Abruf',
            connector: {
                connectorType: 'HTTP',
                baseUrl: 'https://feuchte.example',
                apiCalls: [
                    { id: 'call-messungen', name: 'Messungen', path: '/messungen', dataStructureVersionId: null },
                    { id: 'call-laternen', name: 'Laternen', path: '/laternen', dataStructureVersionId: 'v-laterne' },
                ],
            },
            configurationUrn: urnOf('datasource', 'bodenfeuchtefeed', '1.0.0'),
            dataStructureVersion: summary('v-messung', 's-messung'),
            // As the platform answers: only the API calls that have a structure of their own.
            apiCallDataStructureVersions: [{ apiCallId: 'call-laternen', dataStructureVersion: summary('v-laterne', 's-fremd-alt') }],
        }
        fakePortal(routes)
        const snapshot = await readUseCase('token', DATASET)
        expect(snapshot.warnings).toEqual([])
        expect(snapshot.structures.map((s) => s.versionId)).toEqual(expect.arrayContaining(['v-messung', 'v-laterne']))
    })

    it('finds the structure of a table whose output names no version', async () => {
        const routes = instanceRoutes()
        const [trees, moisture] = TABLES
        routes[`/v1/datasets/${DATASET}/datasinks?size=200&page=0`] = sinksWithTables([{ ...trees, dataStructureVersion: null }, moisture])
        fakePortal(routes)
        const snapshot = await readUseCase('token', DATASET)
        expect(snapshot.warnings).toEqual([])
        expect(snapshot.sinks[0].tables[0].structureVersionId).toBe('v-jungbaum')
    })

    it('leaves out a storage and a table that wait for their deletion', async () => {
        const routes = instanceRoutes()
        const [trees, moisture] = TABLES
        const { content } = sinksWithTables([trees, { ...moisture, status: 'SCHEDULED_FOR_DELETION' }])
        routes[`/v1/datasets/${DATASET}/datasinks?size=200&page=0`] = {
            content: content.map((sink) => (sink.id === 'sink-sensordaten' ? { ...sink, status: 'SCHEDULED_FOR_DELETION' } : sink)),
            last: true,
        }
        fakePortal(routes)
        const snapshot = await readUseCase('token', DATASET)
        expect(snapshot.sinks.map((sink) => [sink.id, sink.tables.map((table) => table.id)])).toEqual([['sink-geodaten', ['table-jungbaeume']]])
    })

    it('describes a structure by its own description, and by the note on its version without one', async () => {
        const routes = instanceRoutes()
        const note = (id: string, versionId: string, description: string) => {
            const path = `/v1/datastructures/${id}/versions/${versionId}`
            routes[path] = { ...(routes[path] as Record<string, unknown>), description }
        }
        routes['/v1/datastructures/s-jungbaum'] = { id: 's-jungbaum', name: 'Jungbaum', description: 'Ein Jungbaum und sein Standort.' }
        note('s-jungbaum', 'v-jungbaum', 'Erste Version')
        note('s-wert', 'v-wert', 'Wert je Baum')
        const calls = fakePortal(routes)
        const snapshot = await readUseCase('token', DATASET)
        const descriptions = Object.fromEntries(snapshot.structures.map((s) => [s.dataStructureId, s.description]))
        expect(descriptions).toMatchObject({ 's-jungbaum': 'Ein Jungbaum und sein Standort.', 's-wert': 'Wert je Baum' })
        expect(descriptions['s-zeile']).toBeUndefined()
        expect(snapshot.warnings).toEqual([])
        // One read per structure of the use case, and none for those the search only opened.
        const reads = calls.filter((url) => /\/v1\/datastructures\/[^/?]+$/.test(url))
        expect(reads).toHaveLength(6)
        expect(reads.some((url) => url.endsWith('/s-fremd-neu'))).toBe(false)
    })

    it('warns about a description it cannot read, and still exports the structure', async () => {
        const routes = instanceRoutes()
        routes['/v1/datastructures/s-jungbaum'] = problem(500, 'Interner Fehler')
        fakePortal(routes)
        const snapshot = await readUseCase('token', DATASET)
        expect(snapshot.structures).toHaveLength(6)
        expect(snapshot.warnings).toEqual(['Beschreibung der Datenstruktur „Jungbaum“ konnte nicht gelesen werden: Interner Fehler'])
    })

    it("keeps a mapping's content and leaves the instance's identities and positions out", async () => {
        fakePortal(instanceRoutes())
        const snapshot = await readUseCase('token', DATASET)
        const mapping = snapshot.mappings.find((m) => m.urn === urnOf('mapping', 'katasterzujungbaum'))
        expect(mapping?.document).toEqual({
            title: 'Kataster → Jungbaum',
            source: structure('jungbaumzeile'),
            target: structure('jungbaum'),
            fields: {},
        })
    })

    it('never asks for the version list the platform refuses, and reads each version once', async () => {
        const calls = fakePortal(instanceRoutes())
        await readUseCase('token', DATASET)
        expect(calls.filter((url) => /\/versions(\?|$)/.test(url))).toEqual([])
        const reads = versionReads(calls)
        expect(reads.length).toBe(new Set(reads).size)
        // The search stops once both FROST targets are found, so the oldest row is never opened.
        expect(reads.some((url) => url.includes('/s-fremd-alt/'))).toBe(false)
    })

    it('hands transform a snapshot whose nodes find what they write to FROST inside the package', async () => {
        fakePortal(instanceRoutes())
        const pkg = transformSnapshot(await readUseCase('token', DATASET), options)
        expect(pkg.refusals).toEqual([])
        expect(pkg.warnings.filter((w) => w.includes('nicht Teil des Pakets'))).toEqual([])
        const beobachtung = pkg.identities.find((i) => i.from === logicalUrn(structure('bodenfeuchtebeobachtung')))
        const { nodes } = JSON.parse(pkg.files['core-ir/p-feuchte-sensorik.pipeline.json']) as { nodes: Record<string, unknown>[] }
        const element = JSON.parse(pkg.files[`core-ir/${String(nodes[2].element)}.datastructure.json`]) as Record<string, unknown>
        expect(element.$id).toBe(beobachtung?.to)
    })

    it('turns a 405 on one version read during the search into a warning', async () => {
        const routes = instanceRoutes()
        routes['/v1/datastructures/s-beobachtung/versions/v-beobachtung'] = problem(405, "Request method 'GET' is not supported.")
        fakePortal(routes)
        const snapshot = await readUseCase('token', DATASET)
        expect(snapshot.structures).toHaveLength(5)
        const missing = `Struktur ${structure('bodenfeuchtebeobachtung')} wurde nicht gefunden - eine Strukturversion war nicht lesbar: v-beobachtung (Request method 'GET' is not supported.)`
        expect(snapshot.warnings).toContain(`Pipeline p-feuchte-sensorik: ${missing}`)
        expect(snapshot.warnings).toContain(`Mapping ${urnOf('mapping', 'messungzufrostmesswert', '1.0.0')}: ${missing}`)
    })

    it('warns about an element URN no structure of the instance pins', async () => {
        const routes = instanceRoutes()
        const unknown = structure('gibtesnicht')
        const [trees, moisture] = TABLES
        routes[`/v1/datasets/${DATASET}/datasinks?size=200&page=0`] = sinksWithTables([trees, { ...moisture, element: unknown, dataStructureVersion: null }])
        const path = `/v1/datasets/${DATASET}/pipelines/p-kataster-sensorik`
        const { model, ...pipeline } = routes[path] as { model: { nodes: Record<string, unknown>[] } }
        const nodes = model.nodes.map((node) => (node.kind === 'sink' ? { ...node, element: unknown } : node))
        routes[path] = { ...pipeline, model: { ...model, nodes } }
        const calls = fakePortal(routes)
        const snapshot = await readUseCase('token', DATASET)
        expect(snapshot.warnings).toEqual([
            `Datensenke Geodaten-Speicher, Tabelle bodenfeuchte: Struktur ${unknown} ist auf dieser Instanz nicht auffindbar`,
            `Pipeline p-kataster-sensorik: Struktur ${unknown} ist auf dieser Instanz nicht auffindbar`,
        ])
        expect(snapshot.sinks[0].tables[1].structureVersionId).toBeUndefined()
        // The mappings still name both structures, so they are found all the same.
        expect(snapshot.structures).toHaveLength(6)
        expect(versionReads(calls).some((url) => url.includes('/s-fremd-alt/'))).toBe(true)
    })

    it('flags the name of a pipeline it had to make up, and only that one', async () => {
        const routes = instanceRoutes()
        const nameless = { ...(routes[`/v1/datasets/${DATASET}/pipelines/p-feuchte-import`] as Record<string, unknown>) }
        delete nameless.name
        routes[`/v1/datasets/${DATASET}/pipelines/p-feuchte-import`] = nameless
        fakePortal(routes)
        const snapshot = await readUseCase('token', DATASET)
        expect(snapshot.pipelines.filter((p) => p.unnamed).map((p) => p.id)).toEqual(['p-feuchte-import'])
    })

    it('reports a structure list it cannot read instead of failing the inventory', async () => {
        const routes = instanceRoutes()
        routes['/v1/datastructures?size=200&page=0'] = problem(500, 'Interner Fehler')
        fakePortal(routes)
        const snapshot = await readUseCase('token', DATASET)
        expect(snapshot.structures).toHaveLength(4)
        expect(snapshot.warnings).toContain(
            `Pipeline p-kataster-sensorik: Struktur ${structure('sensorjungbaum', '2.0.0')} konnte nicht gesucht werden: Interner Fehler`,
        )
    })

    it('stops after the read bound and says so', async () => {
        const crowd = Array.from({ length: 301 }, (_, index) => ({ id: `s-${index}`, name: `Fremd ${index}`, key: `fremd${index}`, versions: [`v-${index}`] }))
        const routes = instanceRoutes([...crowd, ...STRUCTURES])
        const calls = fakePortal(routes)
        const snapshot = await readUseCase('token', DATASET)
        // The four summary reads, then exactly the bound.
        expect(versionReads(calls)).toHaveLength(4 + 300)
        expect(snapshot.warnings).toContain(
            `Pipeline p-kataster-sensorik: Struktur ${structure('sensorjungbaum', '2.0.0')} wurde in den ersten 300 Strukturversionen nicht gefunden - Suche abgebrochen`,
        )
    })

    it('still fails when the pipelines cannot be read', async () => {
        const routes = instanceRoutes()
        routes[`/v1/datasets/${DATASET}/pipelines?size=200&page=0`] = problem(500, 'Interner Fehler')
        fakePortal(routes)
        await expect(readUseCase('token', DATASET)).rejects.toBeInstanceOf(PortalReadError)
    })
})
