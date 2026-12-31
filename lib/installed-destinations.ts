import type { DatasetOverview } from '@/lib/datapool-of-dataset'
import type { InstalledDashboardLink } from '@/lib/installed-dashboards'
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
    datasets: { id: string; name?: string; overview: Pick<DatasetOverview, 'status' | 'pendingOperation'> | null }[]
    dashboards: InstalledDashboardLink[]
    streams: InstallationStream[] | null
    simulatorUiBase?: string
    map?: { href: string; title: string } | null
}

/** The ways on from an installation, the most useful first: what people look at once data runs, the dataset before that. */
export function destinations({ datasets, dashboards, streams, simulatorUiBase, map }: Installed): Destination[] {
    // While the release is set up the order is already the final one, so no button moves under the pointer.
    // An unread status counts as released: a wrong „please release“ would mislead more than a missing one.
    const waiting = datasets.find(({ overview }) => overview?.status !== undefined && overview.status !== 'AVAILABLE')
    const running = !waiting && !datasets.some(({ overview }) => overview?.pendingOperation === 'CREATE')
    const empty = 'Noch leer, bis Daten laufen'
    // Without its address the dashboard does not exist in Superset yet.
    const dashboard = dashboards.find(({ url }) => url)
    const view: Destination[] = dashboard?.url
        ? [{ place: 'dashboard', label: 'Dashboard öffnen', hint: running ? dashboard.title : empty, href: dashboard.url }]
        : map
          ? [{ place: 'karte', label: 'Karte öffnen', hint: running ? map.title : empty, href: map.href }]
          : []
    // One button also for several datasets: to the one that waits for its release, else the first.
    const target = waiting ?? datasets[0]
    const name = datasets.length > 1 && target?.name ? `„${target.name}“` : undefined
    const place = name ? `${name} im Portal` : 'Im Portal'
    const data: Destination[] = target
        ? [
              {
                  place: 'datensatz',
                  label: 'Datensatz ansehen',
                  hint: waiting ? `Im Portal, dort geben Sie ${name ?? 'ihn'} frei` : target.overview?.status === undefined ? place : `${place}, mit Pipeline und Datenquelle`,
                  href: datasetHref(target.id),
              },
          ]
        : []
    const all = streams ?? []
    // One stream: its own page; several: the simulator's list, where all of them are.
    const demo: Destination[] =
        all.length > 0 && simulatorUiBase
            ? [{ place: 'demo-daten', label: 'Demo-Daten steuern', hint: 'Im Simulator starten und anhalten', href: all.length === 1 ? simulationUiHref(simulatorUiBase, all[0].status.id) : simulatorUiBase }]
            : []
    return waiting ? [...data, ...demo, ...view] : [...view, ...data, ...demo]
}
