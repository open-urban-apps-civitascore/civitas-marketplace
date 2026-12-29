import {
    FIELDS_OF_THE_MANIFEST,
    fileOf,
    membersOf,
    NODE_REFERENCES,
    readDataSinkContent,
    readDataSourceContent,
    readPackageManifest,
    type DataSinkContent,
    type MemberKind,
    type PackageManifest,
    type PackageMember,
    type UseCaseManifest,
} from '@/lib/catalog/package-manifest'
import type { BundledMember, BundledSimulation, CatalogEntry, GeneratorSpec, UseCaseEntry } from '@/lib/catalog/types'
import { isSqlSimulation } from '@/lib/catalog/types'
import { isCoreUrn, logicalUrn, memberUrn } from '@/lib/export/urn'

/**
 * Turns a package document plus its member files into a CatalogEntry — the ONE
 * assembly path for both catalogue sources: the mock fixtures hand in imported
 * JSON modules, the GitLab source hands in raw-URL fetches. Same code, same
 * checks, so the two sources cannot drift apart in install behaviour.
 *
 * A package names its members by key. This is the one place where a key becomes
 * a member: every reference is resolved to the identity (URN) of the member it
 * names, so nothing behind the assembly looks a member up by a name.
 *
 * Integrity failures throw {@link CatalogIntegrityError}: a package that does
 * not hang together (missing member file, unknown reference) must never reach
 * the install path half-assembled.
 */

export class CatalogIntegrityError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'CatalogIntegrityError'
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requireString(record: Record<string, unknown>, field: string, where: string): string {
    const value = record[field]
    if (typeof value !== 'string' || value.length === 0) {
        throw new CatalogIntegrityError(`${where}: field '${field}' is missing or not a string`)
    }
    return value
}

/** A label ends up in the simulator's name for the stream, which holds 200 characters. */
export const LABEL_MAX = 80

function requireOptionalLabel(value: unknown, where: string): void {
    if (value === undefined) return
    if (typeof value !== 'string' || value.trim().length === 0 || value.length > LABEL_MAX) {
        throw new CatalogIntegrityError(`${where}: label must be text of 1 to ${LABEL_MAX} characters`)
    }
}

/** Reads an untyped JSON value as a package document; the rules are in lib/catalog/package-manifest. */
export function parsePackageManifest(value: unknown, where: string): PackageManifest {
    const read = readPackageManifest(value)
    if ('problems' in read) throw new CatalogIntegrityError(`${where}: ${read.problems.join('; ')}`)
    return read.manifest
}

/** Generator kinds and their required numeric/array operands, mirroring the simulator's zod schema. */
const GENERATOR_KINDS: Record<string, string[]> = {
    constant: [],
    now: [],
    enum: ['values'],
    randomWalk: ['min', 'max', 'step'],
    dailyProfile: ['min', 'max', 'peakHours'],
    // Added with the SQL transport (D14); the catalogue validators had been
    // behind the generator, which has produced both since the POC.
    sequence: [],
    jitter: ['center', 'spread'],
}

/**
 * Resolves one step into a JSON-Schema object: follows a local `$ref`
 * (`#/$defs/...`) inside the structure document, then returns the schema node.
 * Only bundle-internal refs are followed — a catalogue structure referencing a
 * foreign URN is opaque here, and the walk stops with an error.
 */
function deref(node: Record<string, unknown>, root: Record<string, unknown>, where: string): Record<string, unknown> {
    const ref = node.$ref
    if (typeof ref !== 'string') return node
    if (!ref.startsWith('#/')) {
        throw new CatalogIntegrityError(`${where}: cannot follow external $ref '${ref}'`)
    }
    let target: unknown = root
    for (const segment of ref.slice(2).split('/')) {
        if (!isRecord(target) || !(segment in target)) {
            throw new CatalogIntegrityError(`${where}: $ref '${ref}' does not resolve`)
        }
        target = target[segment]
    }
    if (!isRecord(target)) throw new CatalogIntegrityError(`${where}: $ref '${ref}' is not an object`)
    return target
}

