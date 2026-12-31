import { Database, MonitorCheck, Radio, Workflow } from 'lucide-react'

import { Chain } from '@/components/ui/chain'
import { Section } from '@/components/ui/layout'
import type { OutcomeKind, PackageContents } from '@/lib/catalog/package-contents'
import { PLATFORM_IMPORTS_DASHBOARDS } from '@/lib/catalog/types'

const listOf = new Intl.ListFormat('de', { type: 'conjunction' })
const quoted = (names: string[]) => listOf.format(names.map((name) => `„${name}“`))

const SOURCE_NOTES: Record<PackageContents['connection'], string | undefined> = {
    broker: 'Messwerte, die laufend ankommen (MQTT)',
    database: 'Aus einer Datenbank',
    other: undefined,
}
const STORED: Partial<Record<OutcomeKind, string>> = { table: 'Tabelle in der Datenbank', sensorthings: 'Messreihen (SensorThings)' }
const SEEN: Partial<Record<OutcomeKind, string>> = { dashboard: 'Dashboard', map: 'Karte', 'map-service': 'Kartendienst' }

type Contents = Pick<PackageContents, 'parts' | 'outcomes' | 'connection'>

/** The way of the data as steps, read from the package: source, pipeline, storage, and where people see it. */
export function dataPath({ parts, outcomes, connection }: Contents) {
    const names = (type: string) => parts.find((part) => part.type === type)?.names ?? []
    const [sources, pipelines, structures, sinks] = [names('source'), names('pipeline'), names('structure'), names('sink')]
    const stored = outcomes.filter(({ kind }) => STORED[kind])
    const seen = outcomes.filter(({ kind }) => SEEN[kind])
    const dashboardLeftOut = !PLATFORM_IMPORTS_DASHBOARDS && seen.some(({ kind }) => kind === 'dashboard')
    const steps = [
        sources.length > 0 && { key: 'source', icon: Radio, label: 'Datenquelle', title: listOf.format(sources), note: sources.length === 1 ? SOURCE_NOTES[connection] : undefined },
        pipelines.length > 0 && {
            key: 'pipeline',
            icon: Workflow,
            label: 'Pipeline',
            title: listOf.format(pipelines),
            note: structures.length > 0 ? `Bringt die Werte in ${structures.length === 1 ? 'die Datenstruktur' : 'die Datenstrukturen'} ${quoted(structures)}` : undefined,
        },
        sinks.length > 0 && {
            key: 'storage',
            icon: Database,
            label: 'Gespeichert als',
            title: stored.length > 0 ? listOf.format(stored.map(({ kind }) => STORED[kind]!)) : listOf.format(sinks),
            note: stored.length > 0 ? quoted(sinks) : undefined,
        },
        seen.length > 0 && {
            key: 'seen',
            icon: MonitorCheck,
            label: 'Zu sehen als',
            title: listOf.format(seen.map(({ kind }) => SEEN[kind]!)),
            note: `${quoted(seen.flatMap(({ names }) => names))}${dashboardLeftOut ? '. Diese Version der Plattform übernimmt Dashboards noch nicht.' : ''}`,
        },
    ]
    return steps.filter((step) => step !== false)
}

/** „So funktioniert es“: only where the package says enough for a way from a source to a result. */
export function HowItWorks({ contents }: { contents: Contents | null | undefined }) {
    const steps = contents ? dataPath(contents) : []
    if (steps.length < 2) return null
    return (
        <Section id="ablauf" title="So funktioniert es" lead="Der Weg der Daten, von der Quelle bis zu dem, was Sie am Ende sehen.">
            <Chain
                direction="row"
                steps={steps.map(({ key, icon, label, title, note }) => ({
                    key,
                    icon,
                    content: (
                        <>
                            <p className="text-xs text-muted-foreground">{label}</p>
                            <p className="mt-0.5 hyphens-auto break-words text-sm font-semibold leading-snug text-foreground">{title}</p>
                            {note && <p className="mt-1 hyphens-auto break-words text-xs leading-relaxed text-muted-foreground">{note}</p>}
                        </>
                    ),
                }))}
            />
        </Section>
    )
}
