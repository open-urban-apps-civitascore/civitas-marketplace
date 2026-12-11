/**
 * Pure helpers for the install payloads. Separate from `install-actions.ts` because that file is
 * a `'use server'` module, where every export must be an async server action — a synchronous
 * helper cannot live there, and a pure function is worth testing on its own.
 */

import type { NoticeTone } from '@/components/ui/notice'
import {
    isDataStructureEntry,
    type BundledDataSetMember,
    type BundledMember,
    type CatalogEntry,
    type UseCaseEntry,
} from '@/lib/catalog/types'
import { installedDataSets } from '@/lib/installation-dataset'

/**
 * The portal caps every description at this length: `MAX_DESCRIPTION_LENGTH` in its
 * `types/common.ts`, applied as `z.string().trim().max(…)` to structures, sources and datasets
 * alike. It is a frontend rule — the API stores an over-long text without complaint, so the
 * problem only surfaces later, when the edit form refuses to save until someone rewrites text
 * they did not author.
 *
 * Because the constant is portal-wide rather than per-form, every description this app sends
 * goes through the clamp, not just the fields whose forms are known to enforce it today.
 */
export const DESCRIPTION_MAX_LENGTH = 150

/**
 * Fits a catalogue description into the portal's description field.
 *
 * The catalogue's own text is the right length for the catalogue, and the package's manifest keeps
 * it in full. Shortening the fixtures to suit one downstream field would degrade the place the
 * text was written for, so the cut happens here, at the seam where catalogue form is translated
 * into portal wire form.
 *
 * A non-string description is dropped rather than coerced: the connector documents are untyped
 * JSON, and a number or object in that slot is an authoring error, not a description.
 */
export function clampDescription(text: unknown): string | undefined {
    if (typeof text !== 'string') return undefined
    // The portal trims before it measures, so the clamp has to measure the same string.
    const trimmed = text.trim()
    if (trimmed.length <= DESCRIPTION_MAX_LENGTH) return trimmed

    // The ellipsis counts toward the limit — it is what tells the reader the text continues
    // somewhere (in the package's manifest).
    const head = trimmed.slice(0, DESCRIPTION_MAX_LENGTH - 1)
    const lastSpace = head.lastIndexOf(' ')
    // Cutting mid-word reads like corruption; cutting at a word boundary reads like an excerpt.
    // A text with no space at all in that range has no boundary to honour and is cut hard.
    const cut = lastSpace > 0 ? head.slice(0, lastSpace) : head
    // Trailing punctuation before an ellipsis ("Kontext —…") reads like a typo.
    return `${cut.replace(/[\s,;:—–-]+$/u, '')}…`
}

/**
 * Applies the user's broker URL to every bundled datasource that DECLARES
 * `urls` as an install parameter — and only to those. The manifest decides
 * which connector fields are instance-local; a blanket rewrite would let the
 * install dialog reach into fields the package never offered for override.
 */
export function applyDeclaredUrlOverride<
    T extends { document: Record<string, unknown>; parameters?: { field: string }[] },
>(dataSources: T[], brokerUrl: string): T[] {
    const url = brokerUrl.trim()
    if (!url) return dataSources
    return dataSources.map((source) =>
        source.parameters?.some((parameter) => parameter.field === 'urls')
            ? { ...source, document: { ...source.document, urls: [url] } }
            : source,
    )
}

/**
 * The broker URL an install applies to the datasources that declare `urls` as
 * an install parameter. 'custom' is the user's address. 'demo' points the
 * NiFi subscription at the broker the simulator publishes to — but from the
 * PLATFORM's perspective, which is why this is DEMO_DATASOURCE_BROKER_URL and
 * deliberately NOT SIMULATOR_BROKER_URL: the two describe the same broker from
 * two networks. Locally the simulator publishes from the host
 * (tcp://localhost:1884) while NiFi subscribes inside the compose network
 * (the package default tcp://civitas-mosquitto:1883 — so the variable stays
 * UNSET locally and the default stands). On a cluster both perspectives
 * coincide and both variables carry the same in-cluster DNS name. The value
 * must use the `tcp://` scheme: NiFi's MQTT processors reject `mqtt://`.
 */
