/**
 * Whether a package is fit to be shared, so an export can refuse to open a
 * merge request for one that the repository's CI or an install would reject.
 *
 * Two sources of rules, and no third copy of either: the manifest schema
 * (lib/catalog/package-manifest) and the install's own assembly
 * (lib/catalog/assemble) say what a package is. Here is only what they do not
 * know: the files as such, and the content a platform refuses at install or
 * release. `ci/validate-bundle.py`, which every package ships, mirrors all of
 * it for the package repositories, which have no Node.
 */

import { assembleCatalogEntry, CatalogIntegrityError } from '@/lib/catalog/assemble'
import { fileOf, membersOf, readPackageManifest, type PackageManifest, type PackageMember } from '@/lib/catalog/package-manifest'
import { logicalUrn } from '@/lib/export/urn'

const CORE = 'core-ir'
const MANIFEST = `${CORE}/manifest.json`

/**
 * The structures the platform publishes for its FROST ports, by port. A package cannot name one:
 * an install binds a reference only to a member of the package. A package bundles a copy of the
 * one it needs instead. Exact logical URNs, as the script lists them.
 */
const FROST_PORT_STRUCTURES: Record<string, string> = {
    Things: 'urn:core:platform:civitas:datastructure:frost:09846bf2-00d1-8ef2-bede-0e5936586b89',
    Observations: 'urn:core:platform:civitas:datastructure:frost:59fe166d-a32b-8cc8-87f1-73a72615f3e8',
    Datastream: 'urn:core:platform:civitas:datastructure:frost:e5f8dfd5-3482-83f6-acfb-a9b26efbd6a7',
    ThingTree: 'urn:core:platform:civitas:datastructure:frost:d1f142c1-f55e-808b-a287-8a25201fa2d4',
}
const FROST_PORTS = Object.keys(FROST_PORT_STRUCTURES)
const PLATFORM_FROST_STRUCTURES = new Set<unknown>(Object.values(FROST_PORT_STRUCTURES))

/** Where in its storage a node writes: the fields that say it, and which of them a type of storage takes. */
const SINK_NODE_FIELDS = ['tableRef', 'tableId', 'port', 'element', 'entityTypeId']
const FIELDS_OF_STORAGE = new Map<unknown, string[]>([
    ['postgis', ['tableRef']],
    ['frost', ['port', 'element']],
])

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

/** Every '#/$defs/...' $ref inside a node, in document order. */
function classRefs(node: unknown): string[] {
    if (Array.isArray(node)) return node.flatMap(classRefs)
    if (!isRecord(node)) return []
    const own = typeof node.$ref === 'string' && node.$ref.startsWith('#/$defs/') ? [node.$ref] : []
    return [...own, ...Object.values(node).flatMap(classRefs)]
}

/** Every URN inside a node. An `$id` says what the node is and refers to nothing; the styles only place the diagram. */
function urnsIn(node: unknown): string[] {
    if (typeof node === 'string') return node.startsWith('urn:') ? [node] : []
    if (Array.isArray(node)) return node.flatMap(urnsIn)
    if (!isRecord(node)) return []
    return Object.entries(node).flatMap(([name, value]) =>
        name === 'x-ui-styles' || (name === '$id' && typeof value === 'string') ? [] : urnsIn(value),
    )
}

/** The identities of a structure: its own, and those of its classes. */
function identitiesOf(model: Record<string, unknown> | undefined): string[] {
    const classes = isRecord(model?.$defs) ? Object.values(model.$defs) : []
    return [model, ...classes].flatMap((node) => (isRecord(node) && typeof node.$id === 'string' ? [logicalUrn(node.$id)] : []))
}

/** `files` is keyed by path relative to the package directory (`core-ir/manifest.json`, …). */
export function checkPackage(files: Record<string, string>): string[] {
    const errors: string[] = []
    const documents = new Map<string, Record<string, unknown>>() // file name → content
    const load = (path: string): Record<string, unknown> | undefined => {
        try {
            const value: unknown = JSON.parse(files[path])
            if (isRecord(value)) return value
            errors.push(`${path}: not a JSON object`)
        } catch (error) {
            errors.push(`${path}: invalid JSON (${String(error)})`)
        }
        return undefined
    }

    if (files[MANIFEST] === undefined) return [`${MANIFEST} is missing`]
    const document = load(MANIFEST)
    if (!document) return errors
    // Without a valid manifest nobody knows which members there are, so its problems stand alone.
    const read = readPackageManifest(document)
    if ('problems' in read) return read.problems.map((problem) => `manifest.json: ${problem}`)
    const { manifest } = read

    const expected = new Set(manifest.members.map(fileOf))
    for (const name of expected) {
        const path = `${CORE}/${name}`
        const content = files[path] === undefined ? undefined : load(path)
        if (files[path] === undefined) errors.push(`${path} is missing, but the manifest has its member`)
        else if (content) documents.set(name, content)
    }
    for (const path of Object.keys(files).sort()) {
        if (!path.startsWith(`${CORE}/`) || !path.endsWith('.json') || path === MANIFEST) continue
        if (!expected.has(path.slice(CORE.length + 1))) errors.push(`${path} belongs to no member of the manifest`)
    }

    errors.push(...platformProblems(manifest, (member) => documents.get(fileOf(member))))
    if (errors.length) return errors

    try {
        assembleCatalogEntry(document, (file) => documents.get(file) as Record<string, unknown>)
    } catch (error) {
        if (!(error instanceof CatalogIntegrityError)) throw error
        // The assembly checks the whole package; only a scenario's error is the demo data's.
        errors.push(
            /: simulation '/.test(error.message)
                ? `Die Installation würde die Demo-Daten ablehnen (abwählen hilft): ${error.message}`
                : `Die Installation würde das Paket ablehnen: ${error.message}`,
        )
    }
    return errors
}

