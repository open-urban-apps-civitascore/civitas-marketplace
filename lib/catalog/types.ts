/**
 * Catalogue domain types, shared by the git-hosted catalogue (repo-list +
 * artifact repos on GitLab) and the local mock fixtures. The wire format of
 * both sources is identical by construction: the fixtures ARE packages in the
 * same format, assembled through the same code path (see assemble.ts), so
 * swapping sources never changes install behaviour.
 *
 * The package document itself is defined in lib/catalog/package-manifest. This
 * file holds what the assembly makes of it: the members with their names,
 * their identities and their references resolved.
 *
 * Identities (URNs): scope `standard` is the documented value for externally
 * authored models, which is exactly what a catalogue entry is. A package
 * states one kind of identity itself, the `$id` of a data structure. All
 * others are derived from the package id, the kind and the member's key
 * (`memberUrn` in lib/export/urn), with the same `deriveDisambiguator`
 * mechanism Model Forge uses for XÖV imports, so every instance computes the
 * identical identity and equal keys in other packages never collide.
 */

import type { DataSetDeclaration, InstallParameter } from '@/lib/catalog/package-manifest'
import type { Contact, Curation, Implementation, MediaItem, Organisation } from '@/lib/catalog/schema'
import type { Theme } from '@/lib/catalog/vocabulary'

export type {
    DataSetDeclaration,
    InstallParameter,
    MemberKind,
    PackageManifest,
    PackageMember,
} from '@/lib/catalog/package-manifest'

/**
 * Catalogue metadata for one installable entry — the "packaging".
 *
 * `id`: for datastructure entries this IS the artifact's logical CORE URN.
 * Use cases have no platform identity yet (the install-registry gap), so they
 * carry a marketplace-owned urn in a distinct scheme — never a fake CORE URN.
 */
export interface CatalogManifest {
    id: string
    type: 'datastructure' | 'usecase'
    displayName: string
    description: string
    version: string
    maintainer: string
    license: string
    keywords: string[]
}

/** What the members of an assembled package have in common. */
export interface BundledMember {
    /** The member's handle inside the package, from the manifest. */
    key: string
    /**
     * The member's identity inside the package: the `$id` of a data structure, derived for every
     * other kind. The receiving instance installs a copy under an identity of its own and keeps
     * this one as the origin of the copy.
     */
    urn: string
    name: string
    description?: string
}

/** A member that lives in one dataset of the package. */
export interface BundledDataSetMember extends BundledMember {
    /** The key of the dataset the member belongs to. */
    dataSet: string
}

/** A declared dataset. Its `urn` is what the installed copy keeps as its origin. */
export interface BundledDataSet extends DataSetDeclaration {
    urn: string
}

/** A bundled data structure: the opaque artifact, named by its own `title` and described by the manifest. */
export interface BundledDataStructure extends BundledMember {
    model: Record<string, unknown>
}

/**
 * A bundled data source: `connectionType`, `element` and the connector fields.
 * `element` names the payload structure, by key in the package and by `$id`
 * here. A source over HTTP has `apiCalls`: each has a `key`, and an `element`
 * of its own if its answer follows another structure.
 */
export interface BundledDataSource extends BundledMember {
    document: Record<string, unknown>
    /** Fields of `document` that are instance-local install parameters. */
    parameters?: InstallParameter[]
}

/**
 * A bundled mapping: `fields`, and the structures it reads and writes as
 * `source` and `target`, by key in the package and by `$id` here.
 */
export interface BundledMapping extends BundledDataSetMember {
    document: Record<string, unknown>
}

/**
 * A bundled data sink, the one storage of its type in the dataset:
 * `connectionType` (`postgis` | `frost`), and for PostGIS its `tables`. A table
 * has a `key`, a `name` in the database, and the structure of its rows as
 * `element`, resolved like a source's.
 */
export interface BundledDataSink extends BundledDataSetMember {
    document: Record<string, unknown>
}

/**
 * A bundled pipeline: its graph. The nodes name their siblings (`sourceRef`,
 * `lookupSourceRef`, `mappingRef`, `sinkRef`, `element`) by key in the package
 * and by `urn` here, because the platform resolves references by URN only. A
 * node that writes into a table names it by its key, `tableRef`, and a node that
 * reads an API call by its key, `apiCallRef`.
 */
export interface BundledPipeline extends BundledDataSetMember {
    model: Record<string, unknown>
}

/**
 * One field generator of a demo-data simulation. The vocabulary is the
 * simulator's own (src/types.ts there) — the catalogue transports it verbatim
 * rather than inventing a parallel one, so a bundled scenario can be sent to
 * `PUT /simulations/:id` and `POST /sample` without translation.
 */
