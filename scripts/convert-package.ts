import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { assembleCatalogEntry } from '@/lib/catalog/assemble'
import { fileOf, NODE_REFERENCES, PACKAGE_FORMAT_VERSION, type MemberKind } from '@/lib/catalog/package-manifest'
import { slugify } from '@/lib/export/names'
import { checkPackage } from '@/lib/export/package-check'
import { logicalUrn, parseCoreUrn } from '@/lib/export/urn'
import { VALIDATE_BUNDLE_SCRIPT } from '@/lib/export/validate-bundle-script'

/**
 * Converts packages of an older format to the current one (lib/catalog/package-manifest), step by
 * step. A second run finds nothing to do.
 *
 * - The format without a `formatVersion`: members become one list, names and descriptions move into
 *   the manifest, references become keys, and the identities that are derived now are dropped.
 * - Format 4: a description that a structure still states in its file moves to its member. The data
 *   sinks of one type and dataset become one storage. A PostGIS storage lists its tables, and every
 *   node and layer names its table; port and structure of a FROST storage move to the node. The
 *   install parameters of a data sink go, because a table name has no meaning to an operator.
 *
 *   pnpm package:convert <package dir> [<package dir> ...]
 *
 * A package dir holds core-ir/manifest.json, or manifest.json itself. The result is checked with
 * the assembly of an install before anything is written, and the files are written in place, so
 * the package's git diff shows what changed. Where the package carries its validator
 * (ci/validate-bundle.py), it gets the current one.
 */

type Json = Record<string, unknown>
type Member = Json & { kind: string; key: string }

interface Package {
    manifest: Json
    /** File name → content, of every member. */
    contents: Map<string, Json>
}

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

/**
 * The text of a file with its new content. What did not change keeps the layout it was written in,
 * also when only the description at the top went: then its line goes, and the rest stays.
 */
function textOf(before: string, content: Json): string {
    const says = (text: string) => {
        try {
            return JSON.stringify(JSON.parse(text)) === JSON.stringify(content)
        } catch {
            return false
        }
    }
    return [before, before.replace(/^ {2}"description": .*\n/m, '')].find(says) ?? `${format(content)}\n`
}