/**
 * Validates a simulation against the SOURCE structure it claims to feed.
 *
 * The check is two-directional. Subset: every dotted field path must exist in
 * the message class (with `$ref` resolution, so `pm25.value` walks through the
 * Measurement def). Coverage: every `required` property of the message class —
 * and of every nested object the paths step into — must be produced by at
 * least one field. Subset alone would not catch a scenario that forgets the
 * timestamp; coverage alone would not catch a typo'd field name.
 */
function validateSimulation(
    simulation: BundledSimulation,
    structureModel: Record<string, unknown>,
    where: string,
): void {
    // Resolve the message class: '#' is the structure root, '#/$defs/X' a class.
    const pointer = simulation.messageClass
    if (typeof pointer !== 'string' || (pointer !== '#' && !pointer.startsWith('#/'))) {
        throw new CatalogIntegrityError(`${where}: messageClass must be '#' or a '#/...' JSON pointer`)
    }
    const messageClass =
        pointer === '#'
            ? structureModel
            : deref({ $ref: pointer }, structureModel, where)

    // Walk one dotted path through the schema, resolving $refs at every step.
    const resolvePath = (path: string): { covered: Set<string> } => {
        const covered = new Set<string>()
        let node = deref(messageClass, structureModel, where)
        let walked = ''
        for (const segment of path.split('.')) {
            walked = walked ? `${walked}.${segment}` : segment
            const properties = node.properties
            if (!isRecord(properties) || !(segment in properties)) {
                throw new CatalogIntegrityError(
                    `${where}: field '${path}' — '${walked}' is not a property of ${simulation.messageClass}`,
                )
            }
            covered.add(walked)
            node = deref(properties[segment] as Record<string, unknown>, structureModel, `${where}: ${walked}`)
        }
        return { covered }
    }

    const units = isSqlSimulation(simulation)
        ? [{ name: 'Tabelle', fields: simulation.fields }]
        : simulation.streams

    if (isSqlSimulation(simulation)) {
        const columns = Object.keys(simulation.table?.columns ?? {})
        if (columns.length === 0) {
            throw new CatalogIntegrityError(`${where}: a SQL scenario must declare its table columns`)
        }

        const key = simulation.table?.primaryKey
        if (key && !columns.includes(key)) {
            throw new CatalogIntegrityError(
                `${where}: primaryKey '${key}' is not among the declared columns`,
            )
        }
        for (const name of Object.keys(simulation.fields ?? {})) {
            if (!columns.includes(name)) {
                throw new CatalogIntegrityError(
                    `${where}: field '${name}' is not a declared column of the table`,
                )
            }
        }
    }

    for (const stream of units) {
        const covered = new Set<string>()
        for (const [path, spec] of Object.entries(stream.fields)) {
            // Generator shape first — a wrong kind would only fail at the simulator.
            const generator = spec as GeneratorSpec
            const operands = GENERATOR_KINDS[generator.kind]
            if (!operands) {
                throw new CatalogIntegrityError(
                    `${where}: stream '${stream.name}' field '${path}' has unknown generator kind '${String(generator.kind)}'`,
                )
            }
            for (const operand of operands) {
                if (!(operand in (generator as unknown as Record<string, unknown>))) {
                    throw new CatalogIntegrityError(
                        `${where}: stream '${stream.name}' field '${path}' (${generator.kind}) is missing '${operand}'`,
                    )
                }
            }
            for (const prefix of resolvePath(path).covered) covered.add(prefix)
        }

        // Required coverage, top-level and one level into every object a path
        // steps into: producing pm25.value while omitting pm25.unit ships a
        // message the structure itself declares invalid.
        const requireCovered = (node: Record<string, unknown>, prefix: string) => {
            const required = node.required
            if (!Array.isArray(required)) return
            for (const name of required) {
                const full = prefix ? `${prefix}.${String(name)}` : String(name)
                const isCovered = [...covered].some((c) => c === full || c.startsWith(`${full}.`))
                if (!isCovered) {
                    throw new CatalogIntegrityError(
                        `${where}: stream '${stream.name}' does not produce required field '${full}' of ${simulation.messageClass}`,
                    )
                }
            }
        }
        requireCovered(deref(messageClass, structureModel, where), '')
        // For every covered object one level deep, check its own requireds.
        const parents = new Set([...covered].filter((c) => !c.includes('.')))
        for (const parent of parents) {
            const classNode = deref(messageClass, structureModel, where)
            const properties = classNode.properties
            if (!isRecord(properties) || !isRecord(properties[parent])) continue
            const child = deref(properties[parent] as Record<string, unknown>, structureModel, where)
            if (isRecord(child.properties) && [...covered].some((c) => c.startsWith(`${parent}.`))) {
                requireCovered(child, parent)
            }
        }
    }
}

