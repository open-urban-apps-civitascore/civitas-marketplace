import {
    DATASET_KEY_MAX,
    FIELDS_OF_THE_MANIFEST,
    fileOf,
    MEMBER_KEY_MAX,
    NODE_REFERENCES,
    PACKAGE_FORMAT_VERSION,
    type DataSetDeclaration,
    type InstallParameter,
    type MemberKind,
    type PackageMember,
    type UseCaseManifest,
} from '@/lib/catalog/package-manifest'
import type { BundledSimulation } from '@/lib/catalog/types'
import { neutralizeDashboard, type SharedDashboard } from '@/lib/export/dashboards'
import { exportMetadataSchema, type ExportMetadata } from '@/lib/export/metadata'
import type { InstanceSnapshot, SnapshotMapping } from '@/lib/export/portal-reader'
import { foldStructure } from '@/lib/export/structure-fold'
import { catalogUrn, compactName, isCatalogAuthored, isCoreUrn, logicalUrn, parseCoreUrn, severalVersions, slugify } from '@/lib/export/urn'
import { VALIDATE_BUNDLE_SCRIPT } from '@/lib/export/validate-bundle-script'

/**
 * Turns an instance snapshot into a CORE-IR package — the inverse of the
 * install path in `install-actions.ts`. Pure: no network, no clock unless
 * given one, so the interesting decisions (identity, references, secrets) are
 * testable in isolation.
 *
 * What changes on the way out:
 *   - identity: a structure's instance-minted URN becomes a catalogue URN
 *     (derived, stable); a catalogue-authored one (scope `standard`) travels
 *     unchanged. No other member states an identity, see memberUrn
 *   - references: every member gets a key, and so does every table of a sink
 *     and every API call of a source. The ids and URNs the instance refers by
 *     become the key of what they mean
 *   - secrets: never leave the instance — stripped and declared as install
 *     parameters instead, so the receiving instance asks for its own. An
 *     install sets top-level fields only, so what an HTTP source needs to sign
 *     in is entered in the portal
 *   - addresses: the instance's broker and database hosts give way to the
 *     neutral defaults the catalogue's packages carry; the receiving
 *     instance sets its own through the same install parameters. The address of
 *     an HTTP source stays: it is the service that the use case reads
 */

export interface ExportOptions {
    metadata?: ExportMetadata
    /** URN owner of everything re-identified, and the id scheme (`urn:<publisher>:usecase:<slug>`). */
    publisher: string
    slug: string
    version: string
    displayName: string
    description: string
    maintainer: string
    /** Code of the organisation `maintainer` names. */
    maintainerOrg?: string
    /** New organisations for the catalogue's list, see `PackageManifest.organisations`. */
    organisations?: Organisation[]
    license: string
    keywords: string[]
    /** The subject area, a segment of every identity the package gives. */
    domain: string
    /** Demo data chosen for the package, already in package form (lib/export/simulations.ts). */
    simulations?: BundledSimulation[]
    /** Dashboards chosen for the package, exported by the platform and checked (lib/export/dashboards.ts). */
    dashboards?: SharedDashboard[]
    provenance: {
        datasetId: string
        datasetName: string
        instance?: string
        exportedBy?: string
        exportedAt: string
    }
}

/** The identity a data structure has in the package, the one kind of member that states its own. */
export interface IdentityChange {
    title: string
    from: string
    to: string
    kept: boolean
}

export interface StrippedField {
    file: string
    field: string
    reason: 'secret' | 'masked' | 'credential-in-url'
}

export interface ExportedPackage {
    manifest: UseCaseManifest
    /** Path relative to the package directory → content. */
    files: Record<string, string>
    identities: IdentityChange[]
    stripped: StrippedField[]
    parameters: { file: string; fields: string[] }[]
    warnings: string[]
    /** Why the package cannot be shared as it is; the preview shows them as errors, like the package check's. */
    refusals: string[]
}

/** Field names that carry credentials; matched case-insensitively as substrings. A `tokenUrl` is an address. */
const SECRET_KEY = /(password|passwd|secret|token(?![-_]?url)|api[-_]?key|credential|private[-_]?key|client[-_]?secret)/i
const MASKED_VALUE = /^\*{3,}$/
/** `scheme://user:password@host` — the password part is a credential in a URL-shaped value. */
const URL_CREDENTIAL = /^([a-z][a-z0-9+.-]*:\/\/[^/@:]+):([^/@]*)@/i

