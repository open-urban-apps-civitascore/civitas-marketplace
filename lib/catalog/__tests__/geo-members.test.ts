import { describe, expect, it } from 'vitest'

import { assembleCatalogEntry } from '@/lib/catalog/assemble'
import { isDataStructureEntry, type UseCaseEntry } from '@/lib/catalog/types'
import { checkPackage } from '@/lib/export/package-check'
import { hasPython, runShippedValidator } from '@/lib/export/__tests__/shipped-validator'
import { buildInstallationRequest, summarizeInstallation } from '@/lib/install-payload'

/**
 * A use case with a map: one PostGIS sink, an OWS api that serves it, a style and a layer. The
 * same package goes through every check a geo member meets on its way: the catalogue assembly,
 * the install request, the export's package check and the package repositories' own validator.
 */
const STRUCTURE_ID = 'urn:core:standard:openurbanapps:datastructure:environment:kiezbaum:aaaaaaaaaa'
const SLD =
    '<StyledLayerDescriptor version="1.0.0"><NamedLayer><Name>baeume</Name></NamedLayer></StyledLayerDescriptor>'

type Files = Record<string, Record<string, unknown>>
type Member = Record<string, unknown> & { kind: string; key: string }

const LAYER: Member = { kind: 'layer', key: 'baeume', name: 'baeume', dataSet: 'kiez' }
const MEMBERS: Member[] = [
    { kind: 'datastructure', key: 'kiez-baum' },
    { kind: 'datasink', key: 'kiez-baeume-tabelle', name: 'Kiez-Bäume-Tabelle', dataSet: 'kiez' },
    { kind: 'api', key: 'karte', name: 'Karte der Kiez-Bäume', dataSet: 'kiez' },
    { kind: 'style', key: 'baeume-gruen', name: 'baeume-gruen', dataSet: 'kiez' },
    LAYER,
]

function packageFiles(overrides: Files = {}, members: Member[] = MEMBERS): Files {
    return {
        'manifest.json': {
            formatVersion: 5,
            id: 'urn:openurbanapps:usecase:kiez-baeume',
            type: 'usecase',
            displayName: 'Kiez-Bäume',
            description: 'Straßenbäume des Kiezes auf der Karte',
            version: '1.0.0',
            maintainer: 'Open Urban Apps',
            license: 'EUPL-1.2',
            keywords: ['baum', 'karte'],
            domain: 'environment',
            dataSets: [{ key: 'kiez', name: 'Kiez-Bäume', description: 'Straßenbäume des Kiezes' }],
            members,
            dependencies: [],
        },
        'kiez-baum.datastructure.json': {
            $id: STRUCTURE_ID,
            title: 'Kiez-Baum',
            type: 'object',
            properties: { baumId: { type: 'string' }, art: { type: 'string' } },
        },
        'kiez-baeume-tabelle.datasink.json': {
            connectionType: 'postgis',
            tables: [{ key: 'baeume', name: 'kiez_baeume', element: 'kiez-baum' }],
        },
        'karte.api.json': { slug: 'karte', standard: 'OWS', version: '1.1.0' },
        'baeume-gruen.style.json': { sldContent: SLD },
        'baeume.layer.json': {
            title: 'Straßenbäume',
            sinkRef: 'kiez-baeume-tabelle',
            tableRef: 'baeume',
            defaultStyleRef: 'baeume-gruen',
            alternativeStyleRefs: ['baeume-gruen'],
            attribute: ['baumId', 'art'],
        },
        ...overrides,
    }
}

/** The package with other fields in its layer; `undefined` takes a field out. */
function withLayer(changes: Record<string, unknown>): Files {
    const layer = { ...packageFiles()['baeume.layer.json'], ...changes }
    return packageFiles({ 'baeume.layer.json': JSON.parse(JSON.stringify(layer)) })
}

/** The package without its api: no member, and no file either. */
function withoutApi(): Files {
    const files = packageFiles({}, MEMBERS.filter((member) => member.kind !== 'api'))
    delete files['karte.api.json']
    return files
}

function assemble(files: Files): UseCaseEntry {
    const entry = assembleCatalogEntry(files['manifest.json'], (file) => files[file])
    if (isDataStructureEntry(entry)) throw new Error('expected a use case')
    return entry
}

describe('catalogue assembly of geo members', () => {
    it('assembles apis, styles and layers', () => {
        const entry = assemble(packageFiles())
        expect(entry.bundle.apis).toHaveLength(1)
        expect(entry.bundle.styles).toHaveLength(1)
        expect(entry.bundle.layers).toHaveLength(1)
    })

    it('refuses a slug the platform reserves', () => {
        expect(() => assemble(packageFiles({ 'karte.api.json': { slug: 'admin', standard: 'OWS' } }))).toThrow(/reserved/)
    })

    it('refuses a layer whose sink is not in the package', () => {
        expect(() => assemble(withLayer({ sinkRef: 'andere-tabelle' }))).toThrow(/sinkRef 'andere-tabelle' names no datasink/)
    })

    it('refuses a layer that names no table, or one its sink does not have', () => {
        expect(() => assemble(withLayer({ tableRef: undefined }))).toThrow(/layer 'baeume' names no table, its tableRef is missing/)
        expect(() => assemble(withLayer({ tableRef: 'straeucher' }))).toThrow(
            /layer 'baeume': tableRef 'straeucher' names no table of datasink 'kiez-baeume-tabelle'/,
        )
    })

    it('refuses a value of the wrong type, which the platform would refuse as well', () => {
        for (const field of ['title', 'geometryColumnRef', 'cqlFilter', 'crs']) {
            expect(() => assemble(withLayer({ [field]: 4326 }))).toThrow(`layer 'baeume': ${field} must be text`)
        }
        const box = { minX: 7, minY: 51, maxX: 8, maxY: 52 }
        expect(() => assemble(withLayer({ nativeBoundingBox: box, latLonBoundingBox: box }))).not.toThrow()
        expect(() => assemble(withLayer({ nativeBoundingBox: box, latLonBoundingBox: [7, 51, 8, 52] }))).toThrow(
            "layer 'baeume': latLonBoundingBox must be an object",
        )
    })

    it('refuses a layer whose style is not in the package', () => {
        expect(() => assemble(withLayer({ defaultStyleRef: 'rot' }))).toThrow(/defaultStyleRef 'rot' names no style/)
    })

    it('refuses layers no OWS api serves', () => {
        expect(() => assemble(withoutApi())).toThrow(/OWS api that serves/)
    })

    it('refuses an OWS api without a PostGIS sink', () => {
        const files = packageFiles({ 'kiez-baeume-tabelle.datasink.json': { connectionType: 'frost' } }, MEMBERS.filter((member) => member !== LAYER))
        expect(() => assemble(files)).toThrow(/PostGIS/)
    })

    it('refuses a layer name GeoServer cannot publish', () => {
        const members = MEMBERS.map((member) => (member === LAYER ? { ...LAYER, name: '1-baeume' } : member))
        expect(() => assemble(packageFiles({}, members))).toThrow(/layer 'baeume': name may contain only/)
    })
})

