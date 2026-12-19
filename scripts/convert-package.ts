import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { assembleCatalogEntry } from '@/lib/catalog/assemble'
import { fileOf, NODE_REFERENCES, PACKAGE_FORMAT_VERSION, type MemberKind } from '@/lib/catalog/package-manifest'
import { checkPackage } from '@/lib/export/package-check'
import { logicalUrn, parseCoreUrn } from '@/lib/export/urn'
import { VALIDATE_BUNDLE_SCRIPT } from '@/lib/export/validate-bundle-script'

/**
 * Converts packages of the format without a `formatVersion` to format 4
 * (lib/catalog/package-manifest): members become one list, names and descriptions move into the
 * manifest, references become keys, and the identities that are derived now are dropped.
 *
 *   pnpm package:convert <package dir> [<package dir> ...]
 *
 * A package dir holds core-ir/manifest.json, or manifest.json itself. The result is checked with
 * the assembly of an install before anything is written, and the files are written in place, so
 * the package's git diff shows what changed. A package that already has format 4 is left alone.
 * Where the package carries its validator (ci/validate-bundle.py), it gets the current one.
 */

type Json = Record<string, unknown>

/** The old manifest's lists, in the order the new one names the members. */
const KINDS: [list: string, kind: MemberKind][] = [
    ['dataStructures', 'datastructure'],
    ['dataSources', 'datasource'],
    ['mappings', 'mapping'],
    ['dataSinks', 'datasink'],
    ['pipelines', 'pipeline'],
    ['apis', 'api'],
    ['styles', 'style'],
    ['layers', 'layer'],
    ['simulations', 'simulation'],
    ['dashboards', 'dashboard'],
]

const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

/** A copy of the fields that are set, without the named ones. */
function without(document: Json, ...fields: string[]): Json {
    return Object.fromEntries(Object.entries(document).filter(([field]) => !fields.includes(field)))
}

const LINE_MAX = 110

