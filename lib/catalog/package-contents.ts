import { resolveCatalogEntry } from '@/lib/catalog/source'
import { fedSource, isDataStructureEntry, isSqlSimulation, type CatalogSummary, type UseCaseEntry } from '@/lib/catalog/types'
import { ARTIFACT_KINDS } from '@/lib/ui/artifact-kinds'

/**
 * What a package brings, read from the package itself: the catalogue index
 * names an entry, only the package says what it consists of. For the detail
 * page (does it come with demo data, which interfaces, which parts) and the
 * install dialog's "das wird angelegt".
 *
 * Kept per pin: a pin is a commit, so the content behind it never changes and
 * one read per version and server process is enough. A failed read is not
 * kept, so the next view tries again.
 */

type PartType = keyof typeof ARTIFACT_KINDS | 'dataset' | 'dashboard'

export interface PackagePart {
    type: PartType
    /** German name of the kind, singular or plural to match `names`. */
    label: string
    /** The kind in the singular, for a row that names one of them. */
    one: string
    names: string[]
}

export interface PackageApi {
    name: string
    /** `OWS` for maps, `STA` for SensorThings, `CUSTOM`. */
    standard: string
    description?: string
}

/** What a person has once the package runs; in the order the page shows them. */
export type OutcomeKind = 'map' | 'dashboard' | 'map-service' | 'sensorthings' | 'table' | 'demo'

export interface PackageOutcome {
    kind: OutcomeKind
    names: string[]
}

export interface PackageContents {
    /** The parts in the order the data passes them, kinds present only. */
    parts: PackagePart[]
    apis: PackageApi[]
    /** The demo streams the package ships, as a person reads them; empty without demo data. */
    demoStreams: string[]
    connection: SourceConnection
    outcomes: PackageOutcome[]
}

/** `broker`: the install can set a broker address; otherwise the connection is entered in the portal. */
export type SourceConnection = 'broker' | 'database' | 'other'

function connectionOf(sources: UseCaseEntry['bundle']['dataSources']): SourceConnection {
    if (sources.some((source) => source.parameters?.some((parameter) => parameter.field === 'urls'))) return 'broker'
    return sources.some((source) => source.document.connectionType === 'sql') ? 'database' : 'other'
}

const DASHBOARD = { one: 'Dashboard', many: 'Dashboards', order: 99 }
// First: every other part belongs to a dataset or serves them, so the datasets frame the list.
const DATASET = { one: 'Datensatz', many: 'Datensätze', order: 0 }

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined)

/** The summary of an assembled package. Pure, so it can be tested without a network. */
export function summarisePackage(entry: UseCaseEntry): PackageContents {
    const { bundle } = entry
    const namesOf = (members: { name: string }[] | undefined) => (members ?? []).map((member) => member.name)
    const named: { type: PartType; names: string[] }[] = [
        { type: 'dataset', names: namesOf(bundle.dataSets) },
        { type: 'source', names: namesOf(bundle.dataSources) },
        { type: 'mapping', names: namesOf(bundle.mappings) },
        { type: 'structure', names: namesOf(bundle.dataStructures) },
        { type: 'pipeline', names: namesOf(bundle.pipelines) },
        { type: 'sink', names: namesOf(bundle.dataSinks) },
        { type: 'api', names: namesOf(bundle.apis) },
        { type: 'layer', names: (bundle.layers ?? []).map((layer) => text(layer.document.title) ?? layer.name) },
        { type: 'style', names: namesOf(bundle.styles) },
        { type: 'dashboard', names: (bundle.dashboards ?? []).map((dashboard) => dashboardTitle(dashboard.content)) },
    ]
    const kindOf = (type: PartType) => (type === 'dashboard' ? DASHBOARD : type === 'dataset' ? DATASET : ARTIFACT_KINDS[type])
    const parts = named
        .filter((part) => part.names.length > 0)
        .sort((a, b) => kindOf(a.type).order - kindOf(b.type).order)
        .map((part) => {
            const kind = kindOf(part.type)
            return { ...part, label: part.names.length === 1 ? kind.one : kind.many, one: kind.one }
        })

    const apis = (bundle.apis ?? []).map((api) => ({
        name: text(api.document.name) ?? 'API',
        standard: text(api.document.standard) ?? 'CUSTOM',
        description: text(api.document.description),
    }))
    const demoStreams = bundle.simulations.flatMap((simulation) =>
        isSqlSimulation(simulation)
            ? [simulation.label ?? simulation.sourceRef]
            : simulation.streams.map((stream) => stream.label ?? stream.name),
    )
    const namesOf = (type: PartType) => named.find((part) => part.type === type)?.names ?? []
    const sinks = (connectionType: string) =>
        bundle.dataSinks.filter((sink) => sink.document.connectionType === connectionType).map((sink) => text(sink.document.title) ?? 'Datensenke')
    const served = (standard: string) => apis.filter((api) => api.standard === standard).map((api) => api.name)
    const readings = served('STA')
    const outcomes: PackageOutcome[] = [
        { kind: 'map', names: namesOf('layer') },
        { kind: 'dashboard', names: namesOf('dashboard') },
        { kind: 'map-service', names: served('OWS') },
        { kind: 'sensorthings', names: readings.length > 0 ? readings : sinks('frost') },
        { kind: 'table', names: sinks('postgis') },
        { kind: 'demo', names: demoStreams },
    ]

    return {
        parts,
        apis: (bundle.apis ?? []).map((api) => ({
            name: api.name,
            standard: text(api.document.standard) ?? 'CUSTOM',
            description: text(api.description),
        })),
        demoStreams: bundle.simulations.flatMap((simulation) =>
            isSqlSimulation(simulation)
                ? [simulation.label ?? fedSource(bundle, simulation)?.name ?? simulation.sourceRef]
                : simulation.streams.map((stream) => stream.label ?? stream.name),
        ),
    }
}

/** A dashboard member's own title, from the one dashboard file of its export. */
function dashboardTitle(content: Record<string, unknown>): string {
    const files = content.files
    if (typeof files === 'object' && files !== null) {
        for (const [path, file] of Object.entries(files)) {
            if (path.startsWith('dashboards/') && typeof file === 'object' && file !== null) {
                const title = text((file as Record<string, unknown>).dashboard_title)
                if (title) return title
            }
        }
    }
    return 'Dashboard'
}

/** Whether the package behind a catalogue id brings demo data; no when it cannot be read. Never throws. */
export async function packageHasDemoData(entryId: string): Promise<boolean> {
    try {
        const entry = await resolveCatalogEntry(entryId)
        return entry !== undefined && !isDataStructureEntry(entry) && summarisePackage(entry).demoStreams.length > 0
    } catch {
        return false
    }
}

const cache = new Map<string, Promise<PackageContents | undefined>>()

/**
 * The contents of a pinned use case, or undefined when it has no package (a
 * described entry) or the package cannot be read right now. Never throws: the
 * detail page works without it and leaves the parts out.
 */
export function readPackageContents(summary: CatalogSummary): Promise<PackageContents | undefined> {
    const pin = summary.deploymentRef
    if (!pin) return Promise.resolve(undefined)
    const key = `${summary.id}@${summary.version}@${pin.url}@${pin.ref}@${pin.path}`
    const known = cache.get(key)
    if (known) return known

    const read = resolveCatalogEntry(summary.id)
        .then((entry) => (entry && !isDataStructureEntry(entry) ? summarisePackage(entry) : undefined))
        .catch(() => undefined)
        .then((contents) => {
            if (!contents) cache.delete(key)
            return contents
        })
    cache.set(key, read)
    return read
}
