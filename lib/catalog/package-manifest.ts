import { z } from 'zod'

import { contactSchema, implementationSchema, mediaSchema, organisationCodeSchema, organisationSchema } from '@/lib/catalog/schema'
import { PUBLISHER_PATTERN } from '@/lib/catalog/use-case-id'
import { themeSchema } from '@/lib/catalog/vocabulary'
import { compactName } from '@/lib/export/names'

/**
 * The package document, `core-ir/manifest.json`: what a package is, which datasets it declares and
 * which members it consists of. This schema is the one definition of it. The reader, the installer,
 * the export and its pre-check all use it; `ci/validate-bundle.py` mirrors it for the package
 * repositories, which have no Node.
 *
 * The rules of the format:
 *
 * - A member is named by its `key`, a slug that is unique among the members of its kind. Its file is
 *   `core-ir/<key>.<kind>.json` (see {@link fileOf}), so the manifest lists no file names.
 * - A reference is the key of the member it names. The field says which kind is meant: `mappingRef`
 *   names a mapping, `element` a data structure. Names are for people and may repeat.
 * - Name and description stand here, and the member file holds the content only. Three kinds name
 *   themselves in their content: a data structure (`title`), a simulation (`label`) and a dashboard.
 *   The description of a data structure stands here all the same: the platform keeps it next to the
 *   model, and at the top of a model it reads as the description of the root class.
 * - A dataset has at most one storage (data sink) of a type. A PostGIS storage lists its tables, and
 *   a pipeline node or a layer names one of them by its key: `tableRef`, next to `sinkRef`. A FROST
 *   storage states nothing else: `port` and `element` belong to the pipeline node that writes to it.
 * - An HTTP source lists its API calls, and a pipeline node names one of them by its key:
 *   `apiCallRef`, next to `sourceRef`. An API call answers with the data structure of its source,
 *   unless it names one of its own as its `element`.
 * - A package states one kind of identity itself: the `$id` of a data structure, because structures
 *   refer to each other by it. Every other identity is derived from the package id, the kind and
 *   the key (`memberUrn` in lib/export/urn). So a key must not change once published.
 */

export const PACKAGE_FORMAT_VERSION = 5

const SLUG = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/

/**
 * Also the guard for the raw URLs the member files are fetched from: a URL parser normalises dot
 * segments, so a name like `../…` would leave the pinned commit. A slug has no dot and no slash.
 */
const keySchema = (max: number) =>
    z
        .string()
        .max(max, `must have at most ${max} characters`)
        .regex(SLUG, 'must be lowercase letters and digits with inner hyphens')

export const DATASET_KEY_MAX = 32
export const MEMBER_KEY_MAX = 64

const text = z.string().refine((value) => value.trim().length > 0, 'must not be empty')

/**
 * One field of a source whose value belongs to the receiving instance (broker URL, database address)
 * and not to the portable content. The member file carries the default, and the install may
 * override exactly the declared fields.
 */
const installParameterSchema = z.strictObject({
    /** Top-level field of the member's content that this parameter sets. */
    field: text,
    label: text,
    description: z.string().optional(),
})

/** One dataset of a package, which its members name by `key`. A package declares zero, one or several. */
const dataSetDeclarationSchema = z.strictObject({
    key: keySchema(DATASET_KEY_MAX),
    name: text,
    description: z.string().optional(),
})

const selfNamed = <K extends string>(kind: K) => z.strictObject({ kind: z.literal(kind), key: keySchema(MEMBER_KEY_MAX) })

const named = <K extends string>(kind: K) => selfNamed(kind).extend({ name: text, description: z.string().optional() })

/** A member that lives in a dataset names it, also when the package has only one. */
const inDataSet = { dataSet: z.string() }

const parameters = { parameters: z.array(installParameterSchema).optional() }

/** The kinds as the platform spells them, and two the marketplace handles itself: simulation and dashboard. */
const packageMemberSchema = z.discriminatedUnion(
    'kind',
    [
        selfNamed('datastructure').extend({ description: z.string().optional() }),
        named('datasource').extend(parameters),
        selfNamed('simulation'),
        named('mapping').extend(inDataSet),
        named('datasink').extend(inDataSet),
        named('pipeline').extend(inDataSet),
        named('api').extend(inDataSet),
        selfNamed('style').extend({ name: text, ...inDataSet }),
        named('layer').extend(inDataSet),
        selfNamed('dashboard').extend(inDataSet),
    ],
    { error: 'must be a known kind of member' },
)

const packageShape = {
    formatVersion: z.literal(PACKAGE_FORMAT_VERSION),
    displayName: text,
    description: text,
    version: text,
    maintainer: text,
    license: text,
    keywords: z.array(z.string()),
    members: z.array(packageMemberSchema),
    /** Reserved for requirements on other packages or add-ons. Always present, `[]` for now. */
    dependencies: z.array(z.unknown()),
    themes: z.array(themeSchema).optional(),
    contact: contactSchema.optional(),
    media: z.array(mediaSchema).optional(),
    implementation: implementationSchema.optional(),
    /** Code of the organisation `maintainer` names. */
    maintainerOrg: organisationCodeSchema.optional(),
    /** Organisations this share proposes for the catalogue's list; its entry adds them. */
    organisations: z.array(organisationSchema).optional(),
}

