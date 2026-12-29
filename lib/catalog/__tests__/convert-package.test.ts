import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { VALIDATE_BUNDLE_SCRIPT } from '@/lib/export/validate-bundle-script'

/**
 * `pnpm package:convert` on packages in a temp directory: what it writes, what it removes, and that
 * it leaves a package alone that it cannot convert.
 */
const root = resolve(import.meta.dirname, '../../..')

type Json = Record<string, unknown>

const structure = (key: string): Json => ({
    $id: `urn:core:standard:stadt:datastructure:environment:${key}:aaaaaaaaaa`,
    title: key,
    type: 'object',
    properties: { id: { type: 'string' } },
})
const mapping = (target: string): Json => ({ source: 'zeile', target, fields: { '$.id': '$.id' } })
const pipeline = (mappingRef: string, sinkRef: string): Json => ({
    nodes: [
        { id: 'a', kind: 'source', sourceRef: 'feed' },
        { id: 'b', kind: 'mapping', mappingRef },
        { id: 'c', kind: 'sink', label: 'Speicher', sinkRef, 'x-ui-position': { x: 1, y: 2 } },
    ],
    edges: [],
})

/** A package of format 4: one dataset writes into two tables, one of them on a map, the other dataset into FROST. */
const FORMAT_4: Record<string, Json> = {
    'manifest.json': {
        formatVersion: 4,
        id: 'urn:stadt:usecase:baeume-und-luft',
        type: 'usecase',
        displayName: 'Bäume und Luft',
        description: 'Testpaket',
        version: '1.0.0',
        maintainer: 'Stadt',
        license: 'EUPL-1.2',
        keywords: ['test'],
        domain: 'environment',
        dataSets: [{ key: 'baeume', name: 'Bäume' }, { key: 'luft', name: 'Luft' }],
        members: [
            { kind: 'datastructure', key: 'zeile' },
            { kind: 'datastructure', key: 'baum' },
            { kind: 'datastructure', key: 'wert' },
            { kind: 'datastructure', key: 'station' },
            { kind: 'datasource', key: 'feed', name: 'Feed', parameters: [{ field: 'urls', label: 'Broker' }] },
            { kind: 'mapping', key: 'zu-baum', name: 'Zu Baum', dataSet: 'baeume' },
            { kind: 'mapping', key: 'zu-wert', name: 'Zu Wert', dataSet: 'baeume' },
            { kind: 'mapping', key: 'zu-station', name: 'Zu Station', dataSet: 'luft' },
            {
                kind: 'datasink', key: 'baum-tabelle', name: 'Baum-Tabelle', description: 'Ein Baum je Zeile.', dataSet: 'baeume',
                parameters: [{ field: 'tableName', label: 'Tabelle' }],
            },
            { kind: 'datasink', key: 'wert-tabelle', name: 'Wert-Tabelle', description: 'Die Messwerte.', dataSet: 'baeume' },
            { kind: 'datasink', key: 'messreihen', name: 'Messreihen', dataSet: 'luft' },
            { kind: 'pipeline', key: 'baum-import', name: 'Baum-Import', dataSet: 'baeume' },
            { kind: 'pipeline', key: 'wert-import', name: 'Wert-Import', dataSet: 'baeume' },
            { kind: 'pipeline', key: 'luft-import', name: 'Luft-Import', dataSet: 'luft' },
            { kind: 'api', key: 'karte', name: 'Karte', dataSet: 'baeume' },
            { kind: 'layer', key: 'baeume', name: 'baeume', dataSet: 'baeume' },
        ],
        dependencies: [],
    },
    'zeile.datastructure.json': structure('zeile'),
    'baum.datastructure.json': structure('baum'),
    'wert.datastructure.json': structure('wert'),
    'station.datastructure.json': structure('station'),
    'feed.datasource.json': { connectionType: 'mqtt', urls: ['tcp://broker:1883'], topics: ['stadt/+'], element: 'zeile' },
    'zu-baum.mapping.json': mapping('baum'),
    'zu-wert.mapping.json': mapping('wert'),
    'zu-station.mapping.json': mapping('station'),
    'baum-tabelle.datasink.json': { connectionType: 'postgis', tableName: 'baeume_2026', element: 'baum' },
    'wert-tabelle.datasink.json': { connectionType: 'postgis', tableName: 'werte', element: 'wert' },
    'messreihen.datasink.json': { connectionType: 'frost', port: 'ThingTree', element: 'station' },
    'baum-import.pipeline.json': pipeline('zu-baum', 'baum-tabelle'),
    'wert-import.pipeline.json': pipeline('zu-wert', 'wert-tabelle'),
    'luft-import.pipeline.json': pipeline('zu-station', 'messreihen'),
    'karte.api.json': { slug: 'karte', standard: 'OWS' },
    'baeume.layer.json': { title: 'Bäume', sinkRef: 'baum-tabelle', attribute: ['id'] },
}

const members = (files: Record<string, Json>) => files['manifest.json'].members as (Json & { kind: string; key: string })[]