/** Content that is well-formed, but that a platform refuses at install or release. */
function platformProblems(
    manifest: PackageManifest,
    contentOf: (member: PackageMember) => Record<string, unknown> | undefined,
): string[] {
    const problems: string[] = []
    const at = (member: PackageMember) => `${CORE}/${fileOf(member)}`

    const structures = membersOf(manifest, 'datastructure')
    const identities = new Set(structures.flatMap((member) => identitiesOf(contentOf(member))))
    for (const member of structures) {
        // The classes of a structure may refer to each other, but only to classes it has.
        const model = contentOf(member)
        const defs = model?.$defs
        for (const ref of new Set(classRefs(model))) {
            if (!isRecord(defs) || !(ref.split('/')[2] in defs)) problems.push(`${at(member)}: '${ref}' names no class of the structure`)
        }
        // The copy of a structure gets an identity of its own, and an install refuses a package
        // in which this reference would go on naming the original.
        for (const ref of new Set(urnsIn(model))) {
            if (!identities.has(logicalUrn(ref.split('#')[0]))) continue
            problems.push(`${at(member)}: '${ref}' names a structure of the package, but an install binds no reference inside a structure`)
        }
    }

    for (const member of membersOf(manifest, 'datasource')) {
        const apiCalls = contentOf(member)?.apiCalls
        for (const [index, call] of (Array.isArray(apiCalls) ? apiCalls : []).entries()) {
            if (!isRecord(call) || !call.dataStructureVersionId) continue
            problems.push(`${at(member)}: apiCalls[${index}] names a structure version by its id on one instance; take its dataStructureVersionId out`)
        }
    }

    const platformStructure = (member: PackageMember, field: string, ref: unknown) => {
        if (!PLATFORM_FROST_STRUCTURES.has(ref)) return
        problems.push(`${at(member)}: ${field} '${String(ref)}' is a platform FROST structure; bundle a copy of it`)
    }
    for (const member of membersOf(manifest, 'mapping')) {
        for (const side of ['source', 'target']) platformStructure(member, side, contentOf(member)?.[side])
    }

    for (const member of membersOf(manifest, 'datasink')) {
        const tables = contentOf(member)?.tables
        for (const table of Array.isArray(tables) ? tables : []) platformStructure(member, 'element', isRecord(table) && table.element)
    }

    const contentOfKey = (kind: 'datasink' | 'mapping', key: unknown) => {
        const member = membersOf(manifest, kind).find((candidate) => candidate.key === key)
        return member && contentOf(member)
    }
    for (const member of membersOf(manifest, 'pipeline')) {
        const graph = contentOf(member)?.nodes
        const nodes = Array.isArray(graph) ? graph.filter(isRecord) : []
        // Pipelines are linear, and the script reads "last" in node order, so this does too.
        const lastMapping = nodes.filter((node) => node.kind === 'mapping').at(-1)?.mappingRef
        const target = contentOfKey('mapping', lastMapping)?.target
        for (const node of nodes) {
            const report = (problem: string) =>
                problems.push(`${at(member)}: ${String(node.kind)} node '${String(node.label || node.id)}' ${problem}`)
            // The portal saves a source node without the reference when the data source had no stored
            // connection at the time. Installed like that, the pipeline would have nothing to read.
            if (node.kind === 'source' && !node.sourceRef) report('names no data source, its sourceRef is missing')
            if (node.kind !== 'sink') continue
            if (!node.sinkRef) report('names no data sink, its sinkRef is missing')
            platformStructure(member, 'element', node.element)

            const type = contentOfKey('datasink', node.sinkRef)?.connectionType
            const fields = FIELDS_OF_STORAGE.get(type)
            // An unknown sink, or one of another type, is for the assembly to report.
            if (!fields) continue
            const extra = SINK_NODE_FIELDS.filter((field) => node[field] && !fields.includes(field))
            if (extra.length) report(`states ${extra.join(', ')}, which a ${String(type)} data sink does not take`)
            // A dataset does not release with a node that leaves open where it writes.
            if (type === 'postgis' && !node.tableRef) report('names no table, its tableRef is missing')
            if (type !== 'frost') continue
            if (typeof node.port !== 'string' || !FROST_PORTS.includes(node.port)) {
                report(`needs a port for FROST, one of ${FROST_PORTS.join(', ')}`)
            }
            // A mapped flow takes its match keys from the element, so it must be what the last mapping writes.
            if (target && node.element !== target) {
                report(`must name the last mapping's target '${String(target)}' as its element, or the release cannot find the match keys`)
            }
        }
    }
    return problems
}
