import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { assembleCatalogEntry } from '@/lib/catalog/assemble'
import { fileOf, membersOf } from '@/lib/catalog/package-manifest'
import { checkPackage } from '@/lib/export/package-check'
import type { InstanceSnapshot } from '@/lib/export/portal-reader'
import { transformSnapshots, type ExportedPackage, type ExportOptions } from '@/lib/export/transform'
import { logicalUrn } from '@/lib/export/urn'
import { buildInstallationRequest } from '@/lib/install-payload'

import { portalModel } from './portal-structure'

/**
 * Datasets whose members carry the same names, which is the normal case: the portal titles every
 * mapping "source-to-target", and a FROST sink has no name at all, so the reader calls the first
 * one of every dataset "Senke 1". Names may repeat, keys may not, and every pipeline must come out
 * bound to the members of its own dataset.
 */
const platformUrn = (type: string, name: string, id: string, version = '1.0.0') =>
    `urn:core:platform:civitas:${type}:common:${name}:${id}:${version}`

function snapshotOf(topic: string): InstanceSnapshot {
    const id = topic.padEnd(10, 'x')
    const message = platformUrn('datastructure', 'messung', id)
    const observation = platformUrn('datastructure', 'beobachtung', id)
    const mapping = platformUrn('mapping', 'source-to-target', id)
    return {
        dataset: { id: `ds-${topic}`, name: topic },
        structures: [
            {
                versionId: `v-message-${topic}`,
                dataStructureId: `s-message-${topic}`,
                name: `${topic} Messung`,
                modelUrn: message,
                model: portalModel(`${topic} Messung`, { Messung: { type: 'object', properties: { wert: { type: 'number' } } } }),
            },
            {
                versionId: `v-observation-${topic}`,
                dataStructureId: `s-observation-${topic}`,
                name: `${topic} Beobachtung`,
                modelUrn: observation,
                model: portalModel(`${topic} Beobachtung`, { Beobachtung: { type: 'object', properties: { result: { type: 'number' } } } }),
            },
        ],
        sources: [
            {
                id: `src-${topic}`,
                name: 'Feed',
                connectorType: 'MQTT',
                configuration: { urls: ['tcp://broker:1883'], topics: [`stadt/${topic}`] },
                structureVersionId: `v-message-${topic}`,
            },
        ],
        mappings: [
            {
                urn: logicalUrn(mapping),
                document: { title: 'source-to-target', source: message, target: observation, fields: { '$.result': '$.wert' } },
            },
        ],
        sinks: [
            {
                id: `sink-${topic}`,
                name: 'Senke 1',
                unnamed: true,
                dataSinkType: 'FROST',
                configuration: { type: 'FROST', port: 'Observations', element: observation },
            },
        ],
        pipelines: [
            {
                id: `p-${topic}`,
                name: 'Untitled Pipeline',
                model: {
                    id: platformUrn('pipeline', 'untitled', id),
                    nodes: [
                        { id: 'a', kind: 'source', sourceRef: `urn:core:platform:civitas:datasource:common:src-${topic}:latest` },
                        { id: 'b', kind: 'mapping', mappingRef: mapping },
                        { id: 'c', kind: 'sink', sinkRef: `urn:core:platform:civitas:datasink:common:sink-${topic}:1.0.0` },
                    ],
                    edges: [],
                },
                dataSourceIds: [`src-${topic}`],
                dataSinkIds: [`sink-${topic}`],
            },
        ],
        warnings: [],
    }
}

const options: ExportOptions = {
    publisher: 'stadt',
    slug: 'luft-und-wasser',
    version: '1.0.0',
    displayName: 'Luft und Wasser',
    description: 'Zwei Datensätze mit gleichnamigen Teilen',
    maintainer: 'Stadt',
    license: 'EUPL-1.2',
    keywords: ['luft'],
    domain: 'environment',
    provenance: { datasetId: 'ds-luft, ds-wasser', datasetName: 'luft, wasser', exportedAt: '2026-12-17' },
}

type Document = Record<string, unknown>

const read = (pkg: ExportedPackage, file: string) => JSON.parse(pkg.files[`core-ir/${file}`]) as Document