const useCaseManifestSchema = z.object({
    ...packageShape,
    type: z.literal('usecase'),
    id: z
        .string()
        .regex(new RegExp(`^urn:${PUBLISHER_PATTERN}:usecase:[a-z0-9-]+$`), 'must be urn:<publisher>:usecase:<name>'),
    /** The subject area in the identities derived for the members. */
    domain: z.string().regex(/^[a-z0-9]{1,40}$/, 'must be one lower-case word'),
    dataSets: z.array(dataSetDeclarationSchema),
})

/** A data structure on its own: its id is the `$id` of the one member. */
const dataStructureManifestSchema = z.object({
    ...packageShape,
    type: z.literal('datastructure'),
    id: text,
})

export const packageManifestSchema = z
    .discriminatedUnion('type', [useCaseManifestSchema, dataStructureManifestSchema], {
        error: "must be 'usecase' or 'datastructure'",
    })
    .check((ctx) => {
        const manifest = ctx.value
        const report = (path: PropertyKey[], message: string) =>
            ctx.issues.push({ code: 'custom', input: manifest, path, message })

        // Two keys that differ in their hyphens only would derive one identity (compactName).
        const taken = new Map<string, string>()
        const claim = (kind: string, key: string, path: PropertyKey[]) => {
            const slot = `${kind}/${compactName(key)}`
            const other = taken.get(slot)
            if (other === undefined) taken.set(slot, key)
            else report(path, other === key ? `'${key}' is used twice for ${kind}` : `'${key}' and '${other}' differ only in hyphens`)
        }
        const dataSets = manifest.type === 'usecase' ? manifest.dataSets : []
        dataSets.forEach((dataSet, index) => claim('dataset', dataSet.key, ['dataSets', index, 'key']))
        manifest.members.forEach((member, index) => {
            claim(member.kind, member.key, ['members', index, 'key'])
            if ('dataSet' in member && !dataSets.some((dataSet) => dataSet.key === member.dataSet)) {
                report(['members', index, 'dataSet'], `'${member.dataSet}' is not declared in dataSets`)
            }
        })

        const structures = manifest.members.filter((member) => member.kind === 'datastructure').length
        if (manifest.type === 'usecase' && structures === 0) {
            report(['members'], 'a use case needs at least one datastructure member')
        }
        if (manifest.type === 'datastructure' && (structures !== 1 || manifest.members.length !== 1)) {
            report(['members'], 'a data structure package has exactly one member, of kind datastructure')
        }
    })

export type PackageManifest = z.infer<typeof packageManifestSchema>
export type UseCaseManifest = Extract<PackageManifest, { type: 'usecase' }>
export type PackageMember = PackageManifest['members'][number]
export type MemberKind = PackageMember['kind']
export type MemberOf<K extends MemberKind> = Extract<PackageMember, { kind: K }>
export type DataSetDeclaration = z.infer<typeof dataSetDeclarationSchema>
export type InstallParameter = z.infer<typeof installParameterSchema>

/** The file of a member inside the package's `core-ir/` directory. */
export function fileOf(member: { kind: string; key: string }): string {
    return `${member.key}.${member.kind}.json`
}

export function membersOf<K extends MemberKind>(manifest: PackageManifest, kind: K): MemberOf<K>[] {
    return manifest.members.filter((member): member is MemberOf<K> => member.kind === kind)
}

/**
 * Fields a member file must not state, because the manifest does (name, description) or they are
 * derived (the identity). A copy in the file would be a second truth that nobody reads. A layer's
 * `title` is not among them: it is what a map shows, next to the layer's technical name.
 */
export const FIELDS_OF_THE_MANIFEST: Partial<Record<MemberKind, readonly string[]>> = {
    datastructure: ['description'],
    datasource: ['id', 'title', 'description'],
    datasink: ['id', 'title', 'description'],
    mapping: ['id', 'mappingUrn', 'name', 'title', 'description'],
    pipeline: ['id', 'name', 'title', 'description'],
    api: ['name', 'description'],
    style: ['name'],
    layer: ['layerName', 'name', 'description'],
}

/** The fields of a pipeline node that name a sibling, and the kind each one names. */
export const NODE_REFERENCES = [
    ['sourceRef', 'datasource'],
    ['lookupSourceRef', 'datasource'],
    ['mappingRef', 'mapping'],
    ['sinkRef', 'datasink'],
    ['element', 'datastructure'],
] as const

