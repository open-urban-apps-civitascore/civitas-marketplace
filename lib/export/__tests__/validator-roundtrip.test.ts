import { describe, expect, it } from 'vitest'

import { checkPackage } from '@/lib/export/package-check'
import { transformSnapshot, type ExportOptions } from '@/lib/export/transform'
import type { InstanceSnapshot } from '@/lib/export/portal-reader'
import { generatedId, simulationMembers } from '@/lib/export/simulations'

import { portalModel } from './portal-structure'
import { hasPython, runShippedValidator } from './shipped-validator'

/**
 * The acceptance test that matters: an exported package must satisfy the
 * package repositories' OWN validator (`ci/validate-bundle.py`, which every
 * export ships), not only our TypeScript port of it.
 */

const KIEZBAUM = 'urn:core:standard:openurbanapps:datastructure:environment:kiezbaum:f1i2sjhgvq'

const snapshot: InstanceSnapshot = {
    dataset: { id: 'ds', name: 'Luft und Bäume', description: 'Zwei Quellen, zwei Senken' },
    structures: [
        {
            versionId: 'v1',
            dataStructureId: 's1',
            name: 'Luftmessung',
            description: 'Feinstaub je Station',
            modelUrn: 'urn:core:instance:stadt:datastructure:default:luftmessung:aaaaaaaaaa:1.0.0',
            model: portalModel('Luftmessung', { Luftmessung: { type: 'object', properties: { pm25: { type: 'number' }, stationId: { type: 'string' } } } }),
        },
        {
            versionId: 'v2',
            dataStructureId: 's2',
            name: 'Kiez-Baum',
            modelUrn: `${KIEZBAUM}:1.0.0`,
            // A nested class, which the package carries as a reference between two classes.
            model: portalModel('Kiez-Baum', {
                KiezBaum: { type: 'object', properties: { baumId: { type: 'string' }, position: { $ref: '#/$defs/Position' } } },
                Position: { type: 'object', properties: { type: { type: 'string' }, coordinates: { type: 'array', items: { type: 'number' } } } },
            }),
        },
    ],
    sources: [
        {
            id: 'src',
            name: 'Luftmessungs-Feed',
            connectorType: 'MQTT',
            configuration: { urls: ['tcp://civitas-mosquitto:1883'], topics: ['stadt/luft/+'], client_id: 'x', password: '********' },
            configurationUrn: 'urn:core:instance:stadt:datasource:default:luftmessungsfeed:bbbbbbbbbb:1.0.0',
            structureVersionId: 'v1',
        },
    ],
    mappings: [
        {
            urn: 'urn:core:instance:stadt:mapping:default:luftzubaum:cccccccccc',
            document: {
                title: 'Luft zu Baum',
                source: 'urn:core:instance:stadt:datastructure:default:luftmessung:aaaaaaaaaa:1.0.0',
                target: `${KIEZBAUM}:1.0.0`,
                fields: { '$.baumId': '$.stationId' },
            },
        },
    ],
    sinks: [
        {
            id: 'sink',
            name: 'Baum-Tabelle',
            dataSinkType: 'POSTGIS',
            configurationUrn: 'urn:core:instance:stadt:datasink:default:baumtabelle:dddddddddd:1.0.0',
            tables: [{ id: 'table', name: 'baeume', element: `${KIEZBAUM}:1.0.0`, structureVersionId: 'v2' }],
        },
    ],
    pipelines: [
        {
            id: 'p',
            name: 'Luft-Import',
            model: {
                nodes: [
                    { id: 'a', kind: 'source', sourceRef: 'urn:core:instance:stadt:datasource:default:luftmessungsfeed:bbbbbbbbbb:1.0.0' },
                    { id: 'b', kind: 'mapping', mappingRef: 'urn:core:instance:stadt:mapping:default:luftzubaum:cccccccccc:1.0.0' },
                    { id: 'c', kind: 'sink', sinkRef: 'urn:core:instance:stadt:datasink:default:baumtabelle:dddddddddd:1.0.0', tableId: 'table' },
                ],
                edges: [],
            },
            dataSourceIds: ['src'],
            dataSinkIds: ['sink'],
        },
    ],
    warnings: [],
}

const BEOBACHTUNG = 'urn:core:instance:stadt:datastructure:default:beobachtung:eeeeeeeeee:1.0.0'

/**
 * The same dataset with a FROST flow as the platform stores it: the node that
 * writes names its port and the mapping target's versioned URN, and the
 * structure behind that URN is part of the snapshot.
 */