/**
 * Where a package's sources point until an instance says otherwise: the broker
 * and database names the catalogue's packages use for a local stack. The values
 * the instance read from are its own (cluster-internal hosts, its user), and an
 * install replaces them through the declared parameters anyway.
 */
const NEUTRAL_BROKER = 'tcp://civitas-mosquitto:1883'
const NEUTRAL_DB_HOST = 'localhost:5432'

/** The connector's address fields with the instance's hosts replaced; the database name stays (D14 compares it). */
function neutralAddresses(connectionType: string, configuration: Record<string, unknown>): Record<string, unknown> {
    const out = { ...configuration }
    if (connectionType === 'mqtt' && Array.isArray(out.urls)) out.urls = [NEUTRAL_BROKER]
    if (connectionType === 'sql' && typeof out.dsn === 'string') {
        out.dsn = out.dsn.replace(/^([a-z][a-z0-9+.-]*:\/\/)(?:[^@/]*@)?[^/]*/i, `$1${NEUTRAL_DB_HOST}`)
    }
    return out
}

/** Connector fields the package says elsewhere, or that only the instance knows: not settings. */
const CONNECTOR_META = new Set(['$schema', 'id', 'title', 'description', 'connectionType', 'element', 'dataStructureVersion'])
/** The types of sink a package can have. The platform installs no other. */
const SINK_TYPES = ['postgis', 'frost']