export function resolveBrokerOverride(
    mode: 'demo' | 'custom' | 'later',
    customBrokerUrl: string,
    demoDatasourceBrokerUrl: string | undefined,
): string {
    if (mode === 'custom') return customBrokerUrl.trim()
    if (mode === 'demo') return demoDatasourceBrokerUrl?.trim() ?? ''
    return ''
}

/**
 * Splits a connection string into the three fields a datasource document keeps
 * apart. Credentials do not stay in the address: `password` is a field the
 * platform encrypts before the registry sees it, and an address carrying
 * `user:pass@` would hand them over in clear instead.
 *
 * Returns undefined for anything unparseable, so a mistyped setting leaves the
 * package default standing rather than writing half an address.
 */
export function splitConnectionString(
    connectionString: string,
): { dsn: string; user?: string; password?: string } | undefined {
    const raw = connectionString.trim()
    if (!raw) return undefined
    let parsed: URL
    try {
        parsed = new URL(raw)
    } catch {
        return undefined
    }
    let user: string
    let password: string
    try {
        user = decodeURIComponent(parsed.username)
        password = decodeURIComponent(parsed.password)
    } catch {
        // A bare '%' in the credentials (a password like '50%off' written without
        // encoding) parses as a URL but does not decode. Treated like any other
        // unparseable setting: no override, rather than a failed install.
        return undefined
    }
    parsed.username = ''
    parsed.password = ''
    return {
        dsn: parsed.toString(),
        ...(user ? { user } : {}),
        ...(password ? { password } : {}),
    }
}

/**
 * The SQL counterpart of {@link applyDeclaredUrlOverride}: applies a connection
 * string to every bundled datasource that DECLARES the matching field as an
 * install parameter, and only to those. Same rule as the broker — the manifest
 * decides which connector fields are instance-local.
 *
 * Each of `dsn`, `user` and `password` is written only where the package
 * offered it, so a package that asks for an address but keeps its own user
 * still gets its user.
 */
export function applyDeclaredDsnOverride<
    T extends { document: Record<string, unknown>; parameters?: { field: string }[] },
>(dataSources: T[], connectionString: string): T[] {
    const parts = splitConnectionString(connectionString)
    if (!parts) return dataSources
    return dataSources.map((source) => {
        const declares = (field: string) =>
            source.parameters?.some((parameter) => parameter.field === field) ?? false
        if (!declares('dsn')) return source
        return {
            ...source,
            document: {
                ...source.document,
                dsn: parts.dsn,
                ...(parts.user && declares('user') ? { user: parts.user } : {}),
                ...(parts.password && declares('password') ? { password: parts.password } : {}),
            },
        }
    })
}

/**
 * The connection string an install applies to the datasources that declare
 * `dsn` as an install parameter. Only 'demo' resolves to anything: it points
 * the platform at the database the demo generator writes to, so the SQL half
 * of a demo install needs no typing — exactly as 'demo' already does for the
 * broker.
 *
 * The generator compares DATABASE NAMES before it writes (D14). Its own
 * DEMO_DB_DSN and this setting must therefore name the same database, which is
 * why this is the platform's view of the SAME address rather than a second
 * database.
 *
 * 'custom' and 'later' resolve to nothing on purpose: pointing the platform at
 * an operator's own database is the deferred case in D14, and it needs stored
 * install parameters and a decision about the generator's write reach. Until
 * then the package default stands and the address is edited in the portal.
 */
export function resolveDsnOverride(
    mode: 'demo' | 'custom' | 'later',
    demoDatasourceDbDsn: string | undefined,
): string {
    return mode === 'demo' ? (demoDatasourceDbDsn?.trim() ?? '') : ''
}

/**
 * Where a member came from, as the description of last resort.
 *
 * The platform requires a description on structures, sources and datasets, and the portal's edit
 * form refuses to save without one. A member that ships none would fail the whole install over a
 * missing sentence, so it gets the one statement that is true for every member of every package:
 * which package and version it came from. Short by construction.
 */
export function versionProvenance(displayName: string, version: string): string {
    const line = `Aus Paket ${displayName} ${version}`
    if (line.length <= DESCRIPTION_MAX_LENGTH) {
        return line
    }
    // A pathologically long package name must not reintroduce the invalid-form state this
    // function exists to prevent: the version stays, the name gives way.
    const room = DESCRIPTION_MAX_LENGTH - `Aus Paket … ${version}`.length
    return `Aus Paket ${displayName.slice(0, Math.max(0, room))}… ${version}`
}