function inline(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(inline).join(', ')}]`
    if (!isRecord(value)) return JSON.stringify(value)
    const fields = Object.entries(value).map(([field, item]) => `${JSON.stringify(field)}: ${inline(item)}`)
    return fields.length ? `{ ${fields.join(', ')} }` : '{}'
}

/** JSON the way the packages are written by hand: a short list or object without children stays on one line. */
function format(value: unknown, indent = ''): string {
    if (!Array.isArray(value) && !isRecord(value)) return JSON.stringify(value)
    const inner = `${indent}  `
    const child = (item: unknown, label: string) => {
        const children = Array.isArray(item) || isRecord(item) ? Object.values(item) : []
        const line = `${inner}${label}${inline(item)}`
        const fits = line.length <= LINE_MAX && children.every((entry) => typeof entry !== 'object' || entry === null)
        return fits ? line : `${inner}${label}${format(item, inner)}`
    }
    const lines = Array.isArray(value)
        ? value.map((item) => child(item, ''))
        : Object.entries(value).map(([field, item]) => child(item, `${JSON.stringify(field)}: `))
    const [open, close] = Array.isArray(value) ? ['[', ']'] : ['{', '}']
    return lines.length ? `${open}\n${lines.join(',\n')}\n${indent}${close}` : `${open}${close}`
}

interface OldMember {
    kind: MemberKind
    key: string
    /** What the old manifest said about the member besides its file. */
    entry: Json
    document: Json
}

/** The names a member was referred to by in the old format. */
function oldNames({ kind, document }: OldMember): unknown[] {
    switch (kind) {
        case 'datastructure':
            return [document.$id]
        case 'datasource':
        case 'datasink':
            return [document.title, document.id]
        case 'mapping':
            return [document.name, document.mappingUrn]
        case 'style':
            return [document.name]
        default:
            return []
    }
}

function convert(manifest: Json, read: (file: string) => Json): { manifest: Json; contents: Map<string, Json> } {
    const lists = isRecord(manifest.members) ? manifest.members : {}
    const old = KINDS.flatMap(([list, kind]) =>
        ((lists[list] as Json[] | undefined) ?? []).map((entry): OldMember => {
            const file = String(entry.file)
            if (!file.endsWith(`.${kind}.json`)) throw new Error(`${file} is not named <key>.${kind}.json`)
            const others = Object.keys(without(entry, 'file', 'dataSet', 'parameters', 'tool'))
            if (others.length) throw new Error(`${file}: the manifest says ${others.join(', ')}, which format 4 has no place for`)
            return { kind, key: file.slice(0, -`.${kind}.json`.length), entry: without(entry, 'file', 'tool'), document: read(file) }
        }),
    )

    const keyOf = (kind: MemberKind, ref: unknown, where: string): string => {
        const same = (name: unknown) => typeof name === 'string' && typeof ref === 'string' && logicalUrn(name) === logicalUrn(ref)
        const found = old.filter((member) => member.kind === kind && oldNames(member).some(same))
        if (found.length !== 1) throw new Error(`${where}: '${String(ref)}' names ${found.length} members of kind ${kind}`)
        return found[0].key
    }

    const contents = new Map<string, Json>()
    const members = old.map(({ kind, key, entry, document }) => {
        const where = fileOf({ kind, key })
        const refer = (from: Json, field: string, target: MemberKind): Json =>
            from[field] === undefined ? {} : { [field]: keyOf(target, from[field], where) }
        const named = (name: unknown, description: unknown): Json => ({
            kind,
            key,
            name,
            ...(typeof description === 'string' ? { description } : {}),
            ...entry,
        })

        switch (kind) {
            case 'datasource':
            case 'datasink': {
                // The client id is the platform's to give: two installs with one id push each other off the broker.
                const fields = without(document, '$schema', 'id', 'title', 'description', 'client_id')
                contents.set(where, { ...fields, ...refer(fields, 'element', 'datastructure') })
                return named(document.title, document.description)
            }
            case 'mapping': {
                const inner = isRecord(document.document) ? document.document : {}
                const fields = without(inner, '$schema', '$id', 'id', 'title', 'description')
                contents.set(where, {
                    ...fields,
                    ...refer(fields, 'source', 'datastructure'),
                    ...refer(fields, 'target', 'datastructure'),
                })
                return named(document.name, document.description ?? inner.description)
            }
            case 'pipeline': {
                const model = without(isRecord(document.model) ? document.model : {}, 'id')
                const nodes = (Array.isArray(model.nodes) ? model.nodes : []).map((node: unknown) => {
                    if (!isRecord(node)) return node
                    const references = NODE_REFERENCES.map(([field, target]) => refer(node, field, target))
                    return Object.assign({ ...node }, ...references) as Json
                })
                contents.set(where, { ...model, nodes })
                return named(document.name, document.description)
            }
            case 'api':
                contents.set(where, without(document, 'name', 'description'))
                return named(document.name, document.description)
            case 'style':
                contents.set(where, without(document, 'name'))
                return named(document.name, undefined)
            case 'layer': {
                const styles = document.alternativeStyleRefs
                contents.set(where, {
                    ...without(document, 'layerName', 'description'),
                    ...refer(document, 'sinkRef', 'datasink'),
                    ...refer(document, 'defaultStyleRef', 'style'),
                    ...(Array.isArray(styles) ? { alternativeStyleRefs: styles.map((ref) => keyOf('style', ref, where)) } : {}),
                })
                return named(document.layerName, document.description)
            }
            case 'simulation':
                contents.set(where, { ...document, ...refer(document, 'sourceRef', 'datasource') })
                return { kind, key, ...entry }
            default:
                contents.set(where, document)
                return { kind, key, ...entry }
        }
    })

    // The subject area so far: the one the package's first identity names.
    const domain = parseCoreUrn(old[0]?.document.$id)?.domain
    const { id, type, dependencies, ...rest } = without(manifest, 'members')
    return {
        manifest: {
            formatVersion: PACKAGE_FORMAT_VERSION,
            id,
            type,
            ...rest,
            ...(type === 'usecase' ? { domain, dataSets: lists.dataSets } : {}),
            members,
            dependencies,
        },
        contents,
    }
}

function convertDirectory(dir: string): string {
    const core = existsSync(join(dir, 'core-ir')) ? join(dir, 'core-ir') : dir
    const readText = (file: string) => readFileSync(join(core, file), 'utf8')
    const read = (file: string) => JSON.parse(readText(file)) as Json

    const before = read('manifest.json')
    if (before.formatVersion === PACKAGE_FORMAT_VERSION) return 'already format 4, nothing to do'
    if (before.formatVersion !== undefined) throw new Error(`unknown formatVersion ${String(before.formatVersion)}`)

    const { manifest, contents } = convert(before, read)
    assembleCatalogEntry(manifest, (file) => contents.get(file) as Json)

    const texts = new Map([['manifest.json', `${format(manifest)}\n`]])
    for (const [file, content] of contents) {
        // A structure or a dashboard does not change, so its file keeps its own layout.
        const unchanged = JSON.stringify(content) === JSON.stringify(read(file))
        texts.set(file, unchanged ? readText(file) : `${format(content)}\n`)
    }
    for (const [file, text] of texts) writeFileSync(join(core, file), text)
    const validator = join(dir, 'ci', 'validate-bundle.py')
    if (existsSync(validator)) writeFileSync(validator, VALIDATE_BUNDLE_SCRIPT)

    // What a share would refuse on top. The package could be like that before, so it is a hint.
    const hints = checkPackage(Object.fromEntries([...texts].map(([file, text]) => [`core-ir/${file}`, text])))
    return [`converted, ${contents.size} members`, ...hints.map((hint) => `  hint: ${hint}`)].join('\n')
}

const directories = process.argv.slice(2)
if (!directories.length) {
    console.error('Usage: pnpm package:convert <package dir> [<package dir> ...]')
    process.exit(1)
}
for (const dir of directories) {
    try {
        console.log(`${dir}: ${convertDirectory(dir)}`)
    } catch (error) {
        console.error(`${dir}: NOT converted, nothing written: ${error instanceof Error ? error.message : String(error)}`)
        process.exitCode = 1
    }
}
