import {
    ArrowUpRight,
    Database,
    FlaskConical,
    FolderOpen,
    Layers,
    LayoutDashboard,
    MapIcon,
    MapPin,
    Radio,
} from 'lucide-react'

import { RefreshWhilePending } from '@/components/catalog/refresh-while-pending'
import { SupersetMark } from '@/components/icons/superset-mark'
import { StartDemoDataForm } from '@/components/installed/start-demo-data'
import { UninstallButton, UninstallNotice, UninstallScope } from '@/components/installed/uninstall-button'
import { Flow, FlowGroup, FlowItem, FlowNote } from '@/components/ui/flow'
import { InlineNotice } from '@/components/ui/notice'
import { StatusPill } from '@/components/ui/status-pill'
import type { DatasetOverview } from '@/lib/datapool-of-dataset'
import type { InstalledDashboardLink } from '@/lib/installed-dashboards'
import type { ActiveInstallation } from '@/lib/installations'
import { datapoolHref, datasetHref } from '@/lib/portal-links'
import type { InstallationStream } from '@/lib/simulator/registration'
import { simulationUiHref } from '@/lib/simulator/ui-links'
import { datasetStatusLabel } from '@/lib/ui/dataset-status'
import { uninstallBlocker } from '@/lib/uninstall-blocker'
import { uninstallSummary } from '@/lib/uninstall-summary'

interface InstallationParts {
    installation: ActiveInstallation
    dataset: DatasetOverview | null
    dashboards: InstalledDashboardLink[]
    streams: InstallationStream[] | null
    simulatorUiBase?: string
    /** The catalogue entry to start demo data from; absent when its package brings none. */
    demoDataEntryId?: string
    /** The map page, when the package publishes a layer. */
    map?: { href: string; title: string } | null
}

/**
 * What an installed use case is in THIS instance, below the catalogue's
 * description of it. The hero above answers "should we install this?"; this
 * card answers "what runs now, and how do I reach, maintain or remove it?",
 * so it only exists for an installed entry.
 *
 * Grouped by the system each thing lives in, because each has its own owner
 * and lifetime: the simulator is an add-on whose streams are gone after a
 * restart, the platform holds the data, Superset shows it. The groups follow
 * the data (generated, processed, shown), and an action sits with the thing it
 * acts on. The removal is set apart at the bottom.
 *
 * `streams` is null when the simulator is not configured or not reachable,
 * an empty list when it is reachable and holds none for this installation.
 * Demo data is spoken of only for a package that brings some (`demoDataEntryId`).
 */
export function InstallationSection({
    removesCharts = false,
    ...parts
}: InstallationParts & {
    /** Superset is connected: an uninstall clears its charts too. */
    removesCharts?: boolean
}) {
    const { installation, dataset, streams } = parts
    const blocker = uninstallBlocker(dataset)

    return (
        <section aria-labelledby="installation-heading" className="overflow-hidden rounded-md border bg-card">
            <RefreshWhilePending pending={Boolean(dataset?.pendingOperation)} />
            <div className="border-b px-6 py-4">
                <h2 id="installation-heading" className="text-lg font-semibold text-foreground">
                    In dieser Instanz
                </h2>
                <p className="mt-0.5 text-sm text-muted-foreground">
                    Was die Installation angelegt hat, in der Reihenfolge, in der die Daten fließen.
                </p>
            </div>

            <InstallationFlow {...parts} className="px-6 py-5" />

            <UninstallScope>
                <div className="flex flex-col gap-3 border-t bg-muted/20 px-6 py-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1 text-xs leading-relaxed">
                            {blocker ? (
                                <InlineNotice tone="warn" id="uninstall-blocker">
                                    <span className="font-medium text-foreground">{blocker.reason}</span> {blocker.remedy}
                                    {blocker.warning && <> {blocker.warning}</>}
                                    {installation.dataSetId && (
                                        <>
                                            {' '}
                                            <a
                                                href={datasetHref(installation.dataSetId)}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="inline-flex items-center gap-0.5 font-medium underline-offset-2 hover:underline"
                                            >
                                                Datensatz im Portal öffnen
                                                <ArrowUpRight aria-hidden className="size-3.5" />
                                            </a>
                                        </>
                                    )}
                                </InlineNotice>
                            ) : (
                                <p className="text-muted-foreground">
                                    Entfernt alles, was die Installation angelegt hat. Das Protokoll der
                                    Installation bleibt erhalten.
                                </p>
                            )}
                        </div>
                        <div className="sm:shrink-0">
                            <UninstallButton
                                installationId={installation.id}
                                summary={uninstallSummary({
                                    ...installation,
                                    datapoolName: dataset?.datapool?.name,
                                    demoStreams: streams?.length,
                                    removesCharts,
                                    statusKnown: dataset?.status !== undefined,
                                })}
                                size="md"
                                disabled={blocker !== null}
                                describedBy={blocker ? 'uninstall-blocker' : undefined}
                            />
                        </div>
                    </div>
                    {/* Beneath the row, never inside it (design system §4.4). */}
                    <UninstallNotice datasetHref={installation.dataSetId ? datasetHref(installation.dataSetId) : undefined} />
                </div>
            </UninstallScope>
        </section>
    )
}