/** The keys of one dataset's own members, what its pipeline names, and the structures its flow is about. */
function flowOf(pkg: ExportedPackage, dataSet: string) {
    const only = (kind: 'mapping' | 'datasink' | 'pipeline') => {
        const own = membersOf(pkg.manifest, kind).filter((member) => member.dataSet === dataSet)
        expect(own).toHaveLength(1)
        return { key: own[0].key, content: read(pkg, fileOf(own[0])) }
    }
    const [mapping, sink, pipeline] = [only('mapping'), only('datasink'), only('pipeline')]
    const nodes = pipeline.content.nodes as Document[]
    return {
        own: { mapping: mapping.key, sink: sink.key, pipeline: pipeline.key },
        named: { source: nodes[0].sourceRef, mapping: nodes[1].mappingRef, sink: nodes[2].sinkRef },
        structures: { source: mapping.content.source, target: mapping.content.target, element: sink.content.element },
    }
}

const requestOf = (pkg: ExportedPackage) =>
    buildInstallationRequest(assembleCatalogEntry(read(pkg, 'manifest.json'), (file) => read(pkg, file)), 'pool-1')

describe('several datasets with members of the same names', () => {
    const pkg = transformSnapshots([snapshotOf('luft'), snapshotOf('wasser')], options)

    it('passes the package check without a warning', () => {
        expect(pkg.warnings).toEqual([])
        expect(pkg.refusals).toEqual([])
        expect(checkPackage(pkg.files)).toEqual([])
    })

    it('tells members of one name apart by their dataset, and binds each pipeline to its own', () => {
        expect(flowOf(pkg, 'luft')).toEqual({
            own: { mapping: 'source-to-target-luft', sink: 'senke-1-luft', pipeline: 'untitled-pipeline-luft' },
            named: { source: 'feed', mapping: 'source-to-target-luft', sink: 'senke-1-luft' },
            structures: { source: 'luft-messung', target: 'luft-beobachtung', element: 'luft-beobachtung' },
        })
        expect(flowOf(pkg, 'wasser')).toEqual({
            own: { mapping: 'source-to-target-wasser', sink: 'senke-1-wasser', pipeline: 'untitled-pipeline-wasser' },
            named: { source: 'feed-2', mapping: 'source-to-target-wasser', sink: 'senke-1-wasser' },
            structures: { source: 'wasser-messung', target: 'wasser-beobachtung', element: 'wasser-beobachtung' },
        })
    })

    it('keeps the names people know', () => {
        expect(membersOf(pkg.manifest, 'mapping').map((member) => member.name)).toEqual(['source-to-target', 'source-to-target'])
        expect(membersOf(pkg.manifest, 'datasink').map((member) => member.name)).toEqual(['Senke 1', 'Senke 1'])
    })

    it('states an identity for the structures only, and none of the instance', () => {
        const stated = pkg.identities.map((identity) => identity.to)
        expect(stated).toHaveLength(4)
        expect(new Set(stated).size).toBe(4)
        expect(stated.every((urn) => urn.startsWith('urn:core:standard:stadt:datastructure:'))).toBe(true)
        const contents = Object.entries(pkg.files).filter(([path]) => path.startsWith('core-ir/')).map(([, content]) => content)
        expect(contents.join('\n')).not.toContain('urn:core:platform:')
    })

    it("keeps the keys of a dataset's members, in whichever order the datasets are chosen", () => {
        const turned = transformSnapshots([snapshotOf('wasser'), snapshotOf('luft')], options)
        for (const dataSet of ['luft', 'wasser']) expect(flowOf(turned, dataSet).own).toEqual(flowOf(pkg, dataSet).own)
    })

    it('uses the plain name where nothing shares it', () => {
        expect(flowOf(transformSnapshots([snapshotOf('luft')], options), 'luft').own).toEqual({
            mapping: 'source-to-target',
            sink: 'senke-1',
            pipeline: 'untitled-pipeline',
        })
    })

    it('becomes an install request in which every reference names a member', () => {
        const { members } = requestOf(pkg).package
        // Two structures, a source, a mapping, a sink, a pipeline and the dataset itself, twice.
        expect(members).toHaveLength(14)
        const identities = new Set(members.map((member) => member.urn))
        expect(identities.size).toBe(14)
        const pipelines = members.filter((member) => member.kind === 'pipeline')
        expect(pipelines).toHaveLength(2)
        for (const pipeline of pipelines) {
            const refs = (pipeline.content.nodes as Document[]).map((node) => node.sourceRef ?? node.mappingRef ?? node.sinkRef)
            expect(refs.filter((ref) => !identities.has(ref as string))).toEqual([])
        }
    })

    it('gives the members of another package of the publisher identities of their own', () => {
        const derived = (of: ExportedPackage) =>
            requestOf(of).package.members.filter((member) => member.kind !== 'datastructure').map((member) => member.urn)
        const here = derived(pkg)
        const other = derived(transformSnapshots([snapshotOf('luft'), snapshotOf('wasser')], { ...options, slug: 'noch-ein-paket' }))
        expect(other).toHaveLength(here.length)
        expect(other.filter((urn) => here.includes(urn))).toEqual([])
    })
})