/** The same package with a single table, so its storage has nothing to be merged with. */
const ONE_TABLE = Object.fromEntries(
    Object.entries({
        ...FORMAT_4,
        'manifest.json': { ...FORMAT_4['manifest.json'], members: members(FORMAT_4).filter(({ key }) => !key.startsWith('wert-')) },
    }).filter(([file]) => !file.startsWith('wert-')),
)

/** The one table in the format before `formatVersion`, where a reference is a title or a URN. */
const urnOf = (key: string) => String(structure(key).$id)
const OLDEST: Record<string, Json> = {
    'manifest.json': {
        id: 'urn:stadt:usecase:baeume',
        type: 'usecase',
        displayName: 'Bäume',
        description: 'Testpaket',
        version: '1.0.0',
        maintainer: 'Stadt',
        license: 'EUPL-1.2',
        keywords: ['test'],
        members: {
            dataSets: [{ key: 'baeume', name: 'Bäume' }],
            dataStructures: [{ file: 'zeile.datastructure.json' }, { file: 'baum.datastructure.json' }],
            dataSources: [{ file: 'feed.datasource.json' }],
            mappings: [{ file: 'zu-baum.mapping.json', dataSet: 'baeume' }],
            dataSinks: [{ file: 'baum-tabelle.datasink.json', dataSet: 'baeume', parameters: [{ field: 'tableName', label: 'Tabelle' }] }],
            pipelines: [{ file: 'baum-import.pipeline.json', dataSet: 'baeume' }],
        },
        dependencies: [],
    },
    'zeile.datastructure.json': { ...structure('zeile'), description: 'Eine Zeile.' },
    'baum.datastructure.json': structure('baum'),
    'feed.datasource.json': { title: 'Feed', connectionType: 'mqtt', urls: ['tcp://broker:1883'], topics: ['stadt/+'], element: urnOf('zeile') },
    'zu-baum.mapping.json': { name: 'Zu Baum', document: { source: urnOf('zeile'), target: urnOf('baum'), fields: { '$.id': '$.id' } } },
    // An older export copied the type of the portal's answer next to its own.
    'baum-tabelle.datasink.json': {
        title: 'Baum-Tabelle', connectionType: 'postgis', type: 'POSTGIS', tableName: 'baeume_2026', element: urnOf('baum'),
    },
    'baum-import.pipeline.json': {
        name: 'Baum-Import',
        model: {
            nodes: [
                { id: 'a', kind: 'source', sourceRef: 'Feed' },
                { id: 'b', kind: 'mapping', mappingRef: 'Zu Baum' },
                { id: 'c', kind: 'sink', sinkRef: 'Baum-Tabelle' },
            ],
            edges: [],
        },
    },
}

/** A FROST storage from before the port was required. */
const WITHOUT_PORT = { ...FORMAT_4, 'messreihen.datasink.json': { connectionType: 'frost', element: 'station' } }

/** A storage says something that the new format has no place for. */
const UNKNOWN_FIELD = {
    ...ONE_TABLE,
    'baum-tabelle.datasink.json': { ...FORMAT_4['baum-tabelle.datasink.json'], schemaName: 'geo' },
}

const work = mkdtempSync(join(tmpdir(), 'convert-package-'))

function write(name: string, files: Record<string, Json>, validator?: string): string {
    const dir = join(work, name)
    mkdirSync(join(dir, 'core-ir'), { recursive: true })
    for (const [file, content] of Object.entries(files)) writeFileSync(join(dir, 'core-ir', file), `${JSON.stringify(content, null, 2)}\n`)
    if (validator !== undefined) {
        mkdirSync(join(dir, 'ci'))
        writeFileSync(join(dir, 'ci', 'validate-bundle.py'), validator)
    }
    return dir
}

/** File name → text, so a second run can be compared to the first one byte by byte. */
const textsIn = (dir: string): Record<string, string> =>
    Object.fromEntries(readdirSync(join(dir, 'core-ir')).sort().map((file) => [file, readFileSync(join(dir, 'core-ir', file), 'utf8')]))
const filesIn = (dir: string): Record<string, Json> =>
    Object.fromEntries(Object.entries(textsIn(dir)).map(([file, text]) => [file, JSON.parse(text) as Json]))

function convert(...dirs: string[]): { status: number | null; output: string } {
    const run = spawnSync(join(root, 'node_modules/.bin/tsx'), ['scripts/convert-package.ts', ...dirs], { cwd: root, encoding: 'utf8' })
    return { status: run.status, output: `${run.stdout}${run.stderr}` }
}

const nodeOf = (model: Json) => (model.nodes as Json[]).find((node) => node.kind === 'sink')