/** The platform's rules for a named API (NamedApiInputDTO, NamedApiAllowedSlugValidator). */
const API_SLUG = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/
const RESERVED_API_SLUGS = ['apis', 'usable-datasources', 'api', 'v1', 'admin']
const API_STANDARDS = ['OWS', 'STA', 'CUSTOM']
/** A layer name becomes a GeoServer feature-type name (LayerInputDTO). */
const LAYER_NAME = /^[A-Za-z_-][A-Za-z0-9_-]*$/
/** Style names: letters, digits, underscores and hyphens, as the platform's style endpoint takes them. */
const STYLE_NAME = /^[A-Za-z0-9_-]+$/

function optionalText(document: Record<string, unknown>, field: string, where: string, max = Infinity): void {
    const value = document[field]
    if (value === undefined) return
    if (typeof value !== 'string' || value.length > max) {
        const limit = max === Infinity ? '' : ` of at most ${max} characters`
        throw new CatalogIntegrityError(`${where}: ${field} must be text${limit}`)
    }
}

function optionalStrings(document: Record<string, unknown>, field: string, where: string): string[] {
    const value = document[field]
    if (value === undefined) return []
    if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
        throw new CatalogIntegrityError(`${where}: ${field} must be a list of strings`)
    }
    return value as string[]
}

/**
 * Checks the geo members of a use case the way the platform will: each one by the rules of its
 * endpoint, and all of them together the way a release checks a dataset. A layer is served only
 * through an OWS API, an OWS API needs a PostGIS sink, an STA API a FROST sink — a package whose
 * release is certain to fail must not reach the install button.
 */
function validateGeoMembers(bundle: UseCaseEntry['bundle'], id: string): void {
    // A dataset serves its own APIs, styles and layers from its own sinks, so each dataset is
    // checked on its own.
    for (const { key } of bundle.dataSets) {
        const own = <T extends { dataSet: string }>(members: T[] | undefined) =>
            (members ?? []).filter((member) => member.dataSet === key)
        validateGeoMembersOfDataSet(
            {
                dataSinks: own(bundle.dataSinks),
                apis: own(bundle.apis),
                styles: own(bundle.styles),
                layers: own(bundle.layers),
            },
            `${id} (dataset '${key}')`,
        )
    }
}

