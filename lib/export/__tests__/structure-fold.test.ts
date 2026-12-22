import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import type { SnapshotStructure } from '@/lib/export/portal-reader'
import { foldStructure } from '@/lib/export/structure-fold'
import { transformSnapshots } from '@/lib/export/transform'

import { portalModel } from './portal-structure'

/**
 * The fixtures are four structures of one instance: `<name>.version.json` is the portal's answer
 * to GET /v1/datastructures/{id}/versions/{versionId}, with neutral names, and
 * `<name>.folded.json` the same structure as a package carries it, a $defs library that installs
 * and releases. Only the top-level $id differs: the export gives the package's own, folding keeps
 * what it gets.
 */
const FIXTURES = join(__dirname, 'fixtures', 'structure-fold')
const read = (file: string) => JSON.parse(readFileSync(join(FIXTURES, file), 'utf8')) as Record<string, unknown>
const modelOf = (name: string) => read(`${name}.version.json`).model as Record<string, unknown>

const ROOT_ID = 'urn:core:platform:civitas:datastructure:common:aaaaaaaa-0000-0000-0000-000000000001'
const CLASS_A = 'urn:core:platform:civitas:element:common:aaaaaaaa-0000-0000-0000-00000000000a'
const CLASS_B = 'urn:core:platform:civitas:element:common:aaaaaaaa-0000-0000-0000-00000000000b'

/** A structure as the portal returns it: root class A, which holds a copy of class B. */
function expanded(overrides: { b?: Record<string, unknown>; copyOfB?: Record<string, unknown> } = {}) {
    const b = { $id: CLASS_B, type: 'object', title: 'B', properties: { name: { type: 'string' } }, ...overrides.b }
    const a = {
        type: 'object',
        title: 'A',
        properties: { child: { ...b, ...overrides.copyOfB } },
        description: 'Klasse A',
    }
    return {
        $id: ROOT_ID,
        ...a,
        title: 'Struktur',
        $defs: { A: { $id: CLASS_A, ...a }, B: b },
        $schema: 'https://json-schema.org/draft/2020-12/schema',
    }
}

describe('foldStructure', () => {
    it.each(['reading', 'station', 'tree', 'tree-row'])('folds %s into the form that installs and releases', (name) => {
        const model = modelOf(name)
        const result = foldStructure(model)

        expect(result).toEqual({ folded: { ...read(`${name}.folded.json`), $id: model.$id } })
    })

    it('keeps what a copy states besides its class, next to the reference', () => {
        const result = foldStructure(expanded({ copyOfB: { description: 'Das Kind' } }))

        expect(result).toEqual({
            folded: expect.objectContaining({
                $ref: '#/$defs/A',
                $defs: {
                    A: expect.objectContaining({ properties: { child: { $ref: '#/$defs/B', description: 'Das Kind' } } }),
                    B: { type: 'object', title: 'B', properties: { name: { type: 'string' } } },
                },
            }),
        })
    })

    it('drops the description the top level repeats from the root class', () => {
        const result = foldStructure(expanded())

        expect('folded' in result && Object.keys(result.folded)).toEqual(['$schema', '$id', 'title', '$ref', '$defs'])
    })

    it('refuses a structure without classes', () => {
        const model: Record<string, unknown> = expanded()
        delete model.$defs

        expect(foldStructure(model)).toEqual({ problem: expect.stringMatching(/keine Klassen/) })
    })

    it('refuses a structure whose root class it cannot tell', () => {
        const model = { ...expanded(), properties: { other: { type: 'string' } } }

        expect(foldStructure(model)).toEqual({ problem: expect.stringMatching(/Wurzelklasse/) })
    })

    it('refuses a copy that lacks what its class states', () => {
        const model = expanded()
        const copy = (model.$defs.A.properties as Record<string, Record<string, unknown>>).child
        delete copy.properties
        delete (model.properties as Record<string, Record<string, unknown>>).child.properties

        expect(foldStructure(model)).toEqual({ problem: expect.stringMatching(/Kopie von B/) })
    })

    it('refuses a class of another structure, written out with its $id', () => {
        const foreign = 'urn:core:platform:civitas:element:common:bbbbbbbb-0000-0000-0000-00000000000f'
        const model = expanded({ copyOfB: { $id: foreign } })

        expect(foldStructure(model)).toEqual({ problem: expect.stringMatching(/andere Struktur/) })
    })

    it('refuses a reference to another structure', () => {
        const other = 'urn:core:platform:civitas:datastructure:common:bbbbbbbb-0000-0000-0000-000000000001'
        const model = expanded()
        ;(model.$defs.B.properties as Record<string, unknown>).owner = { $ref: other }
        ;(model.$defs.A.properties.child.properties as Record<string, unknown>).owner = { $ref: other }
        ;(model.properties.child.properties as Record<string, unknown>).owner = { $ref: other }

        expect(foldStructure(model)).toEqual({ problem: expect.stringMatching(/andere Struktur/) })
    })

    it('leaves a reference to a published schema alone', () => {
        const point = { $ref: 'https://geojson.org/schema/Point.json' }
        const model = expanded({ b: { properties: { name: { type: 'string' }, position: point } } })

        expect(foldStructure(model)).toHaveProperty('folded')
    })
})