const PARAMETER_LABELS: Record<string, InstallParameter> = {
    urls: { field: 'urls', label: 'Broker-URL(s)', description: 'Der Broker, den diese Instanz erreicht.' },
    dsn: { field: 'dsn', label: 'Datenbank-DSN', description: 'Verbindung zur Fachverfahrens-Datenbank dieser Instanz.' },
    user: { field: 'user', label: 'Datenbank-Benutzer' },
    password: { field: 'password', label: 'Datenbank-Passwort', description: 'Wird nie im Paket transportiert.' },
    client_id: { field: 'client_id', label: 'MQTT-Client-ID' },
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

function stringOr(value: unknown, fallback: string): string {
    return typeof value === 'string' && value.trim() ? value : fallback
}

/**
 * A mapping's name in the package: its document title, or "Mapping 2" by its
 * position. The share page names it the same way, so what it shows is what
 * travels - never the instance's raw URN.
 */
export function mappingTitle(mapping: SnapshotMapping, index: number): string {
    return stringOr(mapping.document.title, `Mapping ${index + 1}`)
}

/** Whether a mapping has no title of its own and gets the made-up one. */
export function isUnnamedMapping(mapping: SnapshotMapping): boolean {
    return stringOr(mapping.document.title, '') === ''
}

/** The nodes of a pipeline graph. */
function nodesOf(model: Record<string, unknown>): Record<string, unknown>[] {
    return Array.isArray(model.nodes) ? model.nodes.filter(isRecord) : []
}

function json(value: unknown): string {
    return `${JSON.stringify(value, null, 2)}\n`
}

/**
 * The platform id a pipeline node names in the platform's own form,
 * `urn:core:platform:<owner>:<type>:<domain>:<id>:latest`, or undefined. The
 * platform writes this form for a node it resolves by id; older pipelines name
 * the configuration URN instead. Both are read, while the platform moves over.
 */
function platformIdOf(reference: string, type: 'datasource' | 'datasink' | 'mapping'): string | undefined {
    const parsed = parseCoreUrn(reference)
    return parsed?.scope === 'platform' && parsed.type === type ? parsed.name : undefined
}

/**
 * The keys of all members of one kind, from their names. Where several share a name (the platform
 * calls every mapping `source-to-target`), each gets the key of its dataset added, so that its key
 * does not depend on the order of the datasets. Members that then still clash are numbered, and so
 * are structures and sources, which belong to no dataset.
 */
function keysOf(members: { name: string; dataSet?: string }[], max = MEMBER_KEY_MAX): string[] {
    const clip = (slug: string, length: number) => slug.slice(0, length).replace(/-+$/, '')
    const bases = members.map(({ name }) => clip(slugify(name), max))
    const occurrences = new Map<string, number>()
    for (const base of bases) occurrences.set(compactName(base), (occurrences.get(compactName(base)) ?? 0) + 1)

    const taken = new Set<string>()
    return members.map(({ dataSet }, index) => {
        const base = bases[index]
        const shared = (occurrences.get(compactName(base)) as number) > 1
        const wanted = dataSet && shared ? `${clip(base, max - dataSet.length - 1)}-${dataSet}` : base
        let key = wanted
        for (let n = 2; taken.has(compactName(key)); n++) key = `${clip(wanted, max - `-${n}`.length)}-${n}`
        taken.add(compactName(key))
        return key
    })
}

/** A member's content without the fields the manifest says or the key implies. */
function contentOf(kind: MemberKind, document: Record<string, unknown>): Record<string, unknown> {
    const elsewhere = FIELDS_OF_THE_MANIFEST[kind] ?? []
    return Object.fromEntries(Object.entries(document).filter(([field]) => !elsewhere.includes(field)))
}

/**
 * Removes credentials from a connector configuration, at any depth, on a copy.
 * Four shapes are recognised: a field whose NAME says secret, the value of a
 * header or query parameter whose `name` says so, a value the platform already
 * masked on read (`********`), and a password inside a URL-shaped value. Each
 * removal is reported so the preview and the merge request can say what the
 * receiving instance has to supply.
 *
 * The platform answers null for a field nobody filled in, and reads null and no
 * field alike. So such a field is left out, and a secret among them is none.
 */
function stripSecrets(
    configuration: Record<string, unknown>,
    file: string,
    stripped: StrippedField[],
): Record<string, unknown> {
    const strip = (value: unknown, field: string): unknown => {
        if (typeof value === 'string' && URL_CREDENTIAL.test(value)) {
            stripped.push({ file, field, reason: 'credential-in-url' })
            return value.replace(URL_CREDENTIAL, '$1@')
        }
        if (Array.isArray(value)) return value.map((item, index) => strip(item, isRecord(item) ? `${field}[${index}]` : field))
        return isRecord(value) ? stripFields(value, `${field}.`) : value
    }
    const stripFields = (record: Record<string, unknown>, prefix: string): Record<string, unknown> => {
        const clean: Record<string, unknown> = {}
        for (const [key, value] of Object.entries(record)) {
            if (value === null) continue
            const field = `${prefix}${key}`
            const saysSecret = SECRET_KEY.test(key) || (key === 'value' && SECRET_KEY.test(String(record.name)))
            const isMasked = typeof value === 'string' && MASKED_VALUE.test(value)
            if (saysSecret || isMasked) stripped.push({ file, field, reason: saysSecret ? 'secret' : 'masked' })
            else clean[key] = strip(value, field)
        }
        return clean
    }
    return stripFields(configuration, '')
}

/** What an install asks for. A parameter sets a top-level field of the source, so nothing that lies deeper is one. */
function installParameters(
    connectorType: string,
    document: Record<string, unknown>,
    strippedFields: string[],
): InstallParameter[] {
    const wanted = connectorType === 'sql' ? ['dsn', 'user', 'password'] : connectorType === 'mqtt' ? ['urls'] : []
    const topLevel = strippedFields.filter((field) => !/[.[]/.test(field))
    const fields = new Set<string>([...wanted.filter((f) => f in document || topLevel.includes(f)), ...topLevel])
    return [...fields].map((field) => PARAMETER_LABELS[field] ?? { field, label: field })
}

/** Node positions the editor saved next to the model, re-attached as `x-ui-position` so the layout travels. */
function positionsOf(styles: Record<string, unknown> | undefined): Map<string, { x: number; y: number }> {
    const positions = new Map<string, { x: number; y: number }>()
    const nodes = styles && Array.isArray(styles.nodes) ? styles.nodes : []
    for (const node of nodes) {
        if (!isRecord(node) || typeof node.id !== 'string' || !isRecord(node.position)) continue
        const { x, y } = node.position
        if (typeof x === 'number' && typeof y === 'number') positions.set(node.id, { x, y })
    }
    return positions
}

/**
 * A structure that does not fold into a $defs library is refused, never only warned about:
 * installed as it is, it would fail late, at release, when nobody looks any more. The file still
 * holds what the portal returned, so the person sharing it sees what the refusal is about.
 *
 * `problem` is the German clause the fold gives (lib/export/structure-fold.ts).
 */
function unfoldedStructure(
    name: string,
    model: Record<string, unknown>,
    problem: string,
    refusals: string[],
): Record<string, unknown> {
    refusals.push(`Datenstruktur „${name}“ lässt sich nicht teilen: ${problem}. Bitte die Struktur im Portal prüfen.`)
    const content = { ...model }
    delete content.description
    return content
}

/** One dataset into one package; see transformSnapshots. */
export function transformSnapshot(snapshot: InstanceSnapshot, options: ExportOptions): ExportedPackage {
    return transformSnapshots([snapshot], options)
}

/**
 * One or several datasets into one package. Each dataset becomes one declaration in `dataSets`,
 * and its mappings, sinks, pipelines and geo members name it by key. The structures and sources
 * that several of the datasets use travel once.
 */
export function transformSnapshots(snapshots: InstanceSnapshot[], options: ExportOptions): ExportedPackage {
    const warnings = snapshots.flatMap((snapshot) => snapshot.warnings)
    const once = <T>(items: T[], identity: (item: T) => string): T[] => {
        const seen = new Set<string>()
        return items.filter((item) => !seen.has(identity(item)) && Boolean(seen.add(identity(item))))
    }
    const { publisher, domain } = options

    // ── Datasets: one declaration each, and the key every member of the dataset names ──
    const datasets = once(snapshots.map((snapshot) => snapshot.dataset), (dataset) => dataset.id)
    const dataSetKeyList = keysOf(datasets, DATASET_KEY_MAX)
    const dataSetKeys = new Map(datasets.map((dataset, index) => [dataset.id, dataSetKeyList[index]]))
    const dataSets: DataSetDeclaration[] = datasets.map((dataset, index) => ({
        key: dataSetKeyList[index],
        name: dataset.name,
        ...(dataset.description ? { description: dataset.description } : {}),
    }))
    /** The items of one kind from every dataset, each with the dataset it lives in and its key. */
    const owned = <T>(pick: (snapshot: InstanceSnapshot) => T[] | undefined, nameOf: (item: T, index: number) => string) => {
        const items = snapshots.flatMap((snapshot) =>
            (pick(snapshot) ?? []).map((item, index) => ({
                item,
                name: nameOf(item, index),
                dataSet: dataSetKeys.get(snapshot.dataset.id) as string,
            })),
        )
        const keys = keysOf(items)
        return items.map((entry, index) => ({ ...entry, key: keys[index] }))
    }
    const structures = once(snapshots.flatMap((snapshot) => snapshot.structures), (structure) => structure.modelUrn)
    const sources = once(snapshots.flatMap((snapshot) => snapshot.sources), (source) => source.id)

    const identities: IdentityChange[] = []
    const stripped: StrippedField[] = []
    const parameters: { file: string; fields: string[] }[] = []
    const refusals: string[] = []
    const files: Record<string, string> = {}
    const members: PackageMember[] = []
    const add = (member: PackageMember, content: unknown) => {
        files[`core-ir/${fileOf(member)}`] = json(content)
        members.push(member)
    }

    // ── One version per structure ──
    // A mapping from one version to another would name the same structure on both sides once its
    // references are keys, and nothing in the files would show it. So the references are asked, not
    // only the structures: the reader looks a structure up without its version, and never reads a
    // second one that only a mapping, a table or a node names.
    const namedStructures = snapshots.flatMap((snapshot) => [
        ...snapshot.structures.map((structure) => structure.modelUrn),
        ...snapshot.mappings.flatMap(({ document }) => [document.source, document.target]),
        ...snapshot.sources.map(({ configuration }) => configuration.element),
        ...snapshot.sinks.flatMap(({ tables }) => tables.map(({ element }) => element)),
        ...snapshot.pipelines.flatMap(({ model }) => nodesOf(model).map(({ element }) => element)),
    ])
    for (const [urn, versions] of severalVersions(namedStructures.filter(isCoreUrn))) {
        const name = structures.find((structure) => logicalUrn(structure.modelUrn) === urn)?.name ?? urn
        refusals.push(
            `Datenstruktur „${name}“ kommt in mehreren Versionen vor (${versions.join(', ')}). ` +
                'Ein Paket enthält jede Struktur in genau einer Version, Migrationen lassen sich deshalb nicht teilen. ' +
                'Teilen Sie den Datensatz mit der Zielversion.',
        )
    }

    // ── Structures: the one kind that keeps or gets an identity of its own ──
    // Two of one name get one identity: they are one structure in two versions, or two that need
    // names of their own. The package check reports both cases.
    const structureKeys = new Map<string, string>() // logical instance URN → key
    const structureKeyOfVersion = new Map<string, string>() // version id → key
    const structureKeyList = keysOf(structures)
    structures.forEach((structure, index) => {
        const key = structureKeyList[index]
        const from = logicalUrn(structure.modelUrn)
        const kept = isCatalogAuthored(from)
        const to = kept ? from : catalogUrn(publisher, 'datastructure', domain, structure.name)
        structureKeys.set(from, key)
        structureKeyOfVersion.set(structure.versionId, key)
        identities.push({ title: structure.name, from, to, kept })

        // The portal writes a structure out in full; a package carries it as a $defs library.
        const result = foldStructure(structure.model)
        const content = 'folded' in result
            ? result.folded
            : unfoldedStructure(structure.name, structure.model, result.problem, refusals)
        const model: Record<string, unknown> = { ...content, $id: to }
        if (typeof model.title !== 'string' || !model.title) model.title = structure.name
        add({ kind: 'datastructure', key, ...(structure.description ? { description: structure.description } : {}) }, model)
    })
    const resolveStructure = (ref: unknown, where: string): string | undefined => {
        if (!isCoreUrn(ref)) return undefined
        const key = structureKeys.get(logicalUrn(ref))
        // Left as it is, the package check refuses the package and names the place.
        if (!key) warnings.push(`${where}: Datenstruktur ${ref} ist nicht im Paket`)
        return key ?? logicalUrn(ref)
    }

    // ── Sources ──
    const sourceKeys = new Map<string, string>() // platform id or configuration URN → key
    const apiCallKeys = new Map<string, string>() // platform id of an API call → key
    /** The API calls of a source by key, each with the key of the structure that only its answer has. */
    const portableCalls = (apiCalls: Record<string, unknown>[], file: string) => {
        const names = apiCalls.map((call, index) => stringOr(call.name, `API-Aufruf ${index + 1}`))
        const keys = keysOf(names.map((name) => ({ name })))
        return apiCalls.map(({ id, dataStructureVersionId, ...call }, index) => {
            if (typeof id === 'string') apiCallKeys.set(id, keys[index])
            if (typeof dataStructureVersionId !== 'string') return { key: keys[index], ...call }
            const element = structureKeyOfVersion.get(dataStructureVersionId)
            // Left as it is, the package check refuses the package and names the place.
            if (!element) warnings.push(`${file}: die Datenstruktur ${dataStructureVersionId} des API-Aufrufs ${names[index]} ist nicht im Paket`)
            return { key: keys[index], ...call, element: element ?? dataStructureVersionId }
        })
    }
    const sourceKeyList = keysOf(sources)
    sources.forEach((source, index) => {
        const key = sourceKeyList[index]
        const file = fileOf({ kind: 'datasource', key })
        sourceKeys.set(source.id, key)
        if (source.configurationUrn) sourceKeys.set(logicalUrn(source.configurationUrn), key)
        const connectionType = source.connectorType.toLowerCase()
        const settings = Object.fromEntries(Object.entries(source.configuration).filter(([field]) => !CONNECTOR_META.has(field)))
        const configuration = neutralAddresses(connectionType, stripSecrets(settings, file, stripped))
        if (Array.isArray(configuration.apiCalls)) {
            configuration.apiCalls = portableCalls(configuration.apiCalls.filter(isRecord), file)
        }
        const element = structureKeyOfVersion.get(source.structureVersionId ?? '') ?? resolveStructure(source.configuration.element, file)
        if (!element) warnings.push(`${file}: die Quelle nennt keine Struktur - element fehlt`)
        const document: Record<string, unknown> = { connectionType, ...(element ? { element } : {}), ...configuration }
        const params = installParameters(connectionType, document, stripped.filter((s) => s.file === file).map((s) => s.field))
        if (params.length) parameters.push({ file, fields: params.map((p) => p.field) })
        add(
            {
                kind: 'datasource',
                key,
                name: source.name,
                ...(source.description ? { description: source.description } : {}),
                ...(params.length ? { parameters: params } : {}),
            },
            document,
        )
    })

    // ── Mappings ──
    const mappingKeys = new Map<string, string>() // the instance's URN → key
    for (const { item: mapping, name, key, dataSet } of owned((snapshot) => snapshot.mappings, mappingTitle)) {
        const file = fileOf({ kind: 'mapping', key })
        mappingKeys.set(mapping.urn, key)
        const document = contentOf('mapping', mapping.document)
        for (const field of ['$schema', '$id', 'logicalUrn', 'positions', 'x-ui-styles']) delete document[field]
        for (const side of ['source', 'target'] as const) {
            const structure = resolveStructure(document[side], file)
            if (structure) document[side] = structure
        }
        const { description } = mapping.document
        add({ kind: 'mapping', key, name, ...(typeof description === 'string' ? { description } : {}), dataSet }, document)
    }

    // ── Sinks: a storage, and in PostGIS its tables ──
    const sinkKeys = new Map<string, string>() // platform id or configuration URN → key
    const tableRefs = new Map<string, { sinkRef: string; tableRef: string }>() // platform id of a table → its place in the package
    for (const { item: sink, name, key, dataSet } of owned((snapshot) => snapshot.sinks, (sink) => sink.name)) {
        const file = fileOf({ kind: 'datasink', key })
        sinkKeys.set(sink.id, key)
        if (sink.configurationUrn) sinkKeys.set(logicalUrn(sink.configurationUrn), key)
        const connectionType = sink.dataSinkType.toLowerCase()
        if (!SINK_TYPES.includes(connectionType)) {
            refusals.push(
                `Datensenke „${name}“ lässt sich nicht teilen: Ein Paket kann nur nach PostGIS und FROST schreiben, ` +
                    `diese Senke ist vom Typ ${sink.dataSinkType}.`,
            )
        }
        const tableKeys = keysOf(sink.tables)
        const tables = sink.tables.map((table, index) => {
            tableRefs.set(table.id, { sinkRef: key, tableRef: tableKeys[index] })
            const element = resolveStructure(table.element, file) ?? structureKeyOfVersion.get(table.structureVersionId ?? '')
            if (!element) warnings.push(`${file}: die Tabelle ${table.name} nennt keine Struktur - element fehlt`)
            return { key: tableKeys[index], name: table.name, ...(element ? { element } : {}) }
        })
        add(
            { kind: 'datasink', key, name, ...(sink.description ? { description: sink.description } : {}), dataSet },
            { connectionType, ...(connectionType === 'postgis' ? { tables } : {}) },
        )
    }

    // ── Pipelines: the graph names its siblings by key ──
    const siblings = {
        datasource: { keys: sourceKeys, missing: 'keiner Quelle' },
        datasink: { keys: sinkKeys, missing: 'keiner Senke' },
        mapping: { keys: mappingKeys, missing: 'keinem Mapping' },
    }
    for (const { item: pipeline, name, key, dataSet } of owned((snapshot) => snapshot.pipelines, (pipeline) => pipeline.name)) {
        const file = fileOf({ kind: 'pipeline', key })
        const positions = positionsOf(pipeline.styles)
        const model = contentOf('pipeline', pipeline.model)
        const nodes = Array.isArray(model.nodes) ? model.nodes : []
        model.nodes = nodes.map((node) => {
            if (!isRecord(node)) return node
            const { tableId, apiCallId, ...copy } = node
            for (const [field, kind] of NODE_REFERENCES) {
                const reference = copy[field]
                if (!isCoreUrn(reference)) continue
                if (kind === 'datastructure') {
                    copy[field] = resolveStructure(reference, file)
                    continue
                }
                const { keys, missing } = siblings[kind]
                const sibling = keys.get(logicalUrn(reference)) ?? keys.get(platformIdOf(reference, kind) ?? '')
                if (sibling) copy[field] = sibling
                else warnings.push(`${file}: ${field} ${reference} gehört zu ${missing} des Pakets`)
            }
            if (typeof apiCallId === 'string') {
                const apiCallRef = apiCallKeys.get(apiCallId)
                if (apiCallRef) copy.apiCallRef = apiCallRef
                else warnings.push(`${file}: der API-Aufruf ${apiCallId} gehört zu keiner Quelle des Pakets`)
            }
            if (typeof tableId === 'string') {
                const table = tableRefs.get(tableId)
                if (table) copy.tableRef = table.tableRef
                else warnings.push(`${file}: die Tabelle ${tableId} gehört zu keiner Senke des Pakets`)
            }
            const position = typeof copy.id === 'string' ? positions.get(copy.id) : undefined
            if (position && !('x-ui-position' in copy)) copy['x-ui-position'] = position
            return copy
        })
        add(
            { kind: 'pipeline', key, name, ...(pipeline.description ? { description: pipeline.description } : {}), dataSet },
            model,
        )
    }

    // ── Demo data: one member per scenario, with the key of the source it feeds ──
    const simulations = (options.simulations ?? []).map((simulation) => ({
        ...simulation,
        sourceRef: sourceKeys.get(simulation.sourceRef) ?? simulation.sourceRef,
    }))
    const simulationKeys = keysOf(simulations.map((simulation) => ({ name: simulation.sourceRef })))
    simulations.forEach((simulation, index) => add({ kind: 'simulation', key: simulationKeys[index] }, simulation))

    // ── Dashboards: the platform's export, its database connection left behind ──
    const dashboards = options.dashboards ?? []
    const dashboardKeys = keysOf(dashboards.map((dashboard) => ({ name: dashboard.title })))
    dashboards.forEach((dashboard, index) => {
        // The share offers the dashboards of the dataset it starts from, so they belong to it.
        const member = { kind: 'dashboard' as const, key: dashboardKeys[index], dataSet: dataSetKeyList[0] }
        const { document, credentialRemoved } = neutralizeDashboard(dashboard.document)
        add(member, document)
        if (credentialRemoved) stripped.push({ file: fileOf(member), field: 'databases: sqlalchemy_uri', reason: 'credential-in-url' })
    })

    // ── Geo members: named APIs, styles, and the layers that publish a table ──
    for (const { item: api, key, dataSet } of owned((snapshot) => snapshot.apis, (api) => api.slug)) {
        add(
            { kind: 'api', key, name: api.name, ...(api.description ? { description: api.description } : {}), dataSet },
            { slug: api.slug, standard: api.standard, ...(api.version ? { version: api.version } : {}) },
        )
    }
    const styleKeys = new Map<string, string>() // platform id → key
    for (const { item: style, name, key, dataSet } of owned((snapshot) => snapshot.styles, (style) => style.name)) {
        styleKeys.set(style.id, key)
        add({ kind: 'style', key, name, dataSet }, { sldContent: style.sldContent })
    }
    for (const { item: layer, name, key, dataSet } of owned((snapshot) => snapshot.layers, (layer) => layer.layerName)) {
        const file = fileOf({ kind: 'layer', key })
        const table = tableRefs.get(layer.tableId ?? '')
        if (!table) {
            // The install refuses a layer without its table, so it stays home and says why.
            warnings.push(`Kartenebene ${name}: ihre Tabelle ist nicht Teil des Pakets, die Ebene wird ausgelassen`)
            continue
        }
        const styleRef = (id: string) => {
            const style = styleKeys.get(id)
            if (!style) warnings.push(`${file}: Stil ${id} ist nicht Teil des Pakets, der Verweis entfällt`)
            return style
        }
        const defaultStyleRef = layer.defaultStyleId ? styleRef(layer.defaultStyleId) : undefined
        const alternativeStyleRefs = layer.alternativeStyleIds.map(styleRef).filter((style): style is string => !!style)
        add(
            { kind: 'layer', key, name, ...(layer.description ? { description: layer.description } : {}), dataSet },
            {
                ...(layer.title ? { title: layer.title } : {}),
                ...(layer.keywords.length ? { keywords: layer.keywords } : {}),
                ...table,
                ...(layer.attribute.length ? { attribute: layer.attribute } : {}),
                ...(layer.geometryColumnRef ? { geometryColumnRef: layer.geometryColumnRef } : {}),
                ...(layer.cqlFilter ? { cqlFilter: layer.cqlFilter } : {}),
                ...(defaultStyleRef ? { defaultStyleRef } : {}),
                ...(alternativeStyleRefs.length ? { alternativeStyleRefs } : {}),
                ...(layer.crs ? { crs: layer.crs } : {}),
                ...(layer.nativeBoundingBox ? { nativeBoundingBox: layer.nativeBoundingBox } : {}),
                ...(layer.latLonBoundingBox ? { latLonBoundingBox: layer.latLonBoundingBox } : {}),
            },
        )
    }

    const manifest: UseCaseManifest = {
        formatVersion: PACKAGE_FORMAT_VERSION,
        ...exportMetadataSchema.parse(options.metadata ?? {}),
        id: `urn:${publisher}:usecase:${options.slug}`,
        type: 'usecase',
        displayName: options.displayName,
        description: options.description,
        version: options.version,
        maintainer: options.maintainer,
        ...(options.maintainerOrg ? { maintainerOrg: options.maintainerOrg } : {}),
        ...(options.organisations?.length ? { organisations: options.organisations } : {}),
        license: options.license,
        keywords: options.keywords,
        domain,
        dataSets,
        members,
        dependencies: [],
    }
    files['core-ir/manifest.json'] = json(manifest)
    files['ci/validate-bundle.py'] = VALIDATE_BUNDLE_SCRIPT
    files['README.md'] = readme(manifest, options, identities, parameters, stripped)

    return { manifest, files, identities, stripped, parameters, warnings, refusals }
}

function readme(
    manifest: UseCaseManifest,
    options: ExportOptions,
    identities: IdentityChange[],
    parameters: { file: string; fields: string[] }[],
    stripped: StrippedField[],
): string {
    const members = manifest.members
        .map((m) => `  ${fileOf(m).padEnd(44)} <- ${m.kind}${'dataSet' in m ? ` (dataset ${m.dataSet})` : ''}`)
        .join('\n')
    const identityRows = identities
        .map((i) => `| ${i.title} | \`${i.to}\` | ${i.kept ? 'kept from its catalogue package' : 'derived on export'} |`)
        .join('\n')
    const parameterRows = parameters.length
        ? parameters.map((p) => `- \`${p.file}\`: ${p.fields.map((f) => `\`${f}\``).join(', ')}`).join('\n')
        : '- none'
    const strippedRows = stripped.length
        ? [...new Set(stripped.map((s) => `- \`${s.file}\`: \`${s.field}\` (${s.reason})`))].join('\n')
        : '- none'
    const { provenance } = options
    return `# ${manifest.displayName} — CORE-IR Use-Case Package

${manifest.description}

Exported from a running CIVITAS/CORE instance through the Open Urban Apps
marketplace on ${provenance.exportedAt}${provenance.exportedBy ? ` by ${provenance.exportedBy}` : ''}
(dataset \`${provenance.datasetName}\`, id \`${provenance.datasetId}\`${provenance.instance ? `, instance ${provenance.instance}` : ''}).
Version ${manifest.version} · ${manifest.license} · maintained by ${manifest.maintainer}.

## Package layout (catalogue format v${manifest.formatVersion})

\`\`\`
core-ir/
  manifest.json                                <- package document (entry point)
${members}
ci/
  validate-bundle.py                           <- run before opening a merge request
\`\`\`

Validate locally:

\`\`\`sh
python3 ci/validate-bundle.py
\`\`\`

## Install parameters

Fields the receiving instance supplies at install time (declared per member in
the manifest). Credentials never travel inside a package:

${parameterRows}

Stripped on export:

${strippedRows}

## Identity (URNs)

A data structure states its identity in its \`$id\`. Scope \`standard\` marks
it as catalogue-authored. The identity of every other member and of the
datasets is derived: its last segment comes from the SHA-256 of
\`${manifest.id}#<kind>#<key>\`, the key without its
hyphens, so every instance computes the same one. A key must therefore not
change once the package is published.

| Data structure | Logical CORE URN | Origin |
|---|---|---|
${identityRows}
`
}