function validateGeoMembersOfDataSet(
    bundle: Pick<UseCaseEntry['bundle'], 'dataSinks' | 'apis' | 'styles' | 'layers'>,
    id: string,
): void {
    const apis = bundle.apis ?? []
    const styles = bundle.styles ?? []
    const layers = bundle.layers ?? []
    if (!apis.length && !styles.length && !layers.length) return

    const standards: string[] = []
    const slugs = new Set<string>()
    for (const api of apis) {
        const where = `${id}: api '${api.key}'`
        const slug = requireString(api.document, 'slug', where)
        if (slug.length > 32 || !API_SLUG.test(slug)) {
            throw new CatalogIntegrityError(
                `${where}: slug must be lowercase letters and digits with inner hyphens, at most 32 characters`,
            )
        }
        if (RESERVED_API_SLUGS.includes(slug)) {
            throw new CatalogIntegrityError(`${where}: slug '${slug}' is reserved by the platform`)
        }
        if (slugs.has(slug)) {
            throw new CatalogIntegrityError(`${where}: slug '${slug}' is used twice`)
        }
        slugs.add(slug)
        const standard = requireString(api.document, 'standard', where).toUpperCase()
        if (!API_STANDARDS.includes(standard)) {
            throw new CatalogIntegrityError(`${where}: standard must be one of ${API_STANDARDS.join(', ')}`)
        }
        standards.push(standard)
        optionalText(api.document, 'version', where, 32)
        optionalText(api.document, 'description', where, 150)
    }
    if (standards.filter((standard) => standard === 'OWS').length > 1) {
        throw new CatalogIntegrityError(`${id}: a dataset serves at most one OWS api`)
    }
    const sinkKinds = bundle.dataSinks.map((sink) => String(sink.document.connectionType).toLowerCase())
    if (standards.includes('OWS') && !sinkKinds.includes('postgis')) {
        throw new CatalogIntegrityError(`${id}: an OWS api needs a bundled PostGIS data sink to serve`)
    }
    if (standards.includes('STA') && !sinkKinds.includes('frost')) {
        throw new CatalogIntegrityError(`${id}: an STA api needs a bundled FROST data sink to serve`)
    }

    const styleNames = new Set<string>()
    for (const style of styles) {
        const where = `${id}: style '${style.key}'`
        const { name } = style
        if (!STYLE_NAME.test(name)) {
            throw new CatalogIntegrityError(`${where}: name may contain only letters, digits, underscores and hyphens`)
        }
        if (styleNames.has(name)) {
            throw new CatalogIntegrityError(`${where}: name '${name}' is used twice`)
        }
        styleNames.add(name)
        requireString(style.document, 'sldContent', where)
    }

    if (layers.length && !standards.includes('OWS')) {
        throw new CatalogIntegrityError(`${id}: layers need an OWS api that serves them`)
    }
    const layerNames = new Set<string>()
    for (const layer of layers) {
        const where = `${id}: layer '${layer.key}'`
        const { name } = layer
        if (!LAYER_NAME.test(name)) {
            throw new CatalogIntegrityError(
                `${where}: name may contain only letters, digits, underscores and hyphens and must not start with a digit`,
            )
        }
        if (layerNames.has(name)) {
            throw new CatalogIntegrityError(`${where}: name '${name}' is used twice`)
        }
        layerNames.add(name)
        for (const field of ['title', 'geometryColumnRef', 'crs']) optionalText(layer.document, field, where)
        optionalText(layer.document, 'cqlFilter', where, 500)
        optionalStrings(layer.document, 'attribute', where)
        optionalStrings(layer.document, 'keywords', where)
        for (const field of ['nativeBoundingBox', 'latLonBoundingBox']) {
            if (layer.document[field] !== undefined && !isRecord(layer.document[field])) {
                throw new CatalogIntegrityError(`${where}: ${field} must be an object`)
            }
        }
        if ((layer.document.nativeBoundingBox === undefined) !== (layer.document.latLonBoundingBox === undefined)) {
            throw new CatalogIntegrityError(
                `${where}: nativeBoundingBox and latLonBoundingBox must be set together or both be left out`,
            )
        }
    }
}

/**
 * The same check for a scenario that is not bundled yet: why the install would
 * refuse it against this structure, or undefined when it would not. The export
 * uses it to pick the message class and to refuse what no install accepts. The
 * caller knows which source the scenario feeds, and names it.
 */
export function simulationProblem(simulation: BundledSimulation, structureModel: Record<string, unknown>): string | undefined {
    try {
        validateSimulation(simulation, structureModel, 'Demo-Daten')
        return undefined
    } catch (error) {
        if (error instanceof CatalogIntegrityError) return error.message
        throw error
    }
}

/** Reader for one member file; the two sources differ only in this function. */
export type MemberReader = (file: string) => Record<string, unknown>

export function assembleCatalogEntry(value: unknown, readMember: MemberReader): CatalogEntry {
    const manifest = parsePackageManifest(value, isRecord(value) && typeof value.id === 'string' ? value.id : 'package')
    const read = (member: PackageMember): Record<string, unknown> => {
        const file = fileOf(member)
        const document = readMember(file)
        if (!isRecord(document)) {
            throw new CatalogIntegrityError(`${manifest.id}: member '${file}' is not a JSON object`)
        }
        for (const field of FIELDS_OF_THE_MANIFEST[member.kind] ?? []) {
            if (field in document) {
                throw new CatalogIntegrityError(
                    `${manifest.id}: ${member.kind} '${member.key}' states '${field}' in its file, which belongs in the manifest or is derived`,
                )
            }
        }
        return document
    }

    if (manifest.type === 'datastructure') {
        const [member] = membersOf(manifest, 'datastructure')
        const artifact = read(member)
        // Identity crosscheck: for a datastructure entry the catalogue id IS
        // the artifact's CORE URN — a file whose $id says otherwise is the
        // wrong file, however it got there.
        if (artifact.$id !== manifest.id) {
            throw new CatalogIntegrityError(
                `${manifest.id}: artifact $id '${String(artifact.$id)}' does not match the entry id`,
            )
        }
        return { manifest, artifact, ...(member.description !== undefined ? { description: member.description } : {}) }
    }
    return { manifest, bundle: assembleBundle(manifest, read) }
}