/** A structure's member and content, with the description in the manifest instead of the file. */
function described(member: Member, document: Json): { member: Json; content: Json } {
    const { description } = document
    if (typeof description !== 'string') return { member, content: document }
    if (member.description !== undefined && member.description !== description) {
        throw new Error(`${fileOf(member)} and the manifest describe the structure differently`)
    }
    return { member: { ...member, description }, content: without(document, 'description') }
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

/** The format without a `formatVersion` → format 4. */
function nameByKey(manifest: Json, read: (file: string) => Json): Package {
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
            case 'datastructure': {
                const { member, content } = described({ kind, key, ...entry }, document)
                contents.set(where, content)
                return member
            }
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
            formatVersion: 4,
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

/** A package of format 4, with every structure described in the manifest. */
function moveDescriptions(manifest: Json, read: (file: string) => Json): Package {
    const contents = new Map<string, Json>()
    const members = (manifest.members as Member[]).map((member) => {
        const document = read(fileOf(member))
        const moved = member.kind === 'datastructure' ? described(member, document) : { member, content: document }
        contents.set(fileOf(member), moved.content)
        return moved.member
    })
    return { manifest: { ...manifest, members }, contents }
}

/** What several storages of one type are called once they are one: none of the old names fits it. */
const MERGED_STORAGE: Record<string, string> = { postgis: 'Geodaten-Speicher', frost: 'Sensordaten-Speicher' }

/** Format 4 → format 5: one storage per type and dataset. */
function mergeStorages({ manifest, contents }: Package): Package {
    const members = manifest.members as Member[]
    const sinks = members.filter((member) => member.kind === 'datasink')
    const contentOf = (sink: Member) => contents.get(fileOf(sink)) as Json
    /** What a storage says besides its type, which an older export states twice. */
    const settingsOf = (sink: Member) => without(contentOf(sink), '$schema', 'connectionType', 'type')
    const groups: Member[][] = []
    for (const sink of sinks) {
        const others = Object.keys(without(settingsOf(sink), 'tableName', 'element', 'port'))
        if (others.length) throw new Error(`${fileOf(sink)} states ${others.join(', ')}, which format 5 has no place for`)
        const alike = ([first]: Member[]) =>
            first.dataSet === sink.dataSet && contentOf(first).connectionType === contentOf(sink).connectionType
        const group = groups.find(alike)
        if (group) group.push(sink)
        else groups.push([sink])
    }

    const merged = new Map([...contents].filter(([file]) => !sinks.some((sink) => fileOf(sink) === file)))
    const storages = new Map<string, Member>() // the first old storage of a group → the one that takes the group's place
    const references = new Map<string, Json>() // an old storage → what a node or a layer says instead of naming it
    for (const group of groups) {
        const [first] = group
        const { connectionType } = contentOf(first)
        const name = group.length === 1 ? first.name : MERGED_STORAGE[String(connectionType)]
        const plain = slugify(String(name))
        const taken = groups.some((other) => other !== group && (other[0].key === plain || storages.get(other[0].key)?.key === plain))
        const key = group.length === 1 ? first.key : taken ? `${plain}-${String(first.dataSet)}` : plain
        const description = group.map((sink) => sink.description).filter(Boolean).join(' ')
        storages.set(first.key, { kind: 'datasink', key, name, ...(description ? { description } : {}), dataSet: first.dataSet })

        const tables = group.map(settingsOf).map(({ tableName, element }) => ({ key: slugify(String(tableName)), name: tableName, element }))
        merged.set(fileOf({ kind: 'datasink', key }), connectionType === 'postgis' ? { connectionType, tables } : { connectionType })
        group.forEach((sink, index) => {
            references.set(sink.key, { sinkRef: key, ...(connectionType === 'postgis' ? { tableRef: tables[index].key } : settingsOf(sink)) })
        })
    }

    const refer = (from: unknown): unknown =>
        isRecord(from)
            ? Object.fromEntries(
                  Object.entries(from).flatMap(([field, value]) =>
                      field === 'sinkRef' ? Object.entries(references.get(String(value)) ?? { sinkRef: value }) : [[field, value]],
                  ),
              )
            : from
    for (const member of members) {
        const content = contents.get(fileOf(member)) as Json
        if (member.kind === 'layer') merged.set(fileOf(member), refer(content) as Json)
        if (member.kind === 'pipeline') merged.set(fileOf(member), { ...content, nodes: (content.nodes as unknown[]).map(refer) })
    }

    return {
        manifest: {
            ...manifest,
            formatVersion: PACKAGE_FORMAT_VERSION,
            members: members.flatMap((member) => (member.kind === 'datasink' ? (storages.get(member.key) ?? []) : member)),
        },
        contents: merged,
    }
}

function inCurrentFormat(manifest: Json, read: (file: string) => Json): Package {
    switch (manifest.formatVersion) {
        case PACKAGE_FORMAT_VERSION:
            return { manifest, contents: new Map((manifest.members as Member[]).map((member) => [fileOf(member), read(fileOf(member))])) }
        case 4:
            return mergeStorages(moveDescriptions(manifest, read))
        case undefined:
            return mergeStorages(nameByKey(manifest, read))
        default:
            throw new Error(`unknown formatVersion ${String(manifest.formatVersion)}`)
    }
}

function convertDirectory(dir: string): string {
    const core = existsSync(join(dir, 'core-ir')) ? join(dir, 'core-ir') : dir
    const before = new Map<string, string>() // every file that was read → its text
    const read = (file: string) => {
        before.set(file, readFileSync(join(core, file), 'utf8'))
        return JSON.parse(before.get(file) as string) as Json
    }

    const { manifest, contents } = inCurrentFormat(read('manifest.json'), read)
    assembleCatalogEntry(manifest, (file) => contents.get(file) as Json)

    const texts = [['manifest.json', manifest] as const, ...contents].map(([file, content]): [file: string, text: string] => {
        const old = before.get(file)
        return [file, old === undefined ? `${format(content)}\n` : textOf(old, content)]
    })
    const changed = texts.filter(([file, text]) => text !== before.get(file))
    const replaced = [...before.keys()].filter((file) => file !== 'manifest.json' && !contents.has(file))
    for (const [file, text] of changed) writeFileSync(join(core, file), text)
    for (const file of replaced) rmSync(join(core, file))
    const validator = join(dir, 'ci', 'validate-bundle.py')
    const outdated = existsSync(validator) && readFileSync(validator, 'utf8') !== VALIDATE_BUNDLE_SCRIPT
    if (outdated) writeFileSync(validator, VALIDATE_BUNDLE_SCRIPT)
    if (!changed.length && !outdated) return 'up to date, nothing to do'

    // What a share would refuse on top. The package could be like that before, so it is a hint.
    const hints = checkPackage(Object.fromEntries(texts.map(([file, text]) => [`core-ir/${file}`, text])))
    const removed = replaced.length ? `, ${replaced.length} removed` : ''
    return [`converted, ${changed.length + Number(outdated)} files written${removed}`, ...hints.map((hint) => `  hint: ${hint}`)].join('\n')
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
