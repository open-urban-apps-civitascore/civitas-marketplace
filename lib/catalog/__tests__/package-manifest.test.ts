import { describe, expect, it } from 'vitest'

import { fileOf, readDataSinkContent, readDataSourceContent, readPackageManifest } from '@/lib/catalog/package-manifest'

/** The smallest use case that says something: one dataset and one member of three kinds. */
function manifest(changes: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        formatVersion: 5,
        id: 'urn:openurbanapps:usecase:test',
        type: 'usecase',
        displayName: 'Test',
        description: 'Ein Testpaket',
        version: '1.0.0',
        maintainer: 'Open Urban Apps',
        license: 'EUPL-1.2',
        keywords: ['test'],
        domain: 'environment',
        dataSets: [{ key: 'luft', name: 'Luft' }],
        members: [
            { kind: 'datastructure', key: 'messung' },
            { kind: 'datasource', key: 'feed', name: 'Feed', parameters: [{ field: 'urls', label: 'Broker' }] },
            { kind: 'mapping', key: 'messung-zu-station', name: 'source-to-target', dataSet: 'luft' },
        ],
        dependencies: [],
        ...changes,
    }
}

const STRUCTURE = { kind: 'datastructure', key: 'messung' }

function problemsOf(value: unknown): string[] {
    const read = readPackageManifest(value)
    return 'problems' in read ? read.problems : []
}

describe('readPackageManifest', () => {
    it('reads a package document, and names the file of a member by its key and kind', () => {
        const read = readPackageManifest(manifest())
        if ('problems' in read) throw new Error(read.problems.join('; '))
        expect(read.manifest.members.map(fileOf)).toEqual([
            'messung.datastructure.json',
            'feed.datasource.json',
            'messung-zu-station.mapping.json',
        ])
    })

    it('says that a package has another format, and nothing else', () => {
        const { formatVersion: _formatVersion, ...older } = manifest({ members: { dataStructures: [] } })
        expect(problemsOf(older)).toEqual(['the package has no formatVersion, but this marketplace reads packages of format 5 only'])
        expect(problemsOf(manifest({ formatVersion: 4 }))).toEqual([
            'the package has formatVersion 4, but this marketplace reads packages of format 5 only',
        ])
    })

    it('reports every problem at once, each with its place', () => {
        const problems = problemsOf(manifest({ license: '', members: [STRUCTURE, { kind: 'plugin', key: 'x' }] }))
        expect(problems).toContain('license: must not be empty')
        expect(problems).toContain('members[1].kind: must be a known kind of member')
    })

    it('lets two kinds share a key, but not two members of one kind', () => {
        const twin = { kind: 'datasource', key: 'feed', name: 'Zweiter Feed' }
        expect(problemsOf(manifest({ members: [STRUCTURE, { ...twin, key: 'messung' }] }))).toEqual([])
        expect(problemsOf(manifest({ members: [STRUCTURE, twin, { ...twin, name: 'Dritter Feed' }] }))).toEqual([
            "members[2].key: 'feed' is used twice for datasource",
        ])
    })

    it('refuses two keys that would derive one identity', () => {
        const source = (key: string) => ({ kind: 'datasource', key, name: 'Feed' })
        expect(problemsOf(manifest({ members: [STRUCTURE, source('luft-feed'), source('luftfeed')] }))).toEqual([
            "members[2].key: 'luftfeed' and 'luft-feed' differ only in hyphens",
        ])
    })

    it('refuses a key that is no slug, so no file name leads out of the package', () => {
        for (const key of ['../evil', 'Feed', 'feed.json', '-feed', '']) {
            expect(problemsOf(manifest({ members: [STRUCTURE, { kind: 'datasource', key, name: 'Feed' }] }))).toEqual([
                'members[1].key: must be lowercase letters and digits with inner hyphens',
            ])
        }
    })

    it('wants a declared dataset for every member that lives in one, and for no other', () => {
        const mapping = { kind: 'mapping', key: 'm', name: 'M' }
        expect(problemsOf(manifest({ members: [STRUCTURE, { ...mapping, dataSet: 'wasser' }] }))).toEqual([
            "members[1].dataSet: 'wasser' is not declared in dataSets",
        ])
        expect(problemsOf(manifest({ members: [STRUCTURE, mapping] }))).toHaveLength(1)
        expect(problemsOf(manifest({ members: [{ ...STRUCTURE, dataSet: 'luft' }] }))).toHaveLength(1)
    })

    it('takes a description for a structure, but no name: that is the title in its file', () => {
        expect(problemsOf(manifest({ members: [{ ...STRUCTURE, description: 'Eine Messung je Station.' }] }))).toEqual([])
        expect(problemsOf(manifest({ members: [{ ...STRUCTURE, name: 'Messung' }] }))).toHaveLength(1)
    })

    it('takes install parameters for a source, but none for a storage', () => {
        const sink = { kind: 'datasink', key: 'tabellen', name: 'Tabellen', dataSet: 'luft' }
        const parameters = [{ field: 'tables', label: 'Tabellen' }]
        expect(problemsOf(manifest({ members: [STRUCTURE, sink] }))).toEqual([])
        expect(problemsOf(manifest({ members: [STRUCTURE, { ...sink, parameters }] }))).toHaveLength(1)
        expect(problemsOf(manifest({ members: [STRUCTURE, { kind: 'datasource', key: 'feed', name: 'Feed', parameters }] }))).toEqual([])
    })

    it('wants a structure in every use case, and nothing but one in a data structure package', () => {
        expect(problemsOf(manifest({ members: [] }))).toEqual(['members: a use case needs at least one datastructure member'])
        const structure = manifest({ type: 'datastructure', id: 'urn:core:standard:x:datastructure:d:n:0000000000' })
        expect(problemsOf({ ...structure, members: [STRUCTURE] })).toEqual([])
        expect(problemsOf({ ...structure, members: [STRUCTURE, { kind: 'datasource', key: 'feed', name: 'Feed' }] })).toEqual([
            'members: a data structure package has exactly one member, of kind datastructure',
        ])
    })
})