/** The kinds of member the platform installs, in the spelling its API reads. */
export type PackageMemberKind =
    | 'datastructure'
    | 'datasource'
    | 'dataset'
    | 'api'
    | 'mapping'
    | 'datasink'
    | 'pipeline'
    | 'style'
    | 'layer'

export interface PackageMemberRequest {
    kind: PackageMemberKind
    /**
     * The member's identity inside the package. The receiving instance mints its own and keeps
     * this one as the origin of the copy; siblings use it to refer to one another.
     */
    urn: string
    name: string
    description?: string
    content: Record<string, unknown>
    /**
     * The identity of the dataset member this member belongs to. Set for the members that live
     * in a dataset (api, mapping, datasink, pipeline, style, layer), never for the shared ones.
     */
    dataSetRef?: string
}

/** The body of `POST /v1/use-cases`. */
export interface InstallationRequest {
    /** Where sources and the dataset are created. Instance knowledge, so never package content. */
    datapoolId?: string
    package: {
        id: string
        version: string
        title: string
        members: PackageMemberRequest[]
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The identity a dataset of the package carries in the install request, by its key. The platform
 * records it as the `origin` of the dataset's line, so the installed dataset of a key is found by
 * it (for the dashboards, which the marketplace hands over per dataset after the install).
 */
export function dataSetIdentity(entry: UseCaseEntry, key: string): string {
    const dataSet = entry.bundle.dataSets.find((candidate) => candidate.key === key)
    // The assembly refuses a package whose members name an undeclared dataset.
    if (!dataSet) throw new Error(`${entry.manifest.id}: dataset '${key}' is not declared`)
    return dataSet.urn
}

/**
 * A part of a member, the table of a storage or the API call of a source, goes by its key in the
 * package. In the request that key is an id: `id` at the part itself, `tableId` or `apiCallId` at the
 * node and the layer that name it. The platform gives the part an id of its own and binds the ones
 * that name it.
 */
function contentWithParts(content: Record<string, unknown>, field: 'tables' | 'apiCalls'): Record<string, unknown> {
    const parts = content[field]
    if (!Array.isArray(parts)) return content
    return { ...content, [field]: parts.map(({ key, ...part }: Record<string, unknown>) => ({ id: key, ...part })) }
}

const withPartId = ({ tableRef, apiCallRef, ...content }: Record<string, unknown>): Record<string, unknown> => ({
    ...content,
    ...(tableRef === undefined ? {} : { tableId: tableRef }),
    ...(apiCallRef === undefined ? {} : { apiCallId: apiCallRef }),
})

function pipelineContent(model: Record<string, unknown>): Record<string, unknown> {
    if (!Array.isArray(model.nodes)) return model
    return { ...model, nodes: model.nodes.map((node: unknown) => (isRecord(node) ? withPartId(node) : node)) }
}

/**
 * Translates a catalogue entry into the platform's installation request.
 *
 * The assembly (lib/catalog/assemble) has checked the package and resolved it: every member carries
 * its identity, and every reference is the identity of the member it names. What is left is the
 * wire form. The request is one flat list: each dataset is a member itself, and the members that
 * live in a dataset name it by identity (`dataSetRef`). The platform binds every reference to the
 * copy it makes.
 */
export function buildInstallationRequest(
    entry: CatalogEntry,
    datapoolId?: string,
): InstallationRequest {
    const header = {
        id: entry.manifest.id,
        version: entry.manifest.version,
        title: entry.manifest.displayName,
    }
    const provenance = versionProvenance(entry.manifest.displayName, entry.manifest.version)

    /** Structures, sources and datasets: shared by the package, and refused without a description. */
    const shared = (
        kind: PackageMemberKind,
        { urn, name, description }: Pick<BundledMember, 'urn' | 'name' | 'description'>,
        content: Record<string, unknown>,
    ): PackageMemberRequest => ({ kind, urn, name, description: clampDescription(description) || provenance, content })

    if (isDataStructureEntry(entry)) {
        // A structure on its own belongs to no datapool, so none is sent even if one was chosen.
        const { id, displayName } = entry.manifest
        const description = entry.description ?? entry.manifest.description
        return {
            package: {
                ...header,
                members: [shared('datastructure', { urn: id, name: displayName, description }, entry.artifact)],
            },
        }
    }

    const { bundle } = entry
    /** The members that live in a dataset; they may go without a description. */
    const owned = (
        kind: PackageMemberKind,
        member: BundledDataSetMember,
        content: Record<string, unknown>,
    ): PackageMemberRequest => {
        const description = clampDescription(member.description)
        return {
            kind,
            urn: member.urn,
            name: member.name,
            ...(description ? { description } : {}),
            content,
            dataSetRef: dataSetIdentity(entry, member.dataSet),
        }
    }
    const members = [
        ...bundle.dataStructures.map((structure) => shared('datastructure', structure, structure.model)),
        ...bundle.dataSources.map((source) => shared('datasource', source, contentWithParts(source.document, 'apiCalls'))),
        // Publishing as open data is the operator's decision, never a package default.
        ...bundle.dataSets.map((dataSet) => shared('dataset', dataSet, { openDataAccess: false })),
        ...(bundle.apis ?? []).map((api) => owned('api', api, api.document)),
        ...bundle.mappings.map((mapping) => owned('mapping', mapping, mapping.document)),
        ...bundle.dataSinks.map((sink) => owned('datasink', sink, contentWithParts(sink.document, 'tables'))),
        ...bundle.pipelines.map((pipeline) => owned('pipeline', pipeline, pipelineContent(pipeline.model))),
        ...(bundle.styles ?? []).map((style) => owned('style', style, style.document)),
        ...(bundle.layers ?? []).map((layer) => owned('layer', layer, withPartId(layer.document))),
    ]
    return { ...(datapoolId ? { datapoolId } : {}), package: { ...header, members } }
}

/**
 * What `POST /v1/use-cases` answers, and `GET /v1/use-cases/{id}` returns later: the use case
 * and one line per artifact it made. The datasets are lines too (`DATA_SET`), not fields of the
 * use case: read them with installedDataSets.
 */
export interface InstallationReceipt {
    id?: string
    packageId?: string
    packageVersion?: string
    artifacts?: InstalledArtifactLine[]
}

export interface InstalledArtifactLine {
    artifactType?: string
    name?: string
    /** Logical CORE URN of the copy on this instance. */
    urn?: string
    /** The portal's id for the copy, where the artifact type has one. */
    shellId?: string
    /** The URN the artifact carried in the package: the link back to the bundle member. */
    origin?: string
    action?: string
}

const SUMMARY_KINDS: [artifactType: string, label: string, always: boolean][] = [
    ['DATA_STRUCTURE', 'Struktur(en)', true],
    ['DATA_SOURCE', 'Quelle(n)', true],
    ['MAPPING', 'Mapping(s)', true],
    ['DATA_SINK', 'Senke(n)', true],
    ['DATA_SINK_TABLE', 'Tabelle(n)', false],
    ['PIPELINE', 'Pipeline(s)', true],
    ['NAMED_API', 'API(s)', false],
    ['STYLE', 'Stil(e)', false],
    ['LAYER', 'Kartenebene(n)', false],
]

/**
 * The install feedback, counted from the artifact lines the platform recorded. Every core kind is
 * named, including the ones that came out as zero: a summary that reports three kinds reads as
 * full success while staying silent about the two that decide whether a release deploys anything.
 * Tables and the kinds of a map only where a package has them: many have none, and four zeros
 * would read as something missing.
 */
export function summarizeInstallation(receipt: InstallationReceipt, fallbackName: string): string {
    const lines = receipt.artifacts ?? []
    const count = (artifactType: string) =>
        lines.filter((line) => line.artifactType === artifactType).length

    if (count('DATA_SET') === 0) {
        const structure = lines.find((line) => line.artifactType === 'DATA_STRUCTURE')
        const urn = structure?.urn ? ` · ${structure.urn}` : ''
        return `Datenstruktur „${structure?.name ?? fallbackName}“ angelegt${urn}`
    }
    const counts = SUMMARY_KINDS.filter(([type, , always]) => always || count(type) > 0)
        .map(([type, label]) => `${count(type)} ${label}`)
        .join(' · ')
    const dataSets = installedDataSets(lines)
    const names = dataSets.map((dataSet) => `„${dataSet.name ?? fallbackName}“`).join(', ')
    const head = dataSets.length === 1 ? `Dataset ${names}` : `${dataSets.length} Datasets ${names}`
    return `${head} als Entwurf angelegt · ${counts}`
}

/** What an install made, one entry per kind, for the success view. */
export interface ArtifactCount {
    count: number
    label: string
}

const COUNTED_KINDS: [artifactType: string, singular: string, plural: string, always: boolean][] = [
    // First, and always: a package brings 0, 1 or several datasets, and how many is news.
    ['DATA_SET', 'Datensatz', 'Datensätze', true],
    ['DATA_STRUCTURE', 'Struktur', 'Strukturen', true],
    ['DATA_SOURCE', 'Quelle', 'Quellen', true],
    ['MAPPING', 'Mapping', 'Mappings', true],
    ['DATA_SINK', 'Senke', 'Senken', true],
    ['DATA_SINK_TABLE', 'Tabelle', 'Tabellen', false],
    ['PIPELINE', 'Pipeline', 'Pipelines', true],
    ['NAMED_API', 'API', 'APIs', false],
    ['STYLE', 'Stil', 'Stile', false],
    ['LAYER', 'Kartenebene', 'Kartenebenen', false],
]

/**
 * The same counting as summarizeInstallation, as data: the core kinds always
 * (a zero there is news), tables and the kinds of a map only where there are some.
 */
export function artifactCounts(receipt: InstallationReceipt): ArtifactCount[] {
    const lines = receipt.artifacts ?? []
    return COUNTED_KINDS.flatMap(([type, singular, plural, always]) => {
        const count = lines.filter((line) => line.artifactType === type).length
        return always || count > 0 ? [{ count, label: count === 1 ? singular : plural }] : []
    })
}

/**
 * How a follow-up of an install turned out, in the message tones (design
 * system §4.4): done, a fact without anything to do, or something that did not
 * work. Set where the follow-up is made, never read from its words.
 */
export type StepTone = Extract<NoticeTone, 'success' | 'neutral' | 'warn'>

/** One follow-up remark (datapool, release, demo data, dashboard) as its maker wrote it. */
export interface InstallRemark {
    tone: StepTone
    text: string
}

/** One follow-up of an install, as the success view shows it. */
export interface InstallStep extends InstallRemark {
    link?: { label: string; href: string }
}

/** A remark as a step: an address in its text (a dashboard's) becomes the step's link. */
export function installStep({ tone, text }: InstallRemark): InstallStep {
    const url = text.match(/https?:\/\/\S+/)?.[0]
    if (!url) return { tone, text }
    return {
        tone,
        text: text.replace(`: ${url}`, '').replace(url, '').replace(/\s+/g, ' ').trim(),
        link: { label: 'Öffnen', href: url },
    }
}

/**
 * What a failed response says. The backend answers with an RFC 9457 problem whose `detail` is the
 * actionable sentence. The gateway policy answers a denied request with its bare reason
 * (`permission_denied`, `unknown_endpoint`) as the whole body. Anything longer than a reason, an
 * HTML error page for instance, is nobody's message and is ignored.
 */
export function readFailure(body: string): { detail?: string; reason?: string } {
    let parsed: unknown
    try {
        parsed = JSON.parse(body)
    } catch {
        parsed = body.trim()
    }
    if (typeof parsed === 'string') {
        return parsed && parsed.length <= 80 ? { reason: parsed } : {}
    }
    if (!isRecord(parsed)) return {}
    return {
        ...(typeof parsed.detail === 'string' && parsed.detail ? { detail: parsed.detail } : {}),
        ...(typeof parsed.reason === 'string' && parsed.reason ? { reason: parsed.reason } : {}),
    }
}

export interface FailureDescription {
    status: 'conflict' | 'invalid' | 'error'
    detail: string
}

/**
 * A route the platform does not serve. Behind the gateway that is a 403 with the reason
 * `unknown_endpoint`, without it a 405 or a 404 that carries no problem of its own. A 404 WITH a
 * detail is the backend naming something it looked for, which is a different answer.
 */
function isUnservedRoute(
    httpStatus: number,
    failure: { detail?: string; reason?: string },
): boolean {
    return (
        httpStatus === 405 ||
        (httpStatus === 403 && failure.reason === 'unknown_endpoint') ||
        (httpStatus === 404 && !failure.detail)
    )
}

function describeFailure(
    httpStatus: number,
    statusText: string,
    body: string,
    sentences: { unserved: string; denied: string },
): FailureDescription {
    const failure = readFailure(body)
    const said = failure.detail ?? failure.reason ?? `${httpStatus} ${statusText}`.trim()
    if (httpStatus === 409) return { status: 'conflict', detail: said }
    if (httpStatus === 400) return { status: 'invalid', detail: said }
    if (isUnservedRoute(httpStatus, failure)) return { status: 'error', detail: sentences.unserved }
    if (httpStatus === 403 && failure.reason === 'permission_denied') {
        return { status: 'error', detail: sentences.denied }
    }
    return { status: 'error', detail: said }
}

export function describeInstallFailure(
    httpStatus: number,
    statusText: string,
    body: string,
): FailureDescription {
    return describeFailure(httpStatus, statusText, body, {
        unserved:
            'Diese Plattform-Version bietet die Installation von Paketen nicht an (POST /v1/use-cases).',
        // The gateway does not say which permission is missing, and the route of
        // some platform versions requires DATASTRUCTURE_CREATE as well.
        denied: 'Zugriff verweigert: Ihrer Rolle fehlt eine Berechtigung für diese Installation. Prüfen Sie USECASE_CREATE und DATASTRUCTURE_CREATE.',
    })
}

/**
 * Why a datapool the install was to create could not be created. Prefixed, because the install
 * shows it in place of its own outcome and the user must see that nothing was installed yet.
 */
export function describeDatapoolCreateFailure(
    httpStatus: number,
    statusText: string,
    body: string,
): FailureDescription {
    const failure = describeFailure(httpStatus, statusText, body, {
        unserved: 'Diese Plattform-Version bietet das Anlegen von Datenpools nicht an (POST /v1/datapools).',
        denied: 'Ihrer Rolle fehlt das Recht, Datenpools anzulegen. Wählen Sie einen bestehenden Datenpool oder lassen Sie einen im Portal anlegen.',
    })
    return { ...failure, detail: `Datenpool nicht angelegt, nichts installiert: ${failure.detail}` }
}

/** What the release chain (lib/release-chain.ts) refuses at, before the dataset's own two steps. */
const ARTIFACT_RELEASE_STEPS = {
    version: { label: 'Version einer Datenstruktur', right: 'Datenstrukturen' },
    source: { label: 'Datenquelle', right: 'Datenquellen' },
} as const

/**
 * The summary segment for a release after install that did not go through. Which step refused
 * decides what is left: a refused version or source leaves the dataset a draft with part of what
 * it needs released, a refused stage leaves the draft, a refused release a dataset that is already
 * staged (READY). The portal continues from any of them. With several datasets the segment names
 * the one whose release it is about.
 */
export function describeReleaseFailure(
    step: 'version' | 'source' | 'stage' | 'release',
    httpStatus: number,
    statusText: string,
    body: string,
    dataSetName?: string,
): string {
    const failure = readFailure(body)
    const artifact = step === 'stage' || step === 'release' ? undefined : ARTIFACT_RELEASE_STEPS[step]
    const said =
        httpStatus === 403 && failure.reason === 'permission_denied'
            ? `Ihrer Rolle fehlt das Recht, ${artifact?.right ?? 'Datensätze'} freizugeben`
            : (failure.detail ?? failure.reason ?? `${httpStatus} ${statusText}`.trim())
    const of = dataSetName ? ` von „${dataSetName}“` : ''
    if (artifact) {
        return ` · Freigabe${of} NICHT gestartet, ${artifact.label} abgelehnt (${httpStatus}): ${said.replace(/\.+$/, '')}. Der Datensatz bleibt ein Entwurf, was noch fehlt, lässt sich im Portal freigeben`
    }
    const left = step === 'stage' ? 'Der Datensatz bleibt ein Entwurf' : 'Der Datensatz ist bereit zur Freigabe'
    return ` · Freigabe${of} NICHT gestartet (${httpStatus}): ${said.replace(/\.+$/, '')}. ${left}, freigeben lässt er sich im Portal`
}

export function describeUninstallFailure(
    httpStatus: number,
    statusText: string,
    body: string,
): FailureDescription {
    return describeFailure(httpStatus, statusText, body, {
        unserved:
            'Diese Plattform-Version kann Installationen noch nicht deinstallieren. Die angelegten Artefakte lassen sich im Portal einzeln entfernen.',
        denied: 'Zugriff verweigert: Ihrer Rolle fehlt das Recht, Installationen zu entfernen.',
    })
}