function assembleBundle(
    manifest: UseCaseManifest,
    read: (member: PackageMember) => Record<string, unknown>,
): UseCaseEntry['bundle'] {
    const at = (member: PackageMember) => `${manifest.id}: ${member.kind} '${member.key}'`

    // A structure's name and identity live in the schema itself: structures
    // refer to each other by $id, so the file has to state it.
    const structureUrns = new Map<string, string>() // key → $id
    const dataStructures = membersOf(manifest, 'datastructure').map((member) => {
        const model = read(member)
        const urn = requireString(model, '$id', at(member))
        if (!isCoreUrn(urn)) {
            throw new CatalogIntegrityError(`${at(member)}: $id '${urn}' is not a CORE URN`)
        }
        for (const [key, other] of structureUrns) {
            if (logicalUrn(other) === logicalUrn(urn)) {
                throw new CatalogIntegrityError(`${at(member)}: datastructure '${key}' has the same $id '${urn}'`)
            }
        }
        structureUrns.set(member.key, urn)
        return {
            key: member.key,
            urn,
            name: requireString(model, 'title', at(member)),
            description: member.description,
            model,
        }
    })

    /**
     * The identity of the member a reference names. A source or a structure serves every dataset
     * of the package; what lives in a dataset is only known inside it.
     */
    const refer = (from: PackageMember, field: string, key: unknown, kind: MemberKind): string => {
        const target = manifest.members.find((member) => member.kind === kind && member.key === key)
        if (!target) {
            throw new CatalogIntegrityError(`${at(from)}: ${field} '${String(key)}' names no ${kind} of the package`)
        }
        if ('dataSet' in target && 'dataSet' in from && target.dataSet !== from.dataSet) {
            throw new CatalogIntegrityError(
                `${at(from)}: ${field} '${target.key}' names a ${kind} of another dataset, '${target.dataSet}'`,
            )
        }
        if (kind === 'datastructure') return structureUrns.get(target.key) as string
        return memberUrn(manifest, kind, target.key)
    }
    const header = (member: { kind: MemberKind; key: string; name: string; description?: string }): BundledMember => ({
        key: member.key,
        urn: memberUrn(manifest, member.kind, member.key),
        name: member.name,
        ...(member.description !== undefined ? { description: member.description } : {}),
    })
    const contentOf = <T>(member: PackageMember, reader: (value: unknown) => { content: T } | { problems: string[] }): T => {
        const result = reader(read(member))
        if ('problems' in result) throw new CatalogIntegrityError(`${at(member)}: ${result.problems.join('; ')}`)
        return result.content
    }
    /** A source and each of its API calls may name a structure. */
    const withStructure = <T extends { element?: unknown }>(from: PackageMember, part: T) =>
        part.element === undefined ? part : { ...part, element: refer(from, 'element', part.element, 'datastructure') }

    const apiCallKeys = new Map<string, string[]>() // key of a source → keys of its API calls
    const dataSources = membersOf(manifest, 'datasource').map((member) => {
        const { apiCalls, ...connector } = contentOf(member, readDataSourceContent)
        requireString(connector, 'connectionType', at(member))
        apiCallKeys.set(member.key, (apiCalls ?? []).map((call) => call.key))
        const document = {
            ...withStructure(member, connector),
            ...(apiCalls ? { apiCalls: apiCalls.map((call) => withStructure(member, call)) } : {}),
        }
        return { ...header(member), document, parameters: member.parameters }
    })
    /** An API call is named by its key inside the source that `sourceRef` names next to it. */
    const requireApiCall = (from: PackageMember, { sourceRef, apiCallRef }: Record<string, unknown>): void => {
        if (!apiCallKeys.get(String(sourceRef))?.some((key) => key === apiCallRef)) {
            throw new CatalogIntegrityError(
                `${at(from)}: apiCallRef '${String(apiCallRef)}' names no API call of datasource '${String(sourceRef)}'`,
            )
        }
    }

    const storages = new Map<string, DataSinkContent>() // key → content
    const dataSinks = membersOf(manifest, 'datasink').map((member) => {
        const content = contentOf(member, readDataSinkContent)
        // The platform keeps one storage of a type per dataset and refuses a package with a second one.
        const twin = membersOf(manifest, 'datasink').find(
            (other) => other.dataSet === member.dataSet && storages.get(other.key)?.connectionType === content.connectionType,
        )
        if (twin) {
            throw new CatalogIntegrityError(
                `${at(member)}: dataset '${member.dataSet}' has a ${content.connectionType} datasink already, '${twin.key}'`,
            )
        }
        storages.set(member.key, content)
        const document =
            content.connectionType === 'postgis'
                ? {
                      ...content,
                      tables: content.tables.map((table) => ({
                          ...table,
                          element: refer(member, 'element', table.element, 'datastructure'),
                      })),
                  }
                : content
        return { ...header(member), dataSet: member.dataSet, document }
    })
    /** A table is named by its key inside the storage that `sinkRef` names next to it. */
    const requireTable = (from: PackageMember, { sinkRef, tableRef }: Record<string, unknown>): void => {
        const storage = storages.get(String(sinkRef))
        const tables = storage?.connectionType === 'postgis' ? storage.tables : []
        if (!tables.some((table) => table.key === tableRef)) {
            throw new CatalogIntegrityError(
                `${at(from)}: tableRef '${String(tableRef)}' names no table of datasink '${String(sinkRef)}'`,
            )
        }
    }
    /** The platform reads the description of an API and a layer from their content only. */
    const describedContent = (member: PackageMember & { description?: string }): Record<string, unknown> => ({
        ...read(member),
        ...(member.description !== undefined ? { description: member.description } : {}),
    })

    const bundle: UseCaseEntry['bundle'] = {
        dataSets: manifest.dataSets.map((dataSet) => ({ ...dataSet, urn: memberUrn(manifest, 'dataset', dataSet.key) })),
        dataStructures,
        dataSources,
        mappings: membersOf(manifest, 'mapping').map((member) => {
            const document = read(member)
            if (!isRecord(document.fields)) {
                throw new CatalogIntegrityError(`${at(member)}: field 'fields' is missing or not an object`)
            }
            return {
                ...header(member),
                dataSet: member.dataSet,
                document: {
                    ...document,
                    source: refer(member, 'source', document.source, 'datastructure'),
                    target: refer(member, 'target', document.target, 'datastructure'),
                },
            }
        }),
        dataSinks,
        pipelines: membersOf(manifest, 'pipeline').map((member) => {
            const model = read(member)
            if (!Array.isArray(model.nodes)) throw new CatalogIntegrityError(`${at(member)}: field 'nodes' is not a list`)
            const nodes = model.nodes.map((node: unknown) => {
                if (!isRecord(node)) return node
                const resolved = { ...node }
                for (const [field, kind] of NODE_REFERENCES) {
                    if (node[field]) resolved[field] = refer(member, field, node[field], kind)
                }
                if (node.apiCallRef !== undefined) requireApiCall(member, node)
                if (node.tableRef !== undefined) requireTable(member, node)
                return resolved
            })
            return { ...header(member), dataSet: member.dataSet, model: { ...model, nodes } }
        }),
        simulations: [],
        dashboards: membersOf(manifest, 'dashboard').map((member) => ({
            key: member.key,
            dataSet: member.dataSet,
            content: read(member),
        })),
        apis: membersOf(manifest, 'api').map((member) => ({
            ...header(member),
            dataSet: member.dataSet,
            document: describedContent(member),
        })),
        styles: membersOf(manifest, 'style').map((member) => ({
            ...header(member),
            dataSet: member.dataSet,
            document: read(member),
        })),
        layers: membersOf(manifest, 'layer').map((member) => {
            const document = describedContent(member)
            const styles = optionalStrings(document, 'alternativeStyleRefs', at(member))
            const sinkRef = refer(member, 'sinkRef', document.sinkRef, 'datasink')
            if (document.tableRef === undefined) {
                throw new CatalogIntegrityError(`${at(member)} names no table, its tableRef is missing`)
            }
            requireTable(member, document)
            return {
                ...header(member),
                dataSet: member.dataSet,
                document: {
                    ...document,
                    sinkRef,
                    ...(document.defaultStyleRef !== undefined
                        ? { defaultStyleRef: refer(member, 'defaultStyleRef', document.defaultStyleRef, 'style') }
                        : {}),
                    ...(styles.length
                        ? { alternativeStyleRefs: styles.map((key) => refer(member, 'alternativeStyleRefs', key, 'style')) }
                        : {}),
                },
            }
        }),
    }
    validateGeoMembers(bundle, manifest.id)

    // Simulations resolve against the datasources and structures above, so they
    // are assembled after the rest of the bundle exists.
    bundle.simulations = membersOf(manifest, 'simulation').map((member) => {
        const where = at(member)
        const document = read(member)
        requireString(document, 'sourceRef', where)
        requireString(document, 'messageClass', where)
        if (document.transport === 'sql') {
            // A SQL scenario describes a table, not a topic and streams.
            if (!isRecord(document.table)) {
                throw new CatalogIntegrityError(`${where} needs a 'table' with columns`)
            }
            if (!isRecord(document.fields) || Object.keys(document.fields).length === 0) {
                throw new CatalogIntegrityError(`${where} needs a non-empty fields object`)
            }
            if (typeof document.maxRows !== 'number') {
                throw new CatalogIntegrityError(
                    `${where} needs maxRows — every pipeline run re-reads the whole table`,
                )
            }
            requireOptionalLabel(document.label, where)
        } else {
            requireString(document, 'topicBase', where)
            if (!Array.isArray(document.streams) || document.streams.length === 0) {
                throw new CatalogIntegrityError(`${where} needs a non-empty streams array`)
            }
            for (const stream of document.streams) {
                if (isRecord(stream)) requireOptionalLabel(stream.label, `${where}, stream '${String(stream.name)}'`)
            }
        }
        const simulation = document as unknown as BundledSimulation

        // The scenario feeds a bundled datasource, and its messages instantiate
        // the structure that datasource names as its element.
        const source = bundle.dataSources.find((candidate) => candidate.key === simulation.sourceRef)
        if (!source) {
            throw new CatalogIntegrityError(`${where}: sourceRef '${simulation.sourceRef}' names no datasource of the package`)
        }
        const structure = dataStructures.find((candidate) => candidate.urn === source.document.element)
        if (!structure) {
            throw new CatalogIntegrityError(`${where}: datasource '${source.key}' names no structure as its element`)
        }
        // topicBase must agree with the datasource's subscription — exactly,
        // or as its one-level-wildcard prefix. Field paths were validated from
        // day one while the topic was not, and the gap shipped a scenario that
        // published one level below an exact subscription: running streams,
        // zero rows, no error anywhere.
        if (isSqlSimulation(simulation)) {
            if (source.document.connectionType !== 'sql') {
                throw new CatalogIntegrityError(
                    `${where}: a SQL scenario needs a SQL datasource, but '${source.key}' is '${String(source.document.connectionType)}'`,
                )
            }
            if (typeof source.document.table !== 'string' || !source.document.table) {
                throw new CatalogIntegrityError(`${where}: datasource '${source.key}' names no table to fill`)
            }
        } else {
            const topics = source.document.topics
            const subscription = Array.isArray(topics) && typeof topics[0] === 'string' ? topics[0] : undefined
            if (!subscription) {
                throw new CatalogIntegrityError(
                    `${where}: datasource '${source.key}' declares no MQTT topics to publish into`,
                )
            }
            if (
                subscription !== simulation.topicBase &&
                subscription !== `${simulation.topicBase}/+` &&
                subscription !== `${simulation.topicBase}/#`
            ) {
                throw new CatalogIntegrityError(
                    `${where}: topicBase '${simulation.topicBase}' does not match the datasource subscription '${subscription}'`,
                )
            }
        }
        validateSimulation(simulation, structure.model, where)
        return simulation
    })

    return bundle
}