describe('one dataset with members of the same names', () => {
    it('numbers the ones its own key does not tell apart', () => {
        const luft = snapshotOf('luft')
        const wasser = snapshotOf('wasser')
        const pkg = transformSnapshots(
            [{
                ...luft,
                structures: [...luft.structures, ...wasser.structures],
                sources: [...luft.sources, ...wasser.sources],
                mappings: [...luft.mappings, ...wasser.mappings],
                sinks: [...luft.sinks, ...wasser.sinks],
                pipelines: [...luft.pipelines, ...wasser.pipelines],
            }],
            options,
        )
        expect(membersOf(pkg.manifest, 'mapping').map((member) => member.key)).toEqual(['source-to-target-luft', 'source-to-target-luft-2'])
        expect(checkPackage(pkg.files)).toEqual([])
        expect(() => requestOf(pkg)).not.toThrow()
    })
})

describe('one structure in two versions', () => {
    const second = platformUrn('datastructure', 'messung', 'luftxxxxxx', '2.0.0')
    const refusal =
        'Datenstruktur „luft Messung“ kommt in mehreren Versionen vor (1.0.0, 2.0.0). ' +
        'Ein Paket enthält jede Struktur in genau einer Version, Migrationen lassen sich deshalb nicht teilen. ' +
        'Teilen Sie den Datensatz mit der Zielversion.'

    it('is refused when only a mapping and its sink name the second one, which the files cannot show', () => {
        const luft = snapshotOf('luft')
        luft.mappings[0].document.target = second
        luft.sinks[0].configuration.element = second
        const pkg = transformSnapshots([luft], options)
        expect(pkg.refusals).toEqual([refusal])
        // Both sides of the mapping became the same key, so the files look sound.
        expect(flowOf(pkg, 'luft').structures).toEqual({ source: 'luft-messung', target: 'luft-messung', element: 'luft-messung' })
        expect(checkPackage(pkg.files)).toEqual([])
    })

    it('is refused when two datasets use one version each, not silently bound to one of them', () => {
        const luft = snapshotOf('luft')
        const wasser = snapshotOf('wasser')
        wasser.structures.push({ ...luft.structures[0], versionId: 'v-message-2', modelUrn: second })
        const pkg = transformSnapshots([luft, wasser], options)
        expect(pkg.refusals).toEqual([refusal])
        expect(checkPackage(pkg.files)).toEqual([
            expect.stringContaining(
                "Die Installation würde das Paket ablehnen: urn:stadt:usecase:luft-und-wasser: datastructure 'luft-messung-2': datastructure 'luft-messung' has the same $id '",
            ),
        ])
    })
})

const hasPython = spawnSync('python3', ['--version']).status === 0

describe.skipIf(!hasPython)('several datasets against the shipped validate-bundle.py', () => {
    it("passes the package repositories' validator", () => {
        const pkg = transformSnapshots([snapshotOf('luft'), snapshotOf('wasser')], options)
        const dir = mkdtempSync(join(tmpdir(), 'export-datasets-'))
        try {
            for (const [path, content] of Object.entries(pkg.files)) {
                mkdirSync(dirname(join(dir, path)), { recursive: true })
                writeFileSync(join(dir, path), content)
            }
            const run = spawnSync('python3', ['ci/validate-bundle.py'], { cwd: dir, encoding: 'utf8' })
            expect(run.status, `${run.stdout}${run.stderr}`).toBe(0)
        } finally {
            rmSync(dir, { recursive: true, force: true })
        }
    })
})
