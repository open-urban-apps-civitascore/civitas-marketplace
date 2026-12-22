import { describe, expect, it } from 'vitest'

import { fileOf, readPackageManifest } from '@/lib/catalog/package-manifest'

/** The smallest use case that says something: one dataset and one member of three kinds. */
function manifest(changes: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        formatVersion: 4,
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
        expect(problemsOf(older)).toEqual(['the package has no formatVersion, but this marketplace reads packages of format 4 only'])
        expect(problemsOf(manifest({ formatVersion: 5 }))).toEqual([
            'the package has formatVersion 5, but this marketplace reads packages of format 4 only',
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

    it('wants a structure in every use case, and nothing but one in a data structure package', () => {
        expect(problemsOf(manifest({ members: [] }))).toEqual(['members: a use case needs at least one datastructure member'])
        const structure = manifest({ type: 'datastructure', id: 'urn:core:standard:x:datastructure:d:n:0000000000' })
        expect(problemsOf({ ...structure, members: [STRUCTURE] })).toEqual([])
        expect(problemsOf({ ...structure, members: [STRUCTURE, { kind: 'datasource', key: 'feed', name: 'Feed' }] })).toEqual([
            'members: a data structure package has exactly one member, of kind datastructure',
        ])
    })
})