describe('readDataSourceContent', () => {
    const CALL = { key: 'pegel', name: 'Pegel', path: '/pegel' }
    const http = (...apiCalls: unknown[]) => ({ connectionType: 'http', baseUrl: 'https://pegel.example', apiCalls })
    const problemsIn = (value: unknown) => {
        const read = readDataSourceContent(value)
        return 'problems' in read ? read.problems : []
    }

    it('reads the API calls of a source by their keys, and leaves the fields of the connector to the platform', () => {
        const two = http({ ...CALL, pagination: { type: 'NEXT_LINK' } }, { key: 'orte', path: '/orte', element: 'messstelle' })
        expect(readDataSourceContent(two)).toEqual({ content: two })
        const mqtt = { connectionType: 'mqtt', element: 'messung', topics: ['luft/+'] }
        expect(readDataSourceContent(mqtt)).toEqual({ content: mqtt })
        // An unfinished source has no API call yet. The platform keeps it, and so does a package.
        expect(problemsIn({ connectionType: 'http' })).toEqual([])
        expect(problemsIn(http())).toEqual([])
    })

    it('wants a list of API calls, each with a key of its own', () => {
        expect(problemsIn({ connectionType: 'http', apiCalls: { pegel: CALL } })).toEqual(['apiCalls: must be a list'])
        expect(problemsIn(http('pegel'))).toEqual(['apiCalls[0]: must be an object'])
        expect(problemsIn(http({ ...CALL, key: 'Pegel 1' }))).toEqual([
            'apiCalls[0].key: must be lowercase letters and digits with inner hyphens',
        ])
        expect(problemsIn(http(CALL, { ...CALL, name: 'Andere' }))).toEqual(["apiCalls[1].key: 'pegel' is used twice"])
    })

    it('refuses the ids by which one instance knows an API call and its structure', () => {
        expect(problemsIn(http({ ...CALL, id: '5b0f2a4e-6a1d-4c39-9a51-1d1c33a0b0aa' }))).toEqual([
            'apiCalls[0].id: belongs to one instance, a package names an API call by its key',
        ])
        expect(problemsIn(http({ ...CALL, dataStructureVersionId: '3f1c2a9e-6d0b-4c57-9a41-0e5b7d2c8f10' }))).toEqual([
            'apiCalls[0].dataStructureVersionId: belongs to one instance, a package names the structure by its key as element',
        ])
    })
})

describe('readDataSinkContent', () => {
    const TABLE = { key: 'messwerte', name: 'luft_messwerte', element: 'messung' }
    const postgis = (...tables: unknown[]) => ({ connectionType: 'postgis', tables })
    const problemsIn = (value: unknown) => {
        const read = readDataSinkContent(value)
        return 'problems' in read ? read.problems : []
    }

    it('reads a PostGIS storage with its tables, and a FROST storage, which has nothing to say', () => {
        const two = { $schema: 's', ...postgis(TABLE, { key: 'stationen', name: 'stationen', element: 'station' }) }
        expect(readDataSinkContent(two)).toEqual({ content: two })
        expect(readDataSinkContent({ connectionType: 'frost' })).toEqual({ content: { connectionType: 'frost' } })
        // The platform keeps a storage without a table, and so does a package.
        expect(problemsIn(postgis())).toEqual([])
    })

    it('refuses what format 4 stated about the one table or the port', () => {
        expect(problemsIn({ connectionType: 'postgis', tableName: 'luft', element: 'messung' })).toEqual([
            'tables: must be a list',
            'Unrecognized keys: "tableName", "element"',
        ])
        expect(problemsIn({ connectionType: 'frost', port: 'Observations' })).toEqual(['Unrecognized key: "port"'])
        expect(problemsIn({ connectionType: 'frost', tables: [] })).toEqual(['Unrecognized key: "tables"'])
    })

    it('refuses a type of storage that no install creates', () => {
        for (const value of [{ connectionType: 'ngsi-ld' }, { connectionType: 'POSTGIS', tables: [] }, {}]) {
            expect(problemsIn(value)).toEqual(["connectionType: must be 'postgis' or 'frost'"])
        }
        expect(problemsIn([])).toEqual(["must be an object"])
    })

    it('wants a table name that the database takes', () => {
        const named = (name: unknown) => problemsIn(postgis({ ...TABLE, name }))
        expect(named('_Luft_2')).toEqual([])
        expect(named('l'.repeat(63))).toEqual([])
        expect(named('l'.repeat(64))).toEqual(['tables[0].name: must have at most 63 characters'])
        for (const name of ['2_luft', 'luft-werte', 'luft werte', 'schema.luft', 'größe', '']) {
            expect(named(name)).toEqual(['tables[0].name: must start with a letter or underscore, followed by letters, digits and underscores'])
        }
    })

    it('refuses two tables of one key, or of one name in whichever case', () => {
        const second = { key: 'stationen', name: 'stationen', element: 'station' }
        expect(problemsIn(postgis(TABLE, { ...second, key: 'messwerte' }))).toEqual(["tables[1].key: 'messwerte' is used twice"])
        expect(problemsIn(postgis(TABLE, { ...second, name: 'Luft_Messwerte' }))).toEqual([
            "tables[1].name: 'Luft_Messwerte' is used twice, the database ignores the case",
        ])
    })
})