/** The other tests of the export write their structures with this helper, so it has to write what the portal does. */
describe('portalModel', () => {
    const withoutIds = (model: unknown) => JSON.parse(JSON.stringify(model, (key, value) => (key === '$id' ? undefined : value)))

    it.each(['reading', 'station', 'tree', 'tree-row'])('writes %s out as the portal returns it, but for the identities', (name) => {
        const { title, $ref, $defs } = read(`${name}.folded.json`) as { title: string; $ref: string; $defs: Record<string, Record<string, unknown>> }

        expect(withoutIds(portalModel(title, $defs, $ref.slice('#/$defs/'.length)))).toEqual(withoutIds(modelOf(name)))
    })
})

describe('the export of structures', () => {
    /** A structure version as portal-reader makes it from the portal's answer. */
    const structureOf = (name: string): SnapshotStructure => {
        const dto = read(`${name}.version.json`)
        const parent = dto.dataStructure as { id: string; name: string }
        return {
            versionId: String(dto.id),
            dataStructureId: parent.id,
            name: parent.name,
            modelUrn: String(dto.modelUrn),
            model: dto.model as Record<string, unknown>,
        }
    }
    const names = ['reading', 'station', 'tree', 'tree-row']
    const exportOf = (structures: SnapshotStructure[]) => transformSnapshots(
        [{
            dataset: { id: 'ds-1', name: 'Luft und Bäume' },
            structures,
            sources: [],
            sinks: [],
            pipelines: [],
            mappings: [],
            warnings: [],
        }],
        {
            publisher: 'stadt',
            slug: 'luft-und-baeume',
            version: '1.0.0',
            displayName: 'Luft und Bäume',
            description: 'Vier Strukturen',
            maintainer: 'Test',
            license: 'EUPL-1.2',
            keywords: [],
            domain: 'environment',
            provenance: { datasetId: 'ds-1', datasetName: 'Luft und Bäume', exportedAt: '2026-12-21' },
        },
    )

    it('writes exactly the files that installed and released, identity included', () => {
        const pkg = exportOf(names.map(structureOf))
        const files = Object.fromEntries(
            Object.entries(pkg.files)
                .filter(([path]) => path.endsWith('.datastructure.json'))
                .map(([path, text]) => [path, JSON.parse(text)]),
        )

        expect(files).toEqual({
            'core-ir/luftmessung.datastructure.json': read('reading.folded.json'),
            'core-ir/luftstation.datastructure.json': read('station.folded.json'),
            'core-ir/kiezbaum.datastructure.json': read('tree.folded.json'),
            'core-ir/baumzeile.datastructure.json': read('tree-row.folded.json'),
        })
        expect(pkg.refusals).toEqual([])
    })

    it('refuses a structure that does not fold, by its name and the cause, and leaves the snapshot alone', () => {
        const broken = structureOf('reading')
        delete broken.model.$defs
        const before = structuredClone(broken.model)

        const pkg = exportOf([broken, structureOf('tree')])

        expect(pkg.refusals).toHaveLength(1)
        expect(pkg.refusals[0]).toContain('„Luftmessung“')
        expect(pkg.refusals[0]).toContain('sie hat keine Klassen')
        // The file still shows what the portal returned, but no description at the top: no file may state one there.
        const file = JSON.parse(pkg.files['core-ir/luftmessung.datastructure.json']) as Record<string, unknown>
        expect(file).toHaveProperty('properties')
        expect(file).not.toHaveProperty('description')
        expect(broken.model).toEqual(before)
    })
})