const frostSnapshot: InstanceSnapshot = {
    ...snapshot,
    structures: [
        ...snapshot.structures,
        {
            versionId: 'v3',
            dataStructureId: 's3',
            name: 'Beobachtung',
            modelUrn: BEOBACHTUNG,
            model: portalModel('Beobachtung', { Observation: { type: 'object', properties: { result: { type: 'number' } } } }),
        },
    ],
    mappings: [
        ...snapshot.mappings,
        {
            urn: 'urn:core:instance:stadt:mapping:default:luftzubeobachtung:gggggggggg',
            document: {
                title: 'Luft zu Beobachtung',
                source: 'urn:core:instance:stadt:datastructure:default:luftmessung:aaaaaaaaaa:1.0.0',
                target: BEOBACHTUNG,
                fields: { '$.result': '$.pm25' },
            },
        },
    ],
    sinks: [
        ...snapshot.sinks,
        {
            id: 'frost',
            name: 'Messwerte',
            dataSinkType: 'FROST',
            configurationUrn: 'urn:core:instance:stadt:datasink:default:messwerte:ffffffffff:1.0.0',
            tables: [],
        },
    ],
    pipelines: [
        ...snapshot.pipelines,
        {
            id: 'p2',
            name: 'Luft-Sensorik',
            model: {
                nodes: [
                    { id: 'a', kind: 'source', sourceRef: 'urn:core:instance:stadt:datasource:default:luftmessungsfeed:bbbbbbbbbb:1.0.0' },
                    { id: 'b', kind: 'mapping', mappingRef: 'urn:core:instance:stadt:mapping:default:luftzubeobachtung:gggggggggg:1.0.0' },
                    { id: 'c', kind: 'sink', sinkRef: 'urn:core:instance:stadt:datasink:default:messwerte:ffffffffff:1.0.0', port: 'Observations', element: BEOBACHTUNG },
                ],
                edges: [],
            },
            dataSourceIds: ['src'],
            dataSinkIds: ['frost'],
        },
    ],
}

const options: ExportOptions = {
    publisher: 'stadt',
    slug: 'luft-und-baeume',
    version: '1.0.0',
    displayName: 'Luft und Bäume',
    description: 'Zwei Quellen, zwei Senken',
    maintainer: 'Stadt',
    license: 'EUPL-1.2',
    keywords: ['luft'],
    domain: 'environment',
    provenance: { datasetId: 'ds', datasetName: 'Luft und Bäume', exportedAt: '2026-09-08' },
}