export type GeneratorSpec =
    | { kind: 'constant'; value: unknown }
    | { kind: 'now' }
    | { kind: 'enum'; values: unknown[] }
    | { kind: 'randomWalk'; min: number; max: number; step: number; start?: number; integer?: boolean }
    | {
          kind: 'dailyProfile'
          min: number
          max: number
          peakHours: number[]
          noise?: number
          integer?: boolean
      }
    /** `${prefix}${n}`: the only kind that mints a unique key for a table. */
    | { kind: 'sequence'; prefix?: string; start?: number; padTo?: number }
    /** Stateless scatter, for coordinates. */
    | { kind: 'jitter'; center: number; spread: number; precision?: number }

/**
 * One publisher the simulator would run for this use case — one MQTT stream on
 * one topic, typically one measuring station. Field keys are dotted paths
 * (`pm25.value`), exactly as the simulator expands them into nested objects.
 */
export interface SimulationStream {
    /** Stream slug, unique within the simulation; part of the simulator id. */
    name: string
    /**
     * What a person reads in the simulator, e.g. "Zählstelle Promenade". Absent
     * means the slug made readable, which cannot restore an umlaut.
     */
    label?: string
    fields: Record<string, GeneratorSpec>
}

/**
 * A bundled demo-data scenario: which datasource it feeds, which class of the
 * SOURCE structure its messages instantiate, and the streams themselves.
 *
 * `messageClass` is a JSON pointer into the source structure — `#` for a
 * structure whose root is the message shape, `#/$defs/Messung` for a structure
 * that keeps its classes in $defs. The assembly validates every field path
 * against that class (required coverage + subset), so scenario and structure
 * cannot drift apart silently.
 *
 * `topicBase` names where the scenario publishes, and the assembly enforces
 * that it agrees with the datasource's subscription: an exact subscription
 * (`topicBase` verbatim) puts every stream on that one topic, a wildcard
 * subscription (`topicBase/+`) gives each stream its own subtopic. The actual
 * publish topic is derived from the SUBSCRIPTION at install time — the
 * datasource is the authority on where the platform listens. Broker URLs are
 * deliberately NOT part of this document — they are instance-local values
 * (the datasource carries the default, the install may override it).
 */
export interface BundledMqttSimulation {
    /** Absent means mqtt: every scenario published before SQL existed. */
    transport?: 'mqtt'
    /**
     * The key of the datasource this scenario feeds. While a share is being put together no key
     * exists yet, and this is the source's id on the platform (lib/export/simulations).
     */
    sourceRef: string
    /** JSON pointer to the message class inside the source structure. */
    messageClass: string
    topicBase: string
    intervalSeconds?: number
    streams: SimulationStream[]
}

/**
 * A scenario that fills a SQL table instead of publishing to a broker.
 *
 * The asymmetry with MQTT is the point, and it comes from D14: a broker needs
 * no preparation and keeps no history, while a table has to exist before
 * anything can read it, and nothing in CIVITAS ever creates it. So this
 * scenario describes the TABLE as well as the rows, and the generator owns
 * that table's lifetime — creating it, seeding it, and keeping it inside
 * `maxRows`.
 *
 * There are no streams: a table is one shape, not many. And there is no
 * address — the DSN the generator writes to is its own configuration, never
 * package content (a password has no business travelling in a catalogue
 * entry). Which table inside that database is named here; the datasource says
 * where the platform READS, and the generator compares the two database names
 * so a scenario cannot fill a table nobody looks at.
 */
export interface BundledSqlSimulation {
    transport: 'sql'
    sourceRef: string
    messageClass: string
    /** Column types and the UPSERT key; the key must be among the columns. */
    table: { columns: Record<string, string>; primaryKey?: string }
    fields: Record<string, GeneratorSpec>
    /**
     * `fillToLimit`: the table is filled to `maxRows` at start and nothing
     * follows — master data, such as a cadastre, exists whole rather than
     * growing. Absent means `interval`: `seedRows`, then `insertsPerTick`.
     */
    cadence?: 'interval' | 'fillToLimit'
    /** What a person reads in the simulator, e.g. "Baumkataster". Absent: the name of the datasource. */
    label?: string
    /** Written once at start-up, so the first read is never of an empty table. */
    seedRows?: number
    insertsPerTick?: number
    /** Mandatory: every pipeline run re-reads the whole table (D14). */
    maxRows: number
    intervalSeconds?: number
}

export type BundledSimulation = BundledMqttSimulation | BundledSqlSimulation

/** Narrowing helper — the absent `transport` of older scenarios means mqtt. */
export function isSqlSimulation(
    simulation: BundledSimulation,
): simulation is BundledSqlSimulation {
    return simulation.transport === 'sql'
}

