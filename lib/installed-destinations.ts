import type { DatasetOverview } from '@/lib/datapool-of-dataset'
import type { InstalledDashboardLink } from '@/lib/installed-dashboards'
import type { ActiveInstallation } from '@/lib/installations'
import { datasetHref } from '@/lib/portal-links'
import type { InstallationStream } from '@/lib/simulator/registration'
import { simulationUiHref } from '@/lib/simulator/ui-links'

export type Place = 'dashboard' | 'karte' | 'datensatz' | 'demo-daten'

export interface Destination {
    place: Place
    label: string
    hint: string
    href: string
}

interface Installed {
    installation: Pick<ActiveInstallation, 'dataSetId'>
    dataset: Pick<DatasetOverview, 'status' | 'pendingOperation'> | null
    dashboards: InstalledDashboardLink[]
    streams: InstallationStream[] | null
    simulatorUiBase?: string
    map?: { href: string; title: string } | null
}

/** The ways on from an installation, the most useful first: what people look at once data runs, the dataset before that. */
export function destinations({ installation, dataset, dashboards, streams, simulatorUiBase, map }: Installed): Destination[] {
    // While the release is set up the order is already the final one, so no button moves under the pointer.
    // An unread status counts as released: a wrong „please release“ would mislead more than a missing one.
    const known = dataset?.status !== undefined
    const releasedOrReleasing = !known || dataset?.status === 'AVAILABLE'
    const running = !known || (releasedOrReleasing && dataset?.pendingOperation !== 'CREATE')
    const empty = 'Noch leer, bis Daten laufen'
    const [dashboard] = dashboards
    const view: Destination[] = dashboard
        ? [{ place: 'dashboard', label: 'Dashboard öffnen', hint: running ? dashboard.title : empty, href: dashboard.url }]
        : map
          ? [{ place: 'karte', label: 'Karte öffnen', hint: running ? map.title : empty, href: map.href }]
          : []
    const data: Destination[] = installation.dataSetId
        ? [
              {
                  place: 'datensatz',
                  label: 'Datensatz ansehen',
                  hint: !known ? 'Im Portal' : releasedOrReleasing ? 'Im Portal, mit Pipeline und Datenquelle' : 'Im Portal, dort geben Sie ihn frei',
                  href: datasetHref(installation.dataSetId),
              },
          ]
        : []
    const all = streams ?? []
    // One stream: its own page; several: the simulator's list, where all of them are.
    const demo: Destination[] =
        all.length > 0 && simulatorUiBase
            ? [{ place: 'demo-daten', label: 'Demo-Daten steuern', hint: 'Im Simulator starten und anhalten', href: all.length === 1 ? simulationUiHref(simulatorUiBase, all[0].status.id) : simulatorUiBase }]
            : []
    return releasedOrReleasing ? [...view, ...data, ...demo] : [...data, ...demo, ...view]
}
