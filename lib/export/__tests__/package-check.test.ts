import { describe, expect, it } from 'vitest'

import { checkPackage } from '@/lib/export/package-check'

type Document = Record<string, unknown>

const ID = 'urn:openurbanapps:usecase:test'
/** How the check reports what the install's own assembly refuses. */
const refused = (problem: string) => `Die Installation würde das Paket ablehnen: ${ID}: ${problem}`

const structureUrn = (name: string) => `urn:core:standard:openurbanapps:datastructure:test:${name}:abcdefghij`

function validPackage(): Record<string, string> {
    return {
        'core-ir/manifest.json': JSON.stringify({
            formatVersion: 4,
            id: ID,
            type: 'usecase',
            version: '1.0.0',
            displayName: 'Test',
            description: 'Test',
            maintainer: 'x',
            license: 'EUPL-1.2',
            keywords: [],
            domain: 'test',
            dataSets: [{ key: 'test', name: 'Test' }],
            members: [
                { kind: 'datastructure', key: 'messung' },
                { kind: 'datasource', key: 'feed', name: 'Feed' },
                { kind: 'mapping', key: 'm', name: 'M', dataSet: 'test' },
                { kind: 'datasink', key: 'tabelle', name: 'Tabelle', dataSet: 'test' },
                { kind: 'pipeline', key: 'p', name: 'P', dataSet: 'test' },
            ],
            dependencies: [],
        }),
        'core-ir/messung.datastructure.json': JSON.stringify({ $id: structureUrn('messung'), title: 'Messung', type: 'object' }),
        'core-ir/feed.datasource.json': JSON.stringify({ $schema: 's', connectionType: 'mqtt', element: 'messung' }),
        'core-ir/m.mapping.json': JSON.stringify({ source: 'messung', target: 'messung', fields: {} }),
        'core-ir/tabelle.datasink.json': JSON.stringify({ $schema: 's', connectionType: 'postgis', element: 'messung' }),
        'core-ir/p.pipeline.json': JSON.stringify({
            nodes: [
                { id: 'a', kind: 'source', sourceRef: 'feed' },
                { id: 'b', kind: 'mapping', mappingRef: 'm' },
                { id: 'c', kind: 'sink', sinkRef: 'tabelle' },
            ],
        }),
    }
}

const PLATFORM_OBSERVATIONS = 'urn:core:platform:civitas:datastructure:frost:Observations:4sntm03fzg'

/** Rewrites one document of the package in place. */
function edit(files: Record<string, string>, name: string, change: (document: Document) => void) {
    const document = JSON.parse(files[`core-ir/${name}`])
    change(document)
    files[`core-ir/${name}`] = JSON.stringify(document)
}

function addMember(files: Record<string, string>, member: { kind: string; key: string; name?: string; dataSet?: string }, content: Document) {
    edit(files, 'manifest.json', (manifest) => {
        manifest.members = [...(manifest.members as Document[]), member]
    })
    files[`core-ir/${member.key}.${member.kind}.json`] = JSON.stringify(content)
}

/**
 * validPackage() plus a FROST flow as the Jungbaum package has it: the feed is
 * mapped into a bundled copy of the Observations structure, and the FROST sink
 * names that copy as its element.
 */
function frostPackage(): Record<string, string> {
    const files = validPackage()
    addMember(files, { kind: 'datastructure', key: 'beobachtung' }, {
        $id: structureUrn('beobachtung'),
        title: 'Beobachtung',
        $ref: '#/$defs/Observation',
        $defs: {
            Observation: {
                type: 'object',
                properties: { result: { type: 'number' }, parameters: { type: 'object', properties: { quelle: { type: 'string' } } } },
            },
        },
    })
    addMember(files, { kind: 'mapping', key: 'f', name: 'F', dataSet: 'test' }, { source: 'messung', target: 'beobachtung', fields: {} })
    addMember(files, { kind: 'datasink', key: 'messwerte', name: 'Messwerte', dataSet: 'test' }, {
        $schema: 's',
        connectionType: 'frost',
        port: 'Observations',
        element: 'beobachtung',
    })
    addMember(files, { kind: 'pipeline', key: 'f', name: 'F', dataSet: 'test' }, {
        nodes: [
            { id: 'a', kind: 'source', sourceRef: 'feed' },
            { id: 'b', kind: 'mapping', mappingRef: 'f' },
            { id: 'c', kind: 'sink', sinkRef: 'messwerte' },
        ],
    })
    return files
}

/** Takes the mapping out of the FROST flow: nothing then says which element its sink has to name. */
function withoutMapping(files: Record<string, string>) {
    edit(files, 'f.pipeline.json', (pipeline) => {
        pipeline.nodes = [
            { id: 'a', kind: 'source', sourceRef: 'feed' },
            { id: 'c', kind: 'sink', sinkRef: 'messwerte' },
        ]
    })
}

