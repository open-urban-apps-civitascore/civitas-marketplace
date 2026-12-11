import Link from 'next/link'
import { LayoutList } from 'lucide-react'

import { InstallationSection } from '@/components/catalog/installation-section'
import { InstallationModal } from '@/components/installed/installation-modal'
import { NewInstallation } from '@/components/installed/new-installation'
import { SimulatorPanel } from '@/components/installed/simulator-panel'
import { StartDemoDataRow } from '@/components/installed/start-demo-data'
import { UninstallButton, UninstallNotice, UninstallScope } from '@/components/installed/uninstall-button'
import { Notice } from '@/components/ui/notice'
import { packageHasDemoData } from '@/lib/catalog/package-contents'
import {
    installationTitle,
    partitionInstallations,
    readAllInstallations,
    recordsArtifactActions,
} from '@/lib/installation-list'
import { loadInstallationView } from '@/lib/installation-view'
import { datasetHref } from '@/lib/portal-links'
import { getAccessToken, requireSession } from '@/lib/session'
import { isSimulatorConfigured, listSimulations, type SimulationStatus } from '@/lib/simulator/client'
import { streamsOfInstallation } from '@/lib/simulator/registration'
import { simulatorUiUrl } from '@/lib/simulator/ui-links'
import { supersetConfig } from '@/lib/superset/client'
import { uninstallSummary } from '@/lib/uninstall-summary'

interface InstalledArtifactRow {
    artifactType:
        | 'DATA_STRUCTURE'
        | 'DATA_SOURCE'
        | 'MAPPING'
        | 'DATA_SET'
        | 'DATA_SINK'
        | 'DATA_SINK_TABLE'
        | 'PIPELINE'
        | 'NAMED_API'
        | 'STYLE'
        | 'LAYER'
        | string
    name?: string
    shellId?: string
    /** The identity this instance minted for its copy. */
    urn?: string
    /** The identity the member carried inside the package it came from. */
    origin?: string
    /** What the install did with it. Absent where the platform does not record it. */
    action?: 'CREATED' | 'REUSED' | string
}

interface InstallationRow {
    id: string
    createdAt: string
    /** Set when the installation was uninstalled; the record stays as history. */
    uninstalledAt?: string | null
    /** The id of the installed package: the catalogue id of the entry. */
    packageId?: string
    packageVersion?: string
    createdBy?: string
    artifacts: InstalledArtifactRow[]
}

const ARTIFACT_TYPE_LABELS: Record<string, string> = {
    DATA_STRUCTURE: 'Datenstruktur',
    DATA_SOURCE: 'Datenquelle',
    MAPPING: 'Mapping',
    DATA_SET: 'Dataset',
    DATA_SINK: 'Datensenke',
    DATA_SINK_TABLE: 'Tabelle',
    PIPELINE: 'Pipeline',
    NAMED_API: 'API',
    STYLE: 'Stil',
    LAYER: 'Kartenebene',
}

const ACTION_LABELS: Record<string, string> = {
    CREATED: 'neu angelegt',
    REUSED: 'wiederverwendet',
}

const NO_VALUE = '-'

const dateFormat = new Intl.DateTimeFormat('de-DE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Europe/Berlin',
})

/**
 * The installation's simulator panel - or, when none of its demo data runs,
 * the row to start it. Only for a package that brings demo data: an
 * installation of one without it has nothing to start.
 */
async function InstallationSimulator({
    simulations,
    installationId,
    catalogEntryId,
    simulatorUiBase,
}: {
    simulations: SimulationStatus[]
    installationId: string
    catalogEntryId?: string
    simulatorUiBase?: string
}) {
    const streams = streamsOfInstallation(simulations, installationId)
    if (streams.length > 0) {
        return (
            <SimulatorPanel
                installationId={installationId}
                initialStreams={streams}
                simulatorUiUrl={simulatorUiBase}
            />
        )
    }
    if (!catalogEntryId || !(await packageHasDemoData(catalogEntryId))) return null
    return <StartDemoDataRow installationId={installationId} catalogEntryId={catalogEntryId} />
}

/**
 * One installation: its header with the uninstall button or the time of the
 * uninstall, the simulator panel of an active installation, and one line per
 * artifact.
 */