/** The datasource a scenario of the package feeds. The assembly refuses a package where it is missing. */
export function fedSource(
    bundle: Pick<UseCaseEntry['bundle'], 'dataSources'>,
    simulation: BundledSimulation,
): BundledDataSource | undefined {
    return bundle.dataSources.find((source) => source.key === simulation.sourceRef)
}

export interface DataStructureEntry {
    manifest: CatalogManifest & { type: 'datastructure' }
    artifact: Record<string, unknown>
    /** What the manifest says about the structure itself. Without it, the package's description stands for both. */
    description?: string
}

/** A bundled dashboard: the member file as read. Its shape is checked when it is imported. */
export interface BundledDashboard {
    key: string
    content: Record<string, unknown>
    /** The key of the dataset the dashboard belongs to. */
    dataSet: string
}

/**
 * Whether the platform imports a bundled dashboard. Not yet: it ignores the content in the
 * request, so the dashboard would stay empty, and a dashboard it did not install blocks the
 * uninstall. Until then an install leaves dashboards out and says so.
 */
export const PLATFORM_IMPORTS_DASHBOARDS: boolean = false

/**
 * A named API of a dataset, in the form the platform's dataset endpoint takes
 * it: `slug` (the path segment of its route), `standard` (`OWS` for maps,
 * `STA` for SensorThings, `CUSTOM`) and optionally `version`. The platform
 * reads the description from the content, so the assembly puts the manifest's
 * there. The route itself is the platform's, created at release, so a package
 * never carries one.
 */
export interface BundledApi extends BundledDataSetMember {
    document: Record<string, unknown>
}

/** An SLD style: `sldContent` is the SLD XML as text. Its name is the one GeoServer knows it by. */
export interface BundledStyle extends BundledDataSetMember {
    document: Record<string, unknown>
}

/**
 * A map layer: the fields of the platform's layer endpoint (`title`,
 * `attribute`, `geometryColumnRef`, `cqlFilter`, `crs`, bounding boxes …). Its
 * name is the GeoServer layer name, and its description is put into the content
 * like an API's. `sinkRef`, `defaultStyleRef` and `alternativeStyleRefs` name
 * siblings by key in the package and by `urn` here; `tableRef` names the table
 * of the sink by its key.
 */
export interface BundledLayer extends BundledDataSetMember {
    document: Record<string, unknown>
}

export interface UseCaseEntry {
    manifest: CatalogManifest & { type: 'usecase' }
    bundle: {
        /** Zero, one or several datasets; their members name them by key. */
        dataSets: BundledDataSet[]
        dataStructures: BundledDataStructure[]
        dataSources: BundledDataSource[]
        mappings: BundledMapping[]
        dataSinks: BundledDataSink[]
        pipelines: BundledPipeline[]
        simulations: BundledSimulation[]
        dashboards?: BundledDashboard[]
        apis?: BundledApi[]
        styles?: BundledStyle[]
        layers?: BundledLayer[]
    }
}

export type CatalogEntry = DataStructureEntry | UseCaseEntry

/** Type guard: TypeScript cannot narrow on the nested manifest.type discriminant. */
export function isDataStructureEntry(entry: CatalogEntry): entry is DataStructureEntry {
    return entry.manifest.type === 'datastructure'
}

/**
 * Where a catalogue row's content lives: git repo + immutable pin. The pin is
 * `ref` — a full 40-hex commit SHA, the ONLY thing an install ever fetches.
 * `releaseTag` carries the upstream release name the SHA was curated from; it
 * exists for display and drift detection and is never used to fetch anything
 * (null when upstream has no release yet).
 */
export interface DeploymentRef {
    url: string
    ref: string
    releaseTag: string | null
    /** Folder inside the repo holding the content; '.' for the root. */
    path: string
}

/**
 * How a use case was realised in practice, by whom, at what cost — the part of
 * a catalogue entry that describes an implementation rather than shipping one.
 *
 * Deliberately ORTHOGONAL to installability. A packaged entry may carry it too
 * ("this is who runs it in production"), so there are not two kinds of row in
 * the schema, only one optional block. What decides installability stays
 * `deploymentRef` and nothing else.
 *
 * DEFINED IN `lib/catalog/schema`, not here: this block is the part of an
 * entry a municipality fills in itself, so its shape is a form contract before
 * it is a display type, and one definition has to serve the form, the export
 * writer, this parser and the catalogue's CI. Re-exported so the 17 modules
 * that already import from this file keep one place to look.
 */
export type {
    Contact,
    Curation,
    Implementation,
    MediaItem,
    Organisation,
    Reference,
    Resources,
} from '@/lib/catalog/schema'

