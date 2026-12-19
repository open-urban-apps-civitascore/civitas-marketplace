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

const CORE = 'core-ir'
const MANIFEST = `${CORE}/manifest.json`

/**
 * The structures the platform publishes for its FROST sink ports, by port. A
 * package cannot reference them yet: the portal creates a sink only for an
 * element in its own structure list, where these are missing, and refuses the
 * install with "Referenced DataStructure is not available". A package bundles a
 * copy of the one it needs instead. Exact logical URNs, as the script lists them.
 */
const FROST_PORT_STRUCTURES: Record<string, string> = {
    Things: 'urn:core:platform:civitas:datastructure:frost:Things:4eg5hgeyxv',
    Observations: 'urn:core:platform:civitas:datastructure:frost:Observations:4sntm03fzg',
    ThingTree: 'urn:core:platform:civitas:datastructure:frost:ThingTree:r32e0hmgn1',
}
const FROST_PORTS = Object.keys(FROST_PORT_STRUCTURES)
const PLATFORM_FROST_STRUCTURES = new Set<unknown>(Object.values(FROST_PORT_STRUCTURES))
/** A FROST sink's content: the only two settings the platform accepts, and what says that it is one. */
const FROST_SINK_FIELDS = new Set(['$schema', 'connectionType', 'port', 'element'])

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

/** Every '#/...' $ref inside a node, in document order. */
function localRefs(node: unknown): string[] {
    if (Array.isArray(node)) return node.flatMap(localRefs)
    if (!isRecord(node)) return []
    const own = typeof node.$ref === 'string' && node.$ref.startsWith('#/') ? [node.$ref] : []
    return [...own, ...Object.values(node).flatMap(localRefs)]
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

    for (const member of membersOf(manifest, 'datastructure')) {
        // The install gives every $defs member its own $id, and a '#/...' reference
        // resolves against the nearest $id: inside a member it then searches only
        // that member, and the portal refuses the import with "Invalid JSON Schema".
        // That is a limitation of our install, not of the platform: the portal's
        // own import accepts such a structure, so an instance can hold one. It is
        // an error and not a warning because the script the package ships fails it
        // too, and a merge request the repository's CI rejects helps no one.
        const defs = contentOf(member)?.$defs
        for (const [name, definition] of isRecord(defs) ? Object.entries(defs) : []) {
            for (const ref of localRefs(definition)) {
                problems.push(
                    `${at(member)}: $defs member '${name}' refers to '${ref}'; the install gives every member ` +
                        `its own $id, so this no longer resolves (a limitation of the install, not of the ` +
                        `platform). Write the definition out inside '${name}'`,
                )
            }
        }
    }

    const platformStructure = (member: PackageMember, field: string, ref: unknown) => {
        if (!PLATFORM_FROST_STRUCTURES.has(ref)) return
        problems.push(`${at(member)}: ${field} '${String(ref)}' is a platform FROST structure; bundle a copy of it`)
    }
    for (const member of membersOf(manifest, 'mapping')) {
        for (const side of ['source', 'target']) platformStructure(member, side, contentOf(member)?.[side])
    }

    const frostSinks = membersOf(manifest, 'datasink').filter((member) => contentOf(member)?.connectionType === 'frost')
    for (const member of frostSinks) {
        const content = contentOf(member) as Record<string, unknown>
        platformStructure(member, 'element', content.element)
        // A dataset does not release with a FROST sink that has no port.
        if (typeof content.port !== 'string' || !FROST_PORTS.includes(content.port)) {
            problems.push(`${at(member)}: a FROST sink needs a port, one of ${FROST_PORTS.join(', ')}`)
        }
        // The platform refuses any other setting on a FROST sink at install.
        const extra = Object.keys(content).filter((field) => !FROST_SINK_FIELDS.has(field))
        if (extra.length) {
            problems.push(`${at(member)}: a FROST sink takes only a port and an element, not ${extra.sort().join(', ')}`)
        }
    }

    // A mapped FROST flow takes its match keys from the sink's element, so it
    // must be the structure the last mapping writes. Pipelines are linear, and
    // the script reads "last" in node order, so this does too.
    for (const member of membersOf(manifest, 'pipeline')) {
        const graph = contentOf(member)?.nodes
        const nodes = Array.isArray(graph) ? graph.filter(isRecord) : []
        const sinkRef = nodes.find((node) => node.kind === 'sink')?.sinkRef
        const mappingRef = nodes.filter((node) => node.kind === 'mapping').at(-1)?.mappingRef
        const sink = frostSinks.find((candidate) => candidate.key === sinkRef)
        const mapping = membersOf(manifest, 'mapping').find((candidate) => candidate.key === mappingRef)
        if (!sink || !mapping) continue
        const target = contentOf(mapping)?.target
        if (target && contentOf(sink)?.element !== target) {
            problems.push(
                `${at(member)}: FROST sink '${sink.key}' must name the last mapping's target ` +
                    `'${String(target)}' as its element, or the release cannot find the match keys`,
            )
        }
    }
    return problems
}