describe('install request with geo members', () => {
    const request = buildInstallationRequest(assemble(packageFiles()), 'pool-1')
    const members = request.package.members
    const byKind = (kind: string) => members.filter((member) => member.kind === kind)

    it('sends the geo members after the members they reference', () => {
        expect(members.map((member) => member.kind)).toEqual([
            'datastructure',
            'dataset',
            'api',
            'datasink',
            'style',
            'layer',
        ])
    })

    it('derives their identities from the package, the kind and the key', () => {
        expect(byKind('api')[0].urn).toMatch(/^urn:core:standard:openurbanapps:api:environment:karte:[0-9a-z]{10}$/)
        expect(byKind('style')[0].urn).toMatch(
            /^urn:core:standard:openurbanapps:style:environment:baeumegruen:[0-9a-z]{10}$/,
        )
        expect(byKind('api')[0].name).toBe('Karte der Kiez-Bäume')
    })

    it('binds the layer to its sink and styles by their identities', () => {
        const style = byKind('style')[0]
        const layer = byKind('layer')[0].content
        expect(layer.sinkRef).toBe(byKind('datasink')[0].urn)
        expect(layer.tableId).toBe('baeume')
        expect(layer.defaultStyleRef).toBe(style.urn)
        expect(layer.alternativeStyleRefs).toEqual([style.urn])
        expect(layer.attribute).toEqual(['baumId', 'art'])
    })

    it('puts the description of an api into its content, where the platform reads it', () => {
        const described = MEMBERS.map((member) =>
            member.kind === 'api' ? { ...member, description: 'Die Bäume als Kartendienst.' } : member,
        )
        const { package: sent } = buildInstallationRequest(assemble(packageFiles({}, described)), 'pool-1')
        expect(sent.members.find((member) => member.kind === 'api')?.content).toEqual({
            slug: 'karte',
            standard: 'OWS',
            version: '1.1.0',
            description: 'Die Bäume als Kartendienst.',
        })
    })
})

describe('install summary', () => {
    it('names the geo kinds only where the package had them', () => {
        const withMap = summarizeInstallation(
            {
                artifacts: [
                    { artifactType: 'DATA_SET', name: 'Kiez-Bäume' },
                    { artifactType: 'NAMED_API' },
                    { artifactType: 'LAYER' },
                ],
            },
            'Kiez-Bäume',
        )
        expect(withMap).toContain('1 API(s)')
        expect(withMap).toContain('1 Kartenebene(n)')
        expect(withMap).not.toContain('Stil')

        const withoutMap = summarizeInstallation(
            { artifacts: [{ artifactType: 'DATA_SET', name: 'Kiez-Bäume' }] },
            'Kiez-Bäume',
        )
        expect(withoutMap).not.toContain('API')
    })
})

function packageLayout(files: Files): Record<string, string> {
    return Object.fromEntries(
        Object.entries(files).map(([name, content]) => [`core-ir/${name}`, `${JSON.stringify(content, null, 2)}\n`]),
    )
}

describe('package check of the export', () => {
    it('accepts the geo members', () => {
        expect(checkPackage(packageLayout(packageFiles()))).toEqual([])
    })

    it('names a layer whose sink is not in the package', () => {
        expect(checkPackage(packageLayout(withLayer({ sinkRef: 'andere-tabelle' })))).toEqual([
            "Die Installation würde das Paket ablehnen: urn:openurbanapps:usecase:kiez-baeume: layer 'baeume': " +
                "sinkRef 'andere-tabelle' names no datasink of the package",
        ])
    })
})

describe.skipIf(!hasPython)('package repositories\' validator with geo members', () => {
    const validate = (files: Files) => runShippedValidator(packageLayout(files))

    it('accepts the geo package', () => {
        const result = validate(packageFiles())
        expect(result.output).toMatch(/^Package OK/)
        expect(result.status).toBe(0)
    })

    it('refuses layers no OWS api serves', () => {
        const result = validate(withoutApi())
        expect(result.status).toBe(1)
        expect(result.output).toContain('layers need an OWS api that serves them')
    })

    it('refuses a reserved slug', () => {
        const result = validate(packageFiles({ 'karte.api.json': { slug: 'admin', standard: 'OWS' } }))
        expect(result.status).toBe(1)
        expect(result.output).toContain("slug 'admin' is reserved by the platform")
    })
})
