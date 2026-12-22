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
                dataSinkType: 'POSTGIS',
                configuration: {
                    // The read API tags every sink configuration with its kind.
                    type: 'POSTGIS',
                    tableName: 'kiez_baeume',
                    element: `${KIEZBAUM_CATALOG}:1.0.0`,
                    dataStructureVersion: { id: 'v-kiez', dataStructureId: 's-kiez' },
                },
                configurationUrn: SINK_URN,
                structureVersionId: 'v-kiez',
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
                        { id: 'n-sink', kind: 'sink', sinkRef: SINK_URN },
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

    it('drops the read API\'s kind tag from sinks, which a FROST install refuses', () => {
        const postgis = JSON.parse(pkg.files['core-ir/kiez-baeume-tabelle.datasink.json'])
        expect(postgis).not.toHaveProperty('type')

        const frost = snapshot()
        frost.sinks[0] = { ...frost.sinks[0], dataSinkType: 'FROST', configuration: { type: 'FROST', port: 'Things', element: `${KIEZBAUM_CATALOG}:1.0.0` } }
        const files = transformSnapshot(frost, options).files
        expect(Object.keys(JSON.parse(files['core-ir/kiez-baeume-tabelle.datasink.json'])).sort())
            .toEqual(['connectionType', 'element', 'port'])
        expect(checkPackage(files)).toEqual([])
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

    it('rewrites the pipeline graph to the keys of its siblings, and keeps the layout', () => {
        expect(parse(pkg.files, 'core-ir/kataster-import.pipeline.json')).toEqual({
            nodes: [
                { id: 'n-source', kind: 'source', sourceRef: 'baumkataster-db', 'x-ui-position': { x: 0, y: 120 } },
                { id: 'n-mapping', kind: 'mapping', mappingRef: 'kataster-import' },
                { id: 'n-sink', kind: 'sink', sinkRef: 'kiez-baeume-tabelle' },
            ],
            edges: [],
        })
        expect(parse(pkg.files, 'core-ir/kiez-baeume-tabelle.datasink.json')).toEqual({
            connectionType: 'postgis',
            tableName: 'kiez_baeume',
            element: 'kiez-baum',
        })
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