/**
 * One row of the repo-list index: the catalogue manifest (everything the list
 * page renders — no per-entry fetch needed for browsing) plus the source
 * pointer the install resolves the package from. The duplication with the
 * package's own manifest is deliberate and VERIFIED: the install cross-checks
 * id and version between row and fetched manifest and refuses on mismatch.
 */
export interface CatalogSummary extends CatalogManifest {
    /** Code of the organisation `maintainer` names, see {@link Organisation}. */
    maintainerOrg?: string
    /**
     * Absent for local mock fixtures (which need no fetch), for tombstoned rows
     * whose historical pin data is deliberately not parsed, and for DESCRIBED
     * entries — those document an implementation running elsewhere and have
     * nothing to fetch. Presence of this field is the single test for
     * installability; nothing else decides it.
     */
    deploymentRef?: DeploymentRef
    /**
     * How this was realised in practice. On a described entry it carries the
     * whole substance and its `reference` is what marks the row as deliberately
     * pin-less; on a packaged entry it is extra context about a real
     * deployment. See {@link Implementation}.
     */
    implementation?: Implementation
    /**
     * Subject areas, from a closed vocabulary — the catalogue's primary facet.
     * Separate from `keywords`, which is free text and carries technical tags
     * (`frost`, `sql`): one list doing both jobs is how the live data ended up
     * offering `Umwelt` and `umwelt` as two different filter options.
     */
    themes?: Theme[]
    /** Who to contact about this entry — modelled on `dcat:contactPoint`. */
    contact?: Contact
    /**
     * How closely we checked it (D11) — the same block add-on rows carry, so
     * the whole catalogue speaks one trust vocabulary. Absent means unreviewed.
     */
    curation?: Curation
    /** Screenshots of the running thing, supplied by the operating municipality. */
    media?: MediaItem[]
    /** Tombstone: entry withdrawn — hidden from the catalogue, never deleted. */
    revoked?: boolean
    revokedReason?: string
}

/**
 * A deployable infrastructure add-on (NodeRed, Airflow, …) — a separate
 * top-level catalogue section, NOT a bundle member. Add-ons are installed
 * operator-side (GitOps) via their `deploymentRef`; the marketplace only
 * lists them. Shape unchanged from catalogue schema v1.
 */
export interface AddonEntry {
    id: string
    name: string
    description: string
    author: string
    /** Code of the organisation `author` names. */
    authorOrg?: string
    categories: string[]
    repository?: string
    iconUrl?: string
    licenses?: { addon?: string; tool?: string }
    compatibility: { coreVersion: string; branch?: string; lastUpdated?: string }[]
    requiredCapabilities?: string[]
    /**
     * `ref` pins the package to an immutable version: a full 40-hex commit
     * SHA — the only thing an install ever fetches. `releaseTag` carries the
     * upstream release name for display and drift detection (never fetched);
     * null when upstream has no release. Absent `ref`: listable, not
     * installable.
     */
    deploymentRef: {
        type: string
        url: string
        chartName?: string
        path?: string
        ref?: string
        releaseTag?: string | null
    }
    /** Longer text; `description` stays the one-sentence summary a card shows. */
    details?: string
    documentation?: string
    wrappedTool?: { name: string; homepage?: string }
    /**
     * Present together with `deploymentRef.ref` and `curation` on an entry the
     * marketplace may propose for installation — see lib/addon-catalog.
     */
    install?: { componentName: string; subdomain: string }
    /** One trust vocabulary for the whole catalogue (D11) — see {@link Curation}. */
    curation?: Curation
    deprecated?: { reason: string; successorId?: string }
    revoked?: boolean
    revokedReason?: string
}

/**
 * The repo-list index (`index.json` in the catalogue repo) — the entire
 * catalogue in one git-hosted file, F-Droid model. `version` is the content
 * version of the whole index (SemVer, bumped on every merge); `updatedAt` is
 * its ISO-8601 timestamp.
 */
export interface RepoListIndex {
    version: string
    updatedAt: string
    addons: AddonEntry[]
    useCases: CatalogSummary[]
    dataStructures: CatalogSummary[]
    organisations: Organisation[]
}

/** Freshness metadata for the "catalogue as of …" hint in the UI. */
export interface CatalogMeta {
    /** Content version of the served index ("fixtures" in mock mode). */
    version: string
    fetchedAt: Date
    origin: 'remote' | 'mock' | 'unconfigured' | 'unreachable'
    /** true = not live: last-known-good, unconfigured, or unreachable. */
    stale: boolean
    /** GitLab asked to wait until then. */
    pausedUntil?: Date
}