describe.skipIf(!hasPython)('exported package against the real validate-bundle.py', () => {
    it('passes the package repositories\' validator', () => {
        const pkg = transformSnapshot(snapshot, options)
        expect(pkg.refusals).toEqual([])
        const run = runShippedValidator(pkg.files)
        expect(run.errors).toEqual([])
        expect(run.status).toBe(0)
        expect(run.output).toMatch(/^Package OK/)
    })

    it('passes with demo data drafted from the structures, a table among them', () => {
        const withTable: InstanceSnapshot = {
            ...snapshot,
            structures: [
                ...snapshot.structures,
                {
                    versionId: 'v4', dataStructureId: 's4', name: 'Baumzeile', modelUrn: 'urn:core:instance:stadt:datastructure:default:baumzeile:hhhhhhhhhh:1.0.0',
                    model: portalModel('Baumzeile', { Zeile: { type: 'object', required: ['baum_id'], properties: { baum_id: { type: 'string' }, lat: { type: 'number' }, lon: { type: 'number' } } } }),
                },
            ],
            sources: [...snapshot.sources, { id: 'db', name: 'Baum-DB', connectorType: 'SQL', configuration: { table: 'baeume.zeilen' }, structureVersionId: 'v4' }],
        }
        const { simulations, warnings } = simulationMembers(withTable, [], new Set([generatedId('src'), generatedId('db')]))
        expect(warnings).toEqual([])
        expect(simulations).toHaveLength(2)
        const pkg = transformSnapshot(withTable, { ...options, simulations })
        expect(pkg.refusals).toEqual([])
        expect(checkPackage(pkg.files)).toEqual([])
        const run = runShippedValidator(pkg.files)
        expect(run.errors).toEqual([])
        expect(run.status).toBe(0)
    })

    it('passes both checks with a mapped flow into FROST', () => {
        const pkg = transformSnapshot(frostSnapshot, options)
        expect(pkg.refusals).toEqual([])
        const { nodes } = JSON.parse(pkg.files['core-ir/luft-sensorik.pipeline.json'])
        const mapping = JSON.parse(pkg.files['core-ir/luft-zu-beobachtung.mapping.json'])
        // The port travels, and the element names the same structure as the mapping's target.
        expect(nodes[2].port).toBe('Observations')
        expect([nodes[2].element, mapping.target]).toEqual(['beobachtung', 'beobachtung'])
        const run = runShippedValidator(pkg.files)
        expect(run.status).toBe(0)
        expect(run.output).toMatch(/^Package OK/)
        expect(checkPackage(pkg.files)).toEqual([])
    })

    it('passes both checks with a source over HTTP, whose API calls answer with different structures', () => {
        const [source] = snapshot.sources
        const [pipeline] = snapshot.pipelines
        const [reading, ...others] = pipeline.model.nodes as Record<string, unknown>[]
        const apiCalls = [
            { id: 'call-luft', name: 'Luft', method: 'GET', path: '/luft', body: null, dataStructureVersionId: null },
            { id: 'call-baeume', name: 'Bäume', method: 'GET', path: '/baeume', body: null, dataStructureVersionId: 'v2' },
        ]
        const pkg = transformSnapshot(
            {
                ...snapshot,
                sources: [{ ...source, connectorType: 'HTTP', configuration: { baseUrl: 'https://daten.example', apiCalls } }],
                pipelines: [{ ...pipeline, model: { ...pipeline.model, nodes: [{ ...reading, apiCallId: 'call-luft' }, ...others] } }],
            },
            options,
        )
        expect(pkg.refusals).toEqual([])
        expect(pkg.warnings).toEqual([])
        expect(checkPackage(pkg.files)).toEqual([])
        const run = runShippedValidator(pkg.files)
        expect(run.errors).toEqual([])
        expect(run.output).toMatch(/^Package OK/)
    })

    it('fails both checks when a structure states its description in the file', () => {
        const pkg = transformSnapshot(snapshot, options)
        const file = 'core-ir/luftmessung.datastructure.json'
        pkg.files[file] = JSON.stringify({ ...JSON.parse(pkg.files[file]), description: 'Feinstaub je Station' })
        const run = runShippedValidator(pkg.files)
        expect(run.status).toBe(1)
        expect(run.errors).toEqual([`${file} states 'description', which belongs in the manifest or is derived`])
        expect(checkPackage(pkg.files)).toEqual([
            `Die Installation würde das Paket ablehnen: urn:stadt:usecase:luft-und-baeume: ` +
                `datastructure 'luftmessung' states 'description' in its file, which belongs in the manifest or is derived`,
        ])
    })

    it('fails both checks when the portal saved a source node without its data source', () => {
        const [pipeline] = snapshot.pipelines
        const [, ...others] = pipeline.model.nodes as unknown[]
        const nodes = [{ id: 'a', kind: 'source', label: 'Data source' }, ...others]
        const pkg = transformSnapshot({ ...snapshot, pipelines: [{ ...pipeline, model: { ...pipeline.model, nodes } }] }, options)
        const problem = "core-ir/luft-import.pipeline.json: source node 'Data source' names no data source, its sourceRef is missing"
        const run = runShippedValidator(pkg.files)
        expect(run.status).toBe(1)
        expect(run.errors).toEqual([problem])
        expect(checkPackage(pkg.files)).toEqual([problem])
    })

    it('fails both checks when the structure written to FROST is missing from the snapshot', () => {
        // The state the export is in when the reader cannot find the structure:
        // the references stay instance URNs.
        const pkg = transformSnapshot(
            { ...frostSnapshot, structures: snapshot.structures, warnings: [] },
            options,
        )
        const run = runShippedValidator(pkg.files)
        const logical = BEOBACHTUNG.slice(0, BEOBACHTUNG.lastIndexOf(':'))
        expect(run.status).toBe(1)
        expect(run.errors).toEqual([
            `core-ir/luft-zu-beobachtung.mapping.json: target '${logical}' names no datastructure of the package`,
            `core-ir/luft-sensorik.pipeline.json: element '${logical}' names no datastructure of the package`,
        ])
        // The install's own assembly stops at the first of them, and so does the check that uses it.
        expect(checkPackage(pkg.files)).toEqual([
            `Die Installation würde das Paket ablehnen: urn:stadt:usecase:luft-und-baeume: ` +
                `mapping 'luft-zu-beobachtung': target '${logical}' names no datastructure of the package`,
        ])
    })
})