/** A field whose value is an id that only one instance knows. A package has another field for it. */
const idOfOneInstance = (instead: string) => z.never({ error: `belongs to one instance, ${instead}` }).optional()

const apiCallSchema = z.looseObject(
    {
        key: keySchema(MEMBER_KEY_MAX),
        /** The key of the data structure of its answer, if it is not the one of the source. */
        element: text.optional(),
        id: idOfOneInstance('a package names an API call by its key'),
        dataStructureVersionId: idOfOneInstance('a package names the structure by its key as element'),
    },
    { error: 'must be an object' },
)

/** The content of a data source's file. Only the API calls have rules here: the platform checks the fields of a connector. */
const dataSourceContentSchema = z
    .looseObject({ apiCalls: z.array(apiCallSchema, { error: 'must be a list' }).optional() })
    .check((ctx) => {
        const { apiCalls = [] } = ctx.value
        apiCalls.forEach(({ key }, index) => {
            if (!apiCalls.slice(0, index).some((call) => call.key === key)) return
            ctx.issues.push({ code: 'custom', input: ctx.value, path: ['apiCalls', index, 'key'], message: `'${key}' is used twice` })
        })
    })

export type DataSourceContent = z.infer<typeof dataSourceContentSchema>

const sinkTableSchema = z.strictObject({
    key: keySchema(MEMBER_KEY_MAX),
    /** The name in the database. */
    name: z
        .string()
        .max(63, 'must have at most 63 characters')
        .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'must start with a letter or underscore, followed by letters, digits and underscores'),
    /** The key of the data structure that its rows follow. */
    element: text,
})

const sinkShape = { $schema: z.string().optional() }

/** The content of a data sink's file. */
const dataSinkContentSchema = z
    .discriminatedUnion(
        'connectionType',
        [
            z.strictObject({
                ...sinkShape,
                connectionType: z.literal('postgis'),
                tables: z.array(sinkTableSchema, { error: 'must be a list' }),
            }),
            z.strictObject({ ...sinkShape, connectionType: z.literal('frost') }),
        ],
        { error: "must be 'postgis' or 'frost'" },
    )
    .check((ctx) => {
        const sink = ctx.value
        if (sink.connectionType !== 'postgis') return
        const report = (index: number, field: 'key' | 'name', message: string) =>
            ctx.issues.push({ code: 'custom', input: sink, path: ['tables', index, field], message })
        sink.tables.forEach(({ key, name }, index) => {
            const before = sink.tables.slice(0, index)
            if (before.some((table) => table.key === key)) report(index, 'key', `'${key}' is used twice`)
            if (before.some((table) => table.name.toLowerCase() === name.toLowerCase())) {
                report(index, 'name', `'${name}' is used twice, the database ignores the case`)
            }
        })
    })

export type DataSinkContent = z.infer<typeof dataSinkContentSchema>

/** `members[3].dataSet` */
function pathText(path: PropertyKey[]): string {
    return path.map((part, index) => (typeof part === 'number' ? `[${part}]` : `${index ? '.' : ''}${String(part)}`)).join('')
}

const problemsOf = (error: z.ZodError): string[] =>
    error.issues.map((issue) => (issue.path.length ? `${pathText(issue.path)}: ${issue.message}` : issue.message))

const isObject = (value: unknown): boolean => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Reads an untyped JSON value as a package document: the manifest, or everything that is wrong with it. */
export function readPackageManifest(value: unknown): { manifest: PackageManifest } | { problems: string[] } {
    if (!isObject(value)) return { problems: ['the manifest is not an object'] }
    // First and alone: a manifest in another format would fail every other rule as well.
    const { formatVersion } = value as Record<string, unknown>
    if (formatVersion !== PACKAGE_FORMAT_VERSION) {
        const found = formatVersion === undefined ? 'has no formatVersion' : `has formatVersion ${JSON.stringify(formatVersion)}`
        return { problems: [`the package ${found}, but this marketplace reads packages of format ${PACKAGE_FORMAT_VERSION} only`] }
    }
    const parsed = packageManifestSchema.safeParse(value)
    return parsed.success ? { manifest: parsed.data } : { problems: problemsOf(parsed.error) }
}

function readContent<T>(schema: z.ZodType<T>, value: unknown): { content: T } | { problems: string[] } {
    if (!isObject(value)) return { problems: ['must be an object'] }
    const parsed = schema.safeParse(value)
    return parsed.success ? { content: parsed.data } : { problems: problemsOf(parsed.error) }
}

/** Reads an untyped JSON value as the content of a data source's file, or everything that is wrong with it. */
export function readDataSourceContent(value: unknown): { content: DataSourceContent } | { problems: string[] } {
    return readContent(dataSourceContentSchema, value)
}

/** Reads an untyped JSON value as the content of a data sink's file, or everything that is wrong with it. */
export function readDataSinkContent(value: unknown): { content: DataSinkContent } | { problems: string[] } {
    return readContent(dataSinkContentSchema, value)
}