/** The things an installation made, with the way to each; `actions`: with what maintains them. */
export function InstallationFlow({
    installation,
    datasets,
    dashboards,
    streams,
    simulatorUiBase,
    demoDataEntryId,
    map,
    removesCharts = false,
}: {
    installation: ActiveInstallation
    /** Every dataset of the use case, each with its overview (null when it could not be read). */
    datasets: { id: string; name?: string; overview: DatasetOverview | null }[]
    dashboards: InstalledDashboardLink[]
    streams: InstallationStream[] | null
    simulatorUiBase?: string
    /** The catalogue entry to start demo data from; absent when its package brings none. */
    demoDataEntryId?: string
    /** The map page, when the package publishes a layer. */
    map?: { href: string; title: string } | null
    /** Superset is connected: an uninstall clears its charts too. */
    removesCharts?: boolean
}) {
    const overviews = datasets.flatMap(({ overview }) => (overview ? [overview] : []))
    // The first dataset that stops an uninstall, with the link to it.
    const blocked = datasets
        .map((dataset) => ({ id: dataset.id, blocker: uninstallBlocker(dataset.overview) }))
        .find((candidate) => candidate.blocker)
    const blocker = blocked?.blocker
    // A release sets AVAILABLE at once; its pipeline runs only once the
    // platform has provisioned it (the pending CREATE).
    const releasingOf = (overview: DatasetOverview | null) => overview?.pendingOperation === 'CREATE'
    const releasedOf = (overview: DatasetOverview | null) => overview?.status === 'AVAILABLE' && !releasingOf(overview)
    const releasing = overviews.some(releasingOf)
    const released = overviews.length > 0 && overviews.every(releasedOf)
    // Before that the sinks do not exist yet; an unknown status says nothing.
    const awaitingRelease = overviews.some((overview) => overview.status !== undefined) && !released
    // The install puts every dataset of a use case into one pool.
    const datapool = overviews.find((overview) => overview.datapool)?.datapool
    // The restart case of the installed page: a reachable simulator without
    // streams for an installation that could have them.
    const demoMissing = streams !== null && streams.length === 0 && installation.hasDataSource

    // Keyed elements: `Flow` puts the arrows between them.
    const groups: React.ReactNode[] = []

    if (streams !== null && (streams.length > 0 || demoMissing)) {
        const active = streams.filter(({ status }) => status.enabled).length
        groups.push(
            <FlowGroup
                key="simulator"
                icon={FlaskConical}
                tone="simulator"
                title="Simulator"
                subtitle="Demo-Daten, eigenständiges Add-on"
                meta={streams.length > 0 ? `${active} von ${streams.length} aktiv` : undefined}
            >
                {streams.map(({ streamName, status }) => (
                    <FlowItem
                        key={status.id}
                        icon={<Radio className="size-4" />}
                        name={streamName}
                        href={simulatorUiBase ? simulationUiHref(simulatorUiBase, status.id) : undefined}
                        target="Simulator"
                        badge={
                            <StatusPill tone={status.enabled ? 'success' : 'muted'}>
                                {status.enabled ? 'Aktiv' : 'Pausiert'}
                            </StatusPill>
                        }
                    />
                ))}
                {demoMissing && (
                    <FlowNote>
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
                            Keine Demo-Daten aktiv
                            <StartDemoDataForm installationId={installation.id} catalogEntryId={demoDataEntryId} />
                        </span>
                    </FlowNote>
                )}
            </FlowGroup>
        )
    }

    if (datasets.length > 0 || datapool) {
        groups.push(
            <FlowGroup key="platform" icon={Layers} tone="platform" title="Plattform" subtitle="CIVITAS/CORE">
                {/* Container first, then what it contains. */}
                {datapool && (
                    <FlowItem
                        icon={<FolderOpen className="size-4" />}
                        kind="Datenpool"
                        name={datapool.name}
                        href={datapoolHref(datapool.id)}
                        target="Portal"
                    />
                )}
                {datasets.map(({ id, name, overview }) => (
                    <FlowItem
                        key={id}
                        icon={<Database className="size-4" />}
                        kind="Datensatz"
                        name={name ?? 'Datensatz'}
                        href={datasetHref(id)}
                        target="Portal"
                        badge={
                            overview?.status ? (
                                <StatusPill tone={releasedOf(overview) ? 'success' : 'muted'}>
                                    {datasetStatusLabel(overview.status, overview.pendingOperation)}
                                </StatusPill>
                            ) : undefined
                        }
                        note={
                            releasingOf(overview)
                                ? 'Die Plattform richtet Speicher und Pipeline ein, danach fließen die Daten.'
                                : overview?.status !== undefined && !releasedOf(overview)
                                  ? 'Daten fließen erst nach der Freigabe im Portal.'
                                  : undefined
                        }
                    />
                ))}
            </FlowGroup>
        )
    }

    if (map) {
        groups.push(
            <FlowGroup key="map" icon={MapIcon} tone="map" title="Karte" subtitle="OWS-API (WMS und WFS)">
                <FlowItem
                    icon={<MapPin className="size-4" />}
                    kind="Ebene"
                    name={map.title}
                    href={map.href}
                    target="Karte"
                    note={
                        releasing
                            ? 'Zeigt Punkte, sobald die Freigabe abgeschlossen ist.'
                            : awaitingRelease
                              ? 'Zeigt Punkte erst nach der Freigabe des Datensatzes.'
                              : undefined
                    }
                />
            </FlowGroup>
        )
    }

    if (dashboards.length > 0) {
        groups.push(
            <FlowGroup
                key="dashboards"
                icon={LayoutDashboard}
                tone="dashboards"
                title="Dashboards"
                subtitle="Auswertung"
            >
                {dashboards.map((dashboard) => (
                    <FlowItem
                        key={dashboard.id}
                        icon={<SupersetMark className="w-5" />}
                        kind="Dashboard"
                        name={dashboard.title}
                        href={dashboard.url}
                        target="Superset"
                        badge={dashboard.released ? undefined : <StatusPill tone="muted">Entwurf</StatusPill>}
                        note={dashboardNote(dashboard, { releasing, awaitingRelease })}
                    />
                ))}
            </FlowGroup>
        )
    }

    return (
        <section aria-labelledby="installation-heading" className="overflow-hidden rounded-md border bg-card">
            <RefreshWhilePending pending={overviews.some((overview) => Boolean(overview.pendingOperation))} />
            <div className="border-b px-6 py-4">
                <h2 id="installation-heading" className="text-lg font-semibold text-foreground">
                    In dieser Instanz
                </h2>
                <p className="mt-0.5 text-sm text-muted-foreground">
                    Was die Installation angelegt hat, in der Reihenfolge, in der die Daten fließen.
                </p>
            </div>

            {groups.length > 0 && <Flow className="px-6 py-5">{groups}</Flow>}

            <div className="flex flex-col gap-3 border-t bg-muted/20 px-6 py-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1 text-xs leading-relaxed">
                    {blocker ? (
                        <div id="uninstall-blocker" role="note" className="flex gap-2 text-warn">
                            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                            <p>
                                <span className="font-medium">{blocker.reason}</span> {blocker.remedy}
                                {blocker.warning && <> {blocker.warning}</>}
                                {blocked && (
                                    <>
                                        {' '}
                                        <a
                                            href={datasetHref(blocked.id)}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-0.5 font-medium underline-offset-2 hover:underline"
                                        >
                                            Datensatz im Portal öffnen
                                            <ArrowUpRight aria-hidden className="size-3.5" />
                                        </a>
                                    </>
                                )}
                            </p>
                        </div>
                        <div className="sm:shrink-0">
                            <UninstallButton
                                installationId={installation.id}
                                summary={uninstallSummary({
                                    ...installation,
                                    datapoolName: dataset?.datapool?.name,
                                    demoStreams: streams?.length,
                                    removesCharts,
                                    statusKnown: dataset?.status !== undefined,
                                })}
                                size="md"
                                disabled={blocker !== null}
                                describedBy={blocker ? 'uninstall-blocker' : undefined}
                            />
                        </div>
                    </div>
                    {/* Beneath the row, never inside it (design system §4.4). */}
                    <UninstallNotice datasetHref={installation.dataSetId ? datasetHref(installation.dataSetId) : undefined} />
                </div>
                <div className="sm:max-w-xs sm:shrink-0">
                    <UninstallButton
                        installationId={installation.id}
                        size="md"
                        disabled={Boolean(blocker)}
                        describedBy={blocker ? 'uninstall-blocker' : undefined}
                    />
                </div>
            </div>
        </section>
    )
}

/**
 * The line under one dashboard: what it still waits for, or nothing.
 *
 * The platform creates dashboards in Superset with its saga, and it sets
 * `externalId` only when the saga has ended. Without it there is no link yet:
 * - release running: Superset gets the dashboard when the saga ends.
 * - dataset not released: Superset gets it with the release.
 * - dataset released: an update saga still runs, or the saga did not create
 *   it (the config-adapter log says why).
 *
 * With it, only an unreleased dataset is worth a line: the dashboard stays in
 * Superset, but no new data arrive.
 */
function dashboardNote(
    dashboard: InstalledDashboardLink,
    { releasing, awaitingRelease }: { releasing: boolean; awaitingRelease: boolean },
): string | undefined {
    if (!dashboard.externalId) {
        if (releasing) return 'Superset legt es an, sobald die Freigabe abgeschlossen ist.'
        if (awaitingRelease) return 'Kommt mit der Freigabe des Datensatzes nach Superset.'
        return 'Noch nicht in Superset angelegt.'
    }
    return awaitingRelease ? 'Zeigt keine neuen Daten, bis der Datensatz wieder freigegeben ist.' : undefined
}
