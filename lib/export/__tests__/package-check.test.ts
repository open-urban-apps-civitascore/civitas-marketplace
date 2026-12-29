import { describe, expect, it } from 'vitest'

import { checkPackage } from '@/lib/export/package-check'

import { hasPython, runShippedValidator } from './shipped-validator'

type Document = Record<string, unknown>

const ID = 'urn:openurbanapps:usecase:test'
/** How the check reports what the install's own assembly refuses. */
const refused = (problem: string) => `Die Installation würde das Paket ablehnen: ${ID}: ${problem}`

const structureUrn = (name: string) => `urn:core:standard:openurbanapps:datastructure:test:${name}:abcdefghij`

function validPackage(): Record<string, string> {
    return {
        'core-ir/manifest.json': JSON.stringify({
            formatVersion: 5,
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
        'core-ir/tabelle.datasink.json': JSON.stringify({
            $schema: 's',
            connectionType: 'postgis',
            tables: [{ key: 'messung', name: 'messung', element: 'messung' }],
        }),
        'core-ir/p.pipeline.json': JSON.stringify({
            nodes: [
                { id: 'a', kind: 'source', sourceRef: 'feed' },
                { id: 'b', kind: 'mapping', mappingRef: 'm' },
                { id: 'c', kind: 'sink', sinkRef: 'tabelle', tableRef: 'messung' },
            ],
        }),
    }
}

const PLATFORM_OBSERVATIONS = 'urn:core:platform:civitas:datastructure:frost:59fe166d-a32b-8cc8-87f1-73a72615f3e8'

/** Rewrites one document of the package in place. */
function edit(files: Record<string, string>, name: string, change: (document: Document) => void) {
    const document = JSON.parse(files[`core-ir/${name}`])
    change(document)
    files[`core-ir/${name}`] = JSON.stringify(document)
}

/** Changes the node of a pipeline that writes, which is its last one. */
function editSinkNode(files: Record<string, string>, name: string, change: (node: Document) => void) {
    edit(files, name, (pipeline) => change((pipeline.nodes as Document[]).at(-1)!))
}

/** Changes the node of a pipeline that reads, which is its first one. */
function editSourceNode(files: Record<string, string>, name: string, change: (node: Document) => void) {
    edit(files, name, (pipeline) => change((pipeline.nodes as Document[])[0]))
}

function addMember(files: Record<string, string>, member: { kind: string; key: string; name?: string; dataSet?: string }, content: Document) {
    edit(files, 'manifest.json', (manifest) => {
        manifest.members = [...(manifest.members as Document[]), member]
    })
    files[`core-ir/${member.key}.${member.kind}.json`] = JSON.stringify(content)
}

/**
 * validPackage() plus a FROST flow as the Jungbaum package has it: the feed is
 * mapped into a bundled copy of the Observations structure, and the node that
 * writes it names that copy as its element.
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
    })
    addMember(files, { kind: 'pipeline', key: 'f', name: 'F', dataSet: 'test' }, {
        nodes: [
            { id: 'a', kind: 'source', sourceRef: 'feed' },
            { id: 'b', kind: 'mapping', mappingRef: 'f' },
            { id: 'c', kind: 'sink', sinkRef: 'messwerte', port: 'Observations', element: 'beobachtung' },
        ],
    })
    return files
}

/** Takes the mapping out of the FROST flow: nothing then says which element its sink node has to name. */
function withoutMapping(files: Record<string, string>, element?: string) {
    edit(files, 'f.pipeline.json', (pipeline) => {
        pipeline.nodes = [
            { id: 'a', kind: 'source', sourceRef: 'feed' },
            { id: 'c', kind: 'sink', sinkRef: 'messwerte', port: 'Observations', ...(element ? { element } : {}) },
        ]
    })
}

/** frostPackage() plus a map of the table and a flow from a source over HTTP: one of every kind that a rule is about. */
function fullPackage(): Record<string, string> {
    const files = frostPackage()
    addMember(files, { kind: 'api', key: 'karte', name: 'Karte', dataSet: 'test' }, { slug: 'karte', standard: 'OWS' })
    addMember(files, { kind: 'layer', key: 'ebene', name: 'ebene', dataSet: 'test' }, {
        sinkRef: 'tabelle',
        tableRef: 'messung',
        title: 'Messungen',
        crs: 'EPSG:4326',
        cqlFilter: 'x'.repeat(500),
        nativeBoundingBox: { minx: 13, miny: 52, maxx: 14, maxy: 53 },
        latLonBoundingBox: { minx: 13, miny: 52, maxx: 14, maxy: 53 },
    })
    addMember(files, { kind: 'datasource', key: 'abruf', name: 'Abruf' }, {
        connectionType: 'http',
        baseUrl: 'https://example.org',
        apiCalls: [{ key: 'eins', path: '/a' }, { key: 'zwei', path: '/b', element: 'beobachtung' }],
        element: 'messung',
    })
    addMember(files, { kind: 'pipeline', key: 'h', name: 'H', dataSet: 'test' }, {
        nodes: [
            { id: 'a', kind: 'source', sourceRef: 'abruf', apiCallRef: 'eins' },
            { id: 'c', kind: 'sink', sinkRef: 'tabelle', tableRef: 'messung' },
        ],
    })
    return files
}

/** What an install or a release refuses: how a package gets there, and the reason both checks give. */
const REFUSED: [what: string, change: (files: Record<string, string>) => void, reason: string | RegExp][] = [
    ['a storage with a setting it does not have', (files) => edit(files, 'tabelle.datasink.json', (sink) => { sink.tableName = 'messung' }), /tabelle.*(Unrecognized key|unknown field).*tableName/],
    ['a storage of a type no package can have', (files) => edit(files, 'messwerte.datasink.json', (sink) => { sink.connectionType = 'ngsild' }), "connectionType: must be 'postgis' or 'frost'"],
    ['a second storage of one type in a dataset', (files) => addMember(files, { kind: 'datasink', key: 'zweite', name: 'Zweite', dataSet: 'test' }, { connectionType: 'postgis', tables: [] }), "dataset 'test' has a postgis datasink already, 'tabelle'"],
    ['a PostGIS storage without a list of tables', (files) => edit(files, 'tabelle.datasink.json', (sink) => { delete sink.tables }), 'tables: must be a list'],
    ['a table that is no object', (files) => edit(files, 'tabelle.datasink.json', (sink) => { sink.tables = ['messung'] }), /tables\[0\]: .*object/],
    ['a table with a setting it does not have', (files) => editTable(files, { id: 'messung' }), /tables\[0\]: (Unrecognized key|unknown field).*id/],
    ['two tables with one key', (files) => addTable(files, { key: 'messung', name: 'zweite', element: 'messung' }), "tables[1].key: 'messung' is used twice"],
    ['a table with a key that is no slug', (files) => editTable(files, { key: 'Messung_1' }), 'tables[0].key: must be lowercase letters and digits with inner hyphens'],
    ['two tables that the database takes for one', (files) => addTable(files, { key: 'zweite', name: 'MESSUNG', element: 'messung' }), "tables[1].name: 'MESSUNG' is used twice, the database ignores the case"],
    ['a table name that the database would have to quote', (files) => editTable(files, { name: 'mess-ung' }), 'tables[0].name: must start with a letter or underscore, followed by letters, digits and underscores'],
    ['a table name that is too long for the database', (files) => editTable(files, { name: 'm'.repeat(64) }), 'tables[0].name: must have at most 63 characters'],
    ['a table without a structure', (files) => editTable(files, { element: undefined }), /tables\[0\]\.element: (Invalid input: expected string|must be text)/],
    ['a table of a structure that is not in the package', (files) => editTable(files, { element: 'andere' }), "element 'andere' names no datastructure of the package"],
    ['a table of a structure of the platform', (files) => editTable(files, { element: PLATFORM_OBSERVATIONS }), `element '${PLATFORM_OBSERVATIONS}' is a platform FROST structure; bundle a copy of it`],
    ['a node that writes nowhere', (files) => editSinkNode(files, 'p.pipeline.json', (node) => { delete node.sinkRef }), "sink node 'c' names no data sink, its sinkRef is missing"],
    ['a node that writes to PostGIS without a table', (files) => editSinkNode(files, 'p.pipeline.json', (node) => { delete node.tableRef }), "sink node 'c' names no table, its tableRef is missing"],
    ['a node that writes to a table its storage does not have', (files) => editSinkNode(files, 'p.pipeline.json', (node) => { node.tableRef = 'andere' }), "tableRef 'andere' names no table of datasink 'tabelle'"],
    ['a node that names a port of PostGIS', (files) => editSinkNode(files, 'p.pipeline.json', (node) => { node.port = 'Things' }), "sink node 'c' states port, which a postgis data sink does not take"],
    ['a node that writes to FROST without a port', (files) => editSinkNode(files, 'f.pipeline.json', (node) => { delete node.port }), "sink node 'c' needs a port for FROST, one of Things, Observations, Datastream, ThingTree"],
    ['a node that names a table of FROST', (files) => editSinkNode(files, 'f.pipeline.json', (node) => { node.tableRef = 'messung' }), "sink node 'c' states tableRef, which a frost data sink does not take"],
    ['a node that writes another structure to FROST than its mapping makes', (files) => editSinkNode(files, 'f.pipeline.json', (node) => { node.element = 'messung' }), "sink node 'c' must name the last mapping's target 'beobachtung' as its element, or the release cannot find the match keys"],
    ['a node that writes a structure to FROST that is not in the package', (files) => withoutMapping(files, 'andere'), "element 'andere' names no datastructure of the package"],
    ['a layer without a table', (files) => edit(files, 'ebene.layer.json', (layer) => { delete layer.tableRef }), 'names no table, its tableRef is missing'],
    ['a layer of a table that its storage does not have', (files) => edit(files, 'ebene.layer.json', (layer) => { layer.tableRef = 'andere' }), "tableRef 'andere' names no table of datasink 'tabelle'"],
    ['a layer with a number where text belongs', (files) => edit(files, 'ebene.layer.json', (layer) => { layer.crs = 4326 }), 'crs must be text'],
    ['a layer with a filter that is too long', (files) => edit(files, 'ebene.layer.json', (layer) => { layer.cqlFilter = 'x'.repeat(501) }), 'cqlFilter must be text of at most 500 characters'],
    ['a layer with a box that is no object', (files) => edit(files, 'ebene.layer.json', (layer) => { layer.latLonBoundingBox = [13, 52, 14, 53] }), 'latLonBoundingBox must be an object'],
    ['a mapping whose rules are a list', (files) => edit(files, 'm.mapping.json', (mapping) => { mapping.fields = [] }), "field 'fields' is missing or not an object"],
    ['a source node without its source', (files) => editSourceNode(files, 'p.pipeline.json', (node) => { delete node.sourceRef }), "source node 'a' names no data source, its sourceRef is missing"],
    ['API calls that are no list', (files) => edit(files, 'abruf.datasource.json', (source) => { source.apiCalls = { key: 'eins' } }), 'apiCalls: must be a list'],
    ['an API call that is no object', (files) => edit(files, 'abruf.datasource.json', (source) => { source.apiCalls = ['eins'] }), 'apiCalls[0]: must be an object'],
    ['an API call without a key', (files) => editCall(files, { key: undefined }), /apiCalls\[1\]\.key: (Invalid input: expected string|must be lowercase letters)/],
    ['an API call with a key that is no slug', (files) => editCall(files, { key: 'Zwei_1' }), 'apiCalls[1].key: must be lowercase letters and digits with inner hyphens'],
    ['two API calls with one key', (files) => editCall(files, { key: 'eins' }), "apiCalls[1].key: 'eins' is used twice"],
    ['an API call with its id on one instance', (files) => editCall(files, { id: '5b0f2a4e-6a1d-4c39-9a51-1d1c33a0b0aa' }), 'apiCalls[1].id: belongs to one instance, a package names an API call by its key'],
    ['an API call with a structure version of one instance', (files) => editCall(files, { dataStructureVersionId: '3f1c2a9e-6d0b-4c57-9a41-0e5b7d2c8f10' }), 'apiCalls[1].dataStructureVersionId: belongs to one instance, a package names the structure by its key as element'],
    ['an API call of a structure that is not in the package', (files) => editCall(files, { element: 'andere' }), "element 'andere' names no datastructure of the package"],
    ['a node that reads from HTTP without an API call', (files) => editSourceNode(files, 'h.pipeline.json', (node) => { delete node.apiCallRef }), "source node 'a' names no API call, its apiCallRef is missing"],
    ['a node that reads an API call its source does not have', (files) => editSourceNode(files, 'h.pipeline.json', (node) => { node.apiCallRef = 'andere' }), "apiCallRef 'andere' names no API call of datasource 'abruf'"],
    ['a node that names an API call of a source over MQTT', (files) => editSourceNode(files, 'p.pipeline.json', (node) => { node.apiCallRef = 'eins' }), "apiCallRef 'eins' names no API call of datasource 'feed'"],
    ['a structure that refers to another one', (files) => edit(files, 'messung.datastructure.json', (structure) => { structure.properties = { letzte: { $ref: structureUrn('beobachtung') } } }), `'${structureUrn('beobachtung')}' names a structure of the package, but an install binds no reference inside a structure`],
]

const editCall = (files: Record<string, string>, change: Document) =>
    edit(files, 'abruf.datasource.json', (source) => {
        const [first, second] = source.apiCalls as Document[]
        source.apiCalls = [first, { ...second, ...change }]
    })
const editTable = (files: Record<string, string>, change: Document) =>
    edit(files, 'tabelle.datasink.json', (sink) => { sink.tables = [{ ...(sink.tables as Document[])[0], ...change }] })
const addTable = (files: Record<string, string>, table: Document) =>
    edit(files, 'tabelle.datasink.json', (sink) => { sink.tables = [...(sink.tables as Document[]), table] })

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
                'manifest.json: the package has no formatVersion, but this marketplace reads packages of format 5 only',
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
                    { id: 'c', kind: 'sink', sinkRef: 'tabelle', tableRef: 'messung' },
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
            editSinkNode(files, 'f.pipeline.json', (node) => {
                node.element = reference
            })
            return checkPackage(files)
        }

        it('reports one as a mapping target and as the element of the node that writes it', () => {
            // One message per reference, not the "names no datastructure" one on top.
            expect(flowInto(PLATFORM_OBSERVATIONS)).toEqual([
                `core-ir/f.mapping.json: target '${PLATFORM_OBSERVATIONS}' is a platform FROST structure; bundle a copy of it`,
                `core-ir/f.pipeline.json: element '${PLATFORM_OBSERVATIONS}' is a platform FROST structure; bundle a copy of it`,
            ])
        })

        it('matches the exact URN, not a prefix', () => {
            const versioned = `${PLATFORM_OBSERVATIONS}:1.0.0`
            expect(flowInto(versioned)).toEqual([refused(`mapping 'f': target '${versioned}' names no datastructure of the package`)])
        })
    })

    describe('structures that refer to each other', () => {
        const withReference = (reference: string) => {
            const files = frostPackage()
            edit(files, 'messung.datastructure.json', (structure) => {
                structure.properties = { letzte: { $ref: reference }, vorletzte: { $ref: reference } }
            })
            return checkPackage(files)
        }
        const problem = (reference: string) =>
            `core-ir/messung.datastructure.json: '${reference}' names a structure of the package, but an install binds no reference inside a structure`

        it('are reported, whatever part or version the reference names, said once', () => {
            const other = structureUrn('beobachtung')
            for (const reference of [other, `${other}:1.0.0`, `${other}#/$defs/Observation`]) {
                expect(withReference(reference)).toEqual([problem(reference)])
            }
        })

        it('are reported as well when a class refers to its own structure by $id', () => {
            expect(withReference(structureUrn('messung'))).toEqual([problem(structureUrn('messung'))])
        })

        it('are not what an $id or a structure outside the package is', () => {
            const files = frostPackage()
            const element = 'urn:core:platform:civitas:element:common:00000000-0000-4000-8000-000000000001'
            edit(files, 'beobachtung.datastructure.json', (structure) => {
                const classes = structure.$defs as Record<string, Document>
                classes.Observation = { ...classes.Observation, $id: element }
            })
            expect(checkPackage(files)).toEqual([])
            edit(files, 'messung.datastructure.json', (structure) => {
                structure.properties = { letzte: { $ref: element }, ort: { $ref: 'https://geojson.org/schema/Point.json' } }
            })
            expect(checkPackage(files)).toEqual([problem(element)])
        })
    })

    describe('the node that writes to FROST', () => {
        it('takes each of the four ports', () => {
            for (const port of ['Things', 'Observations', 'Datastream', 'ThingTree']) {
                const files = frostPackage()
                editSinkNode(files, 'f.pipeline.json', (node) => {
                    node.port = port
                })
                expect(checkPackage(files)).toEqual([])
            }
        })

        it('needs a port, and one of the set', () => {
            for (const port of [undefined, 'observations']) {
                const files = frostPackage()
                editSinkNode(files, 'f.pipeline.json', (node) => {
                    node.port = port
                })
                expect(checkPackage(files)).toEqual([
                    "core-ir/f.pipeline.json: sink node 'c' needs a port for FROST, one of Things, Observations, Datastream, ThingTree",
                ])
            }
        })

        it('may go without an element when no mapping feeds it', () => {
            const files = frostPackage()
            withoutMapping(files)
            expect(checkPackage(files)).toEqual([])
        })

        it('names the target of the last mapping when several feed it', () => {
            const files = frostPackage()
            edit(files, 'f.pipeline.json', (pipeline) => {
                const [source, mapping, sink] = pipeline.nodes as Document[]
                pipeline.nodes = [source, { id: 'b0', kind: 'mapping', mappingRef: 'm' }, mapping, sink]
            })
            expect(checkPackage(files)).toEqual([])
        })

        it('is reported when its element is another structure than that target', () => {
            const files = frostPackage()
            editSinkNode(files, 'f.pipeline.json', (node) => {
                node.element = 'messung'
            })
            expect(checkPackage(files)).toEqual([
                "core-ir/f.pipeline.json: sink node 'c' must name the last mapping's target 'beobachtung' " +
                    'as its element, or the release cannot find the match keys',
            ])
        })
    })

    describe('a sink node', () => {
        it('states nothing that its storage does not take, by its label or else its id', () => {
            const files = frostPackage()
            editSinkNode(files, 'p.pipeline.json', (node) => {
                Object.assign(node, { label: 'Tabelle', port: 'Things', element: 'messung', entityTypeId: null })
            })
            editSinkNode(files, 'f.pipeline.json', (node) => {
                node.tableId = '3f1c2a9e-6d0b-4c57-9a41-0e5b7d2c8f10'
            })
            expect(checkPackage(files)).toEqual([
                "core-ir/p.pipeline.json: sink node 'Tabelle' states port, element, which a postgis data sink does not take",
                "core-ir/f.pipeline.json: sink node 'c' states tableId, which a frost data sink does not take",
            ])
        })
    })
})

describe.skipIf(!hasPython)('the check before sharing and the script of the package repositories', () => {
    it('both accept a package with one of every kind', () => {
        const files = fullPackage()
        expect(checkPackage(files)).toEqual([])
        expect(runShippedValidator(files).errors).toEqual([])
    })

    it.each(REFUSED)('both refuse %s', (_, change, reason) => {
        const files = fullPackage()
        change(files)
        expect(checkPackage(files).join('\n')).toMatch(reason)
        const run = runShippedValidator(files)
        expect(run.errors.join('\n')).toMatch(reason)
        expect(run.status).toBe(1)
    })
})