describe('package:convert', () => {
    const [merged, single, oldest, withoutPort] = [
        write('merged', FORMAT_4, '# an older validator\n'),
        write('single', ONE_TABLE),
        write('oldest', OLDEST),
        write('without-port', WITHOUT_PORT),
    ]
    let run: { status: number | null; output: string }
    beforeAll(() => {
        run = convert(merged, single, oldest, withoutPort)
    }, 30_000)
    afterAll(() => rmSync(work, { recursive: true, force: true }))

    it('converts packages of every older format', () => {
        expect(run.output).not.toContain('NOT converted')
        expect(run.status).toBe(0)
        for (const dir of [merged, single, oldest, withoutPort]) expect(filesIn(dir)['manifest.json'].formatVersion).toBe(5)
    })

    it('puts the tables of a dataset into one storage and removes the files it replaces', () => {
        const files = filesIn(merged)
        expect(Object.keys(files).filter((file) => file.endsWith('.datasink.json'))).toEqual([
            'geodaten-speicher.datasink.json',
            'messreihen.datasink.json',
        ])
        expect(files['geodaten-speicher.datasink.json']).toEqual({
            connectionType: 'postgis',
            tables: [
                { key: 'baeume-2026', name: 'baeume_2026', element: 'baum' },
                { key: 'werte', name: 'werte', element: 'wert' },
            ],
        })
        expect(members(files).filter(({ kind }) => kind === 'datasink')).toEqual([
            {
                kind: 'datasink', key: 'geodaten-speicher', name: 'Geodaten-Speicher',
                description: 'Ein Baum je Zeile. Die Messwerte.', dataSet: 'baeume',
            },
            { kind: 'datasink', key: 'messreihen', name: 'Messreihen', dataSet: 'luft' },
        ])
    })

    it('names the table at every node and layer that used its storage', () => {
        const files = filesIn(merged)
        expect(nodeOf(files['baum-import.pipeline.json'])).toEqual({
            id: 'c', kind: 'sink', label: 'Speicher', sinkRef: 'geodaten-speicher', tableRef: 'baeume-2026', 'x-ui-position': { x: 1, y: 2 },
        })
        expect(nodeOf(files['wert-import.pipeline.json'])).toMatchObject({ sinkRef: 'geodaten-speicher', tableRef: 'werte' })
        expect(files['baeume.layer.json']).toEqual({
            title: 'Bäume', sinkRef: 'geodaten-speicher', tableRef: 'baeume-2026', attribute: ['id'],
        })
    })

    it('moves port and structure of a FROST storage to the node that writes to it', () => {
        const files = filesIn(merged)
        expect(files['messreihen.datasink.json']).toEqual({ connectionType: 'frost' })
        expect(nodeOf(files['luft-import.pipeline.json'])).toMatchObject({ sinkRef: 'messreihen', port: 'ThingTree', element: 'station' })
    })

    it('asks for the port that a FROST storage did not state', () => {
        expect(nodeOf(filesIn(withoutPort)['luft-import.pipeline.json'])).toEqual({
            id: 'c', kind: 'sink', label: 'Speicher', sinkRef: 'messreihen', element: 'station', 'x-ui-position': { x: 1, y: 2 },
        })
        expect(run.output).toContain("hint: core-ir/luft-import.pipeline.json: sink node 'Speicher' needs a port for FROST")
    })

    it('keeps key and name of a storage that stays alone, and drops its install parameters', () => {
        for (const dir of [single, oldest]) {
            const files = filesIn(dir)
            expect(files['baum-tabelle.datasink.json']).toEqual({
                connectionType: 'postgis',
                tables: [{ key: 'baeume-2026', name: 'baeume_2026', element: 'baum' }],
            })
            expect(members(files).find(({ key }) => key === 'baum-tabelle')).not.toHaveProperty('parameters')
            expect(nodeOf(files['baum-import.pipeline.json'])).toMatchObject({ sinkRef: 'baum-tabelle', tableRef: 'baeume-2026' })
        }
        // What the first format says about a structure still finds its way into the manifest.
        expect(members(filesIn(oldest))[0]).toEqual({ kind: 'datastructure', key: 'zeile', description: 'Eine Zeile.' })
    })

    it('brings the validator of the package up to date', () => {
        expect(readFileSync(join(merged, 'ci', 'validate-bundle.py'), 'utf8')).toBe(VALIDATE_BUNDLE_SCRIPT)
    })

    it('finds nothing to do in a second run, and touches nothing it cannot convert', () => {
        const unknown = write('unknown', UNKNOWN_FIELD)
        const newer = write('newer', { ...ONE_TABLE, 'manifest.json': { ...ONE_TABLE['manifest.json'], formatVersion: 6 } })
        const before = [merged, unknown, newer].map(textsIn)
        const { status, output } = convert(merged, unknown, newer)
        expect(output).toContain(`${merged}: up to date, nothing to do`)
        expect(output).toContain(`${unknown}: NOT converted, nothing written: baum-tabelle.datasink.json states schemaName, which format 5 has no place for`)
        expect(output).toContain(`${newer}: NOT converted, nothing written: unknown formatVersion 6`)
        expect(status).toBe(1)
        expect([merged, unknown, newer].map(textsIn)).toEqual(before)
    }, 30_000)
})