describe('checkPackage', () => {
    it('accepts a package that hangs together', () => {
        expect(checkPackage(validPackage())).toEqual([])
        expect(checkPackage(frostPackage())).toEqual([])
    })

    it('accepts a package with a dashboard', () => {
        const files = validPackage()
        addMember(files, { kind: 'dashboard', key: 'uebersicht', dataSet: 'test' }, { tool: 'superset', files: {} })
        expect(checkPackage(files)).toEqual([])
    })

    describe('the manifest', () => {
        it('has to be there', () => {
            const files = validPackage()
            delete files['core-ir/manifest.json']
            expect(checkPackage(files)).toEqual(['core-ir/manifest.json is missing'])
        })

        it('is refused in another format, without a list of follow-up errors', () => {
            const files = validPackage()
            edit(files, 'manifest.json', (manifest) => {
                delete manifest.formatVersion
            })
            expect(checkPackage(files)).toEqual([
                'manifest.json: the package has no formatVersion, but this marketplace reads packages of format 4 only',
            ])
        })

        it('stands alone with its problems, because it says which members there are', () => {
            const files = validPackage()
            delete files['core-ir/feed.datasource.json']
            edit(files, 'manifest.json', (manifest) => {
                manifest.dataSets = [{ key: 'anders', name: 'Anders' }]
            })
            const problems = checkPackage(files)
            expect(problems).toHaveLength(3)
            expect(problems[0]).toBe("manifest.json: members[2].dataSet: 'test' is not declared in dataSets")
        })
    })

    describe('the files', () => {
        it('reports a member without its file', () => {
            const files = validPackage()
            delete files['core-ir/tabelle.datasink.json']
            expect(checkPackage(files)).toEqual(['core-ir/tabelle.datasink.json is missing, but the manifest has its member'])
        })

        it('reports a JSON file inside core-ir that no member has', () => {
            const files = validPackage()
            files['core-ir/stray.json'] = '{}'
            expect(checkPackage(files)).toEqual(['core-ir/stray.json belongs to no member of the manifest'])
        })

        it('reports a file that is no JSON object', () => {
            const files = validPackage()
            files['core-ir/m.mapping.json'] = '[]'
            files['core-ir/p.pipeline.json'] = '{'
            const errors = checkPackage(files)
            expect(errors).toHaveLength(2)
            expect(errors[0]).toBe('core-ir/m.mapping.json: not a JSON object')
            expect(errors[1]).toMatch(/^core-ir\/p\.pipeline\.json: invalid JSON/)
        })
    })

    describe('references', () => {
        const withSource = (sourceRef: string) => {
            const files = validPackage()
            edit(files, 'p.pipeline.json', (pipeline) => {
                pipeline.nodes = [{ id: 'a', kind: 'source', sourceRef }]
            })
            return checkPackage(files)
        }

        it('reports a pipeline that names no member of the package', () => {
            expect(withSource('nope')).toEqual([refused("pipeline 'p': sourceRef 'nope' names no datasource of the package")])
        })

        it('takes a key only, neither the name of the member nor a URN', () => {
            const urn = 'urn:core:standard:x:datasource:d:n:0000000000'
            for (const reference of ['Feed', urn]) {
                expect(withSource(reference)).toEqual([refused(`pipeline 'p': sourceRef '${reference}' names no datasource of the package`)])
            }
        })

        it('reports a source node that names no data source, by its label or else its id', () => {
            const files = validPackage()
            edit(files, 'p.pipeline.json', (pipeline) => {
                pipeline.nodes = [
                    { id: 'a', kind: 'source', label: 'Data source' },
                    { id: 'a2', kind: 'source', sourceRef: '' },
                    { id: 'c', kind: 'sink', sinkRef: 'tabelle' },
                ]
            })
            expect(checkPackage(files)).toEqual([
                "core-ir/p.pipeline.json: source node 'Data source' names no data source, its sourceRef is missing",
                "core-ir/p.pipeline.json: source node 'a2' names no data source, its sourceRef is missing",
            ])
        })

        it('reports a mapping side that is no structure of the package', () => {
            const files = validPackage()
            edit(files, 'm.mapping.json', (mapping) => {
                mapping.source = 'andere'
            })
            expect(checkPackage(files)).toEqual([refused("mapping 'm': source 'andere' names no datastructure of the package")])
        })

        it('does not mind two members of one name', () => {
            const files = frostPackage()
            edit(files, 'manifest.json', (manifest) => {
                for (const member of manifest.members as Document[]) if (member.kind === 'datasink') member.name = 'Senke'
            })
            expect(checkPackage(files)).toEqual([])
        })
    })

    it('refuses an identity or a name in the file, where nobody would read it', () => {
        for (const [field, value] of [['id', 'urn:core:standard:x:datasink:d:n:0000000000'], ['title', 'Anders']]) {
            const files = validPackage()
            edit(files, 'tabelle.datasink.json', (sink) => {
                sink[field] = value
            })
            expect(checkPackage(files)).toEqual([
                refused(`datasink 'tabelle' states '${field}' in its file, which belongs in the manifest or is derived`),
            ])
        }
    })

    describe('the classes of a structure', () => {
        const withClasses = (classes: Document) => {
            const files = frostPackage()
            edit(files, 'beobachtung.datastructure.json', (structure) => {
                structure.$defs = classes
            })
            return checkPackage(files)
        }
        const observation = { type: 'object', properties: { parameters: { $ref: '#/$defs/Parameters' }, more: { type: 'array', items: { $ref: '#/$defs/Parameters' } } } }

        it('may refer to each other', () => {
            expect(withClasses({ Observation: observation, Parameters: { type: 'object', properties: { quelle: { type: 'string' } } } })).toEqual([])
        })

        it('may not refer to a class the structure does not have, said once', () => {
            expect(withClasses({ Observation: observation })).toEqual([
                "core-ir/beobachtung.datastructure.json: '#/$defs/Parameters' names no class of the structure",
            ])
        })

        it('are checked for the root as well', () => {
            expect(withClasses({ Other: { type: 'object' } })).toEqual([
                "core-ir/beobachtung.datastructure.json: '#/$defs/Observation' names no class of the structure",
            ])
        })
    })

    describe('platform FROST structures', () => {
        /** The flow names `reference` on both sides, as an export leaves it when the structure is not in the package. */
        const flowInto = (reference: string) => {
            const files = frostPackage()
            edit(files, 'f.mapping.json', (mapping) => {
                mapping.target = reference
            })
            edit(files, 'messwerte.datasink.json', (sink) => {
                sink.element = reference
            })
            return checkPackage(files)
        }

        it('reports one as a mapping target and as a FROST sink element', () => {
            // One message per reference, not the "names no datastructure" one on top.
            expect(flowInto(PLATFORM_OBSERVATIONS)).toEqual([
                `core-ir/f.mapping.json: target '${PLATFORM_OBSERVATIONS}' is a platform FROST structure; bundle a copy of it`,
                `core-ir/messwerte.datasink.json: element '${PLATFORM_OBSERVATIONS}' is a platform FROST structure; bundle a copy of it`,
            ])
        })

        it('matches the exact URN, not a prefix', () => {
            const versioned = `${PLATFORM_OBSERVATIONS}:1.0.0`
            expect(flowInto(versioned)).toEqual([refused(`mapping 'f': target '${versioned}' names no datastructure of the package`)])
        })
    })

    describe('FROST sink', () => {
        it('takes each of the three ports', () => {
            for (const port of ['Things', 'Observations', 'ThingTree']) {
                const files = frostPackage()
                edit(files, 'messwerte.datasink.json', (sink) => {
                    sink.port = port
                })
                expect(checkPackage(files)).toEqual([])
            }
        })

        it('needs a port, and one of the set', () => {
            for (const port of [undefined, 'observations']) {
                const files = frostPackage()
                edit(files, 'messwerte.datasink.json', (sink) => {
                    sink.port = port
                })
                expect(checkPackage(files)).toEqual([
                    'core-ir/messwerte.datasink.json: a FROST sink needs a port, one of Things, Observations, ThingTree',
                ])
            }
        })

        it('takes no other setting, such as the read API\'s type tag', () => {
            const files = frostPackage()
            edit(files, 'messwerte.datasink.json', (sink) => {
                sink.type = 'FROST'
            })
            expect(checkPackage(files)).toEqual([
                'core-ir/messwerte.datasink.json: a FROST sink takes only a port and an element, not type',
            ])
        })

        it('may go without an element when no mapping feeds it', () => {
            const files = frostPackage()
            withoutMapping(files)
            edit(files, 'messwerte.datasink.json', (sink) => {
                delete sink.element
            })
            expect(checkPackage(files)).toEqual([])
        })

        it('cannot name an element that is no structure of the package', () => {
            const files = frostPackage()
            withoutMapping(files)
            edit(files, 'messwerte.datasink.json', (sink) => {
                sink.element = 'andere'
            })
            expect(checkPackage(files)).toEqual([refused("datasink 'messwerte': element 'andere' names no datastructure of the package")])
        })

        it('names the target of the last mapping when several feed it', () => {
            const files = frostPackage()
            edit(files, 'f.pipeline.json', (pipeline) => {
                pipeline.nodes = [
                    { id: 'a', kind: 'source', sourceRef: 'feed' },
                    { id: 'b', kind: 'mapping', mappingRef: 'm' },
                    { id: 'b2', kind: 'mapping', mappingRef: 'f' },
                    { id: 'c', kind: 'sink', sinkRef: 'messwerte' },
                ]
            })
            expect(checkPackage(files)).toEqual([])
        })

        it('is reported when its element is another structure than that target', () => {
            const files = frostPackage()
            edit(files, 'messwerte.datasink.json', (sink) => {
                sink.element = 'messung'
            })
            expect(checkPackage(files)).toEqual([
                "core-ir/f.pipeline.json: FROST sink 'messwerte' must name the last mapping's target 'beobachtung' " +
                    'as its element, or the release cannot find the match keys',
            ])
        })
    })
})