function InstallationCard({
    installation,
    simulations,
    simulatorLive,
    simulatorUiBase,
    isNew = false,
}: {
    installation: InstallationRow
    simulations: SimulationStatus[]
    simulatorLive: boolean
    simulatorUiBase?: string
    /** Just installed. */
    isNew?: boolean
}) {
    const showsActions = recordsArtifactActions(installation.artifacts)

    return (
        <div className="overflow-hidden rounded-xl border bg-card">
            <UninstallScope>
                {/* Two columns from sm up; the name keeps 16rem. An uninstall's result spans both, beneath the buttons. */}
                <div className="grid gap-x-4 gap-y-2 border-b bg-muted/50 px-4 py-3 sm:grid-cols-[minmax(16rem,1fr)_auto] sm:items-start">
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                        <span className="font-medium text-foreground">
                            {installationTitle(installation)}
                        </span>
                        {isNew && <span className="rounded bg-success/10 px-1.5 py-0.5 text-xs font-medium text-success dark:bg-success/20">Neu</span>}
                        {/* Packages the assistant generated carry their own id prefix (lib/assistant/usecase). */}
                        {installation.packageId?.startsWith('urn:openurbanapps:usecase:assistent-') && (
                            <span className="rounded-md bg-violet-500/10 px-1.5 py-0.5 text-xs font-medium text-violet-700 dark:text-violet-400">
                                AI-generiert
                            </span>
                        )}
                        {installation.packageVersion && (
                            <span className="rounded bg-status-label px-1.5 py-0.5 text-xs">
                                v{installation.packageVersion}
                            </span>
                        )}
                        {installation.packageId && (
                            <span className="break-all text-xs text-muted-foreground">
                                {installation.packageId}
                            </span>
                        )}
                    </div>
                    <div className="flex items-center gap-3 sm:justify-end">
                        <div className="whitespace-nowrap text-xs text-muted-foreground">
                            {dateFormat.format(new Date(installation.createdAt))}
                            {installation.createdBy && (
                                <span title={installation.createdBy}>
                                    {' · von '}
                                    {installation.createdBy.slice(0, 8)}
                                </span>
                            )}
                        </div>
                        {installation.uninstalledAt ? (
                            <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
                                Deinstalliert{' '}
                                {dateFormat.format(new Date(installation.uninstalledAt))}
                            </span>
                        ) : (
                            <>
                                <Link
                                    href={`/installed?installation=${encodeURIComponent(installation.id)}`}
                                    scroll={false}
                                    className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors hover:bg-muted"
                                >
                                    <LayoutList className="size-3.5" />
                                    Übersicht
                                </Link>
                                <UninstallButton
                                    installationId={installation.id}
                                    summary={uninstallSummary({
                                        ...installation,
                                        demoStreams: streamsOfInstallation(simulations, installation.id).length,
                                        removesCharts: supersetConfig() !== undefined,
                                    })}
                                />
                            </>
                        )}
                    </div>
                    {!installation.uninstalledAt && (
                        <UninstallNotice
                            className="sm:col-span-2"
                            datasetHref={installation.dataSetId ? datasetHref(installation.dataSetId) : undefined}
                        />
                    )}
                </div>
            </UninstallScope>

            {!installation.uninstalledAt && simulatorLive && (
                <InstallationSimulator
                    simulations={simulations}
                    installationId={installation.id}
                    catalogEntryId={installation.packageId}
                    simulatorUiBase={simulatorUiBase}
                />
            )}

            {/* URNs are wide; on narrow screens the table scrolls inside
                its own container instead of stretching the page. */}
            <div className="overflow-x-auto">
                <table className="w-full min-w-[40rem] text-sm">
                    <thead className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                        <tr>
                            <th className="px-4 py-2 font-medium">Typ</th>
                            <th className="px-4 py-2 font-medium">Name</th>
                            <th className="px-4 py-2 font-medium">URN</th>
                            {showsActions && <th className="px-4 py-2 font-medium">Aktion</th>}
                        </tr>
                    </thead>
                    <tbody>
                        {installation.artifacts.map((artifact, index) => (
                            <tr key={`${installation.id}-${index}`} className="border-b last:border-0">
                                <td className="px-4 py-2 text-muted-foreground">
                                    {ARTIFACT_TYPE_LABELS[artifact.artifactType] ?? artifact.artifactType}
                                </td>
                                <td className="px-4 py-2 font-medium text-foreground">
                                    {artifact.name ?? NO_VALUE}
                                </td>
                                <td className="break-all px-4 py-2 text-xs text-muted-foreground">
                                    {artifact.urn ?? NO_VALUE}
                                    {artifact.origin && (
                                        <span className="mt-0.5 block text-muted-foreground/70">
                                            aus {artifact.origin}
                                        </span>
                                    )}
                                </td>
                                {showsActions && (
                                    <td className="px-4 py-2">
                                        {artifact.action ? (
                                            <span
                                                className={
                                                    artifact.action === 'CREATED'
                                                        ? 'rounded bg-success/10 dark:bg-success/20 px-1.5 py-0.5 text-xs text-success'
                                                        : 'rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground'
                                                }
                                            >
                                                {ACTION_LABELS[artifact.action] ?? artifact.action}
                                            </span>
                                        ) : (
                                            NO_VALUE
                                        )}
                                    </td>
                                )}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    )
}

/**
 * True marketplace installs, as the platform recorded them
 * (GET /v1/use-cases): which package, when, by whom, and what each install
 * created. Every artifact is a copy under an identity this instance minted;
 * the identity it carried in the package is kept as its origin. Both use-case
 * bundles and single data structures record an installation. Manually created
 * artifacts never show up here; the full instance inventory lives on
 * /instance.
 *
 * What is installed now comes first. An uninstalled installation stays in the
 * record and is shown below, folded, so that the history does not push the
 * active installations off the page.
 */
export default async function InstalledPage({
    searchParams,
}: {
    searchParams: Promise<{ installation?: string | string[]; new?: string | string[] }>
}) {
    await requireSession()
    const accessToken = await getAccessToken()
    // `?installation=<id>` opens one installation's overview over the list, so
    // the view has an address the assistant can link to after an install.
    const { installation: requested, new: newId } = await searchParams
    const openId = typeof requested === 'string' && requested ? requested : undefined

    const list = await readAllInstallations<InstallationRow>(accessToken)

    if (!list.ok) {
        return (
            <div className="flex flex-col gap-6">
                <h1>Installiert</h1>
                <Notice tone="error">
                    Backend antwortet mit {list.status} {list.statusText}
                    {list.status === 403 &&
                        '. Fehlt der Rolle die Berechtigung USECASE_READ?'}
                </p>
            </div>
        )
    }

    const { active, history } = partitionInstallations(list.rows)

    // One registry snapshot serves every panel; the panels poll on their own
    // while open. An unreachable simulator degrades to no panels at all - the
    // same demo-day-safe default as the unset SIMULATOR_API_URL. The empty
    // registry of a REACHABLE simulator is a different state: only then can
    // the start row offer anything, so the two must not blur.
    let simulations: SimulationStatus[] = []
    let simulatorLive = false
    if (isSimulatorConfigured()) {
        try {
            simulations = await listSimulations()
            simulatorLive = true
        } catch {
            // degrade to no panels
        }
    }
    const simulatorUiBase = simulatorUiUrl()
    const view = openId ? await loadInstallationView(openId) : null

    return (
        <div className="flex flex-col gap-6">
            {openId && (
                <InstallationModal
                    title={view?.title ?? 'Installation'}
                    badges={
                        view && (
                            <>
                                {view.generated && (
                                    <span className="rounded-md bg-violet-500/10 px-1.5 py-0.5 text-xs font-medium text-violet-700 dark:text-violet-400">
                                        AI-generiert
                                    </span>
                                )}
                                {view.packageVersion && (
                                    <span className="rounded bg-status-label px-1.5 py-0.5 text-xs">
                                        v{view.packageVersion}
                                    </span>
                                )}
                            </>
                        )
                    }
                >
                    {view ? (
                        <InstallationSection
                            installation={view.installation}
                            datasets={view.datasets}
                            dashboards={view.dashboards}
                            streams={view.streams}
                            simulatorUiBase={simulatorUiBase}
                            demoDataEntryId={view.demoData ? view.packageId : undefined}
                            map={view.map}
                            removesCharts={supersetConfig() !== undefined}
                        />
                    ) : (
                        <p className="text-sm text-muted-foreground">
                            Diese Installation ist nicht (mehr) aktiv oder nicht sichtbar. Deinstallierte
                            Installationen stehen im Verlauf unten auf der Seite.
                        </p>
                    )}
                </InstallationModal>
            )}
            <div>
                <h1>Installiert</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                    Über den Marketplace installierte Bundles, mit der Provenienz aus dem
                    Portal-Backend: wer hat wann was installiert, und was wurde dabei angelegt
                    oder wiederverwendet.
                </p>
            </div>

            {!list.isComplete && (
                <Notice tone="neutral">
                    Diese Instanz hat mehr Installationen, als die Seite lädt. Die ältesten
                    fehlen in der Liste.
                </Notice>
            )}

            {active.length === 0 ? (
                <p className="rounded-lg border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
                    {history.length === 0
                        ? 'Noch nichts installiert.'
                        : 'Zurzeit ist nichts installiert.'}
                </p>
            ) : (
                active.map((installation) => {
                    const isNew = installation.id === newId
                    const card = (
                        <InstallationCard
                            key={installation.id}
                            installation={installation}
                            simulations={simulations}
                            simulatorLive={simulatorLive}
                            simulatorUiBase={simulatorUiBase}
                            isNew={isNew}
                        />
                    )
                    return isNew ? <NewInstallation key={installation.id} installationId={installation.id}>{card}</NewInstallation> : card
                })
            )}

            {history.length > 0 && (
                <details>
                    <summary className="cursor-pointer rounded-lg border bg-muted/50 px-4 py-3 text-sm font-medium text-foreground">
                        Verlauf: {history.length}{' '}
                        {history.length === 1
                            ? 'deinstallierte Installation'
                            : 'deinstallierte Installationen'}
                    </summary>
                    <div className="mt-6 flex flex-col gap-6">
                        {history.map((installation) => (
                            <InstallationCard
                                key={installation.id}
                                installation={installation}
                                simulations={simulations}
                                simulatorLive={simulatorLive}
                                simulatorUiBase={simulatorUiBase}
                            />
                        ))}
                    </div>
                </details>
            )}
        </div>
    )
}
