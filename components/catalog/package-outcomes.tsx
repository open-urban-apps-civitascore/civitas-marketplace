import { ChartColumn, Globe, Map, PlayCircle, Radio, Table2, type LucideIcon } from 'lucide-react'

import { IconTile } from '@/components/ui/icon-tile'
import { Section } from '@/components/ui/layout'
import type { OutcomeKind, PackageOutcome } from '@/lib/catalog/package-contents'
import { PLATFORM_IMPORTS_DASHBOARDS } from '@/lib/catalog/types'

const OUTCOMES: Record<OutcomeKind, { icon: LucideIcon; one: string; many: string; use: string }> = {
    map: { icon: Map, one: 'Karte', many: 'Karten', use: 'Ihre Daten auf der Karte, sobald der Datensatz freigegeben ist.' },
    dashboard: { icon: ChartColumn, one: 'Dashboard', many: 'Dashboards', use: `Fertige Auswertung mit Diagrammen in Superset.${PLATFORM_IMPORTS_DASHBOARDS ? '' : ' Diese Version der Plattform übernimmt sie noch nicht.'}` },
    'map-service': { icon: Globe, one: 'Kartendienst', many: 'Kartendienste', use: 'Zum Einbinden in Ihr Geoportal oder andere Kartenprogramme.' },
    sensorthings: { icon: Radio, one: 'Messwert-Schnittstelle', many: 'Messwert-Schnittstellen', use: 'Stationen und Messreihen, abrufbar für andere Anwendungen.' },
    table: { icon: Table2, one: 'Datentabelle', many: 'Datentabellen', use: 'Aufbereitet in der Datenbank Ihrer Instanz, für eigene Auswertungen.' },
    demo: { icon: PlayCircle, one: 'Demo-Daten', many: 'Demo-Daten', use: 'Zum Ausprobieren, ohne eigene Datenquelle.' },
}

const named = (names: string[]) => `${names.slice(0, 2).map((name) => `„${name}“`).join(', ')}${names.length > 2 ? ` und ${names.length - 2} weitere` : ''}`

/** „Das bekommen Sie“: what can be seen or used afterwards, read from the package; the parts behind it are further down. */
export function PackageOutcomes({ outcomes }: { outcomes: PackageOutcome[] }) {
    if (outcomes.length === 0) return null
    return (
        <Section title="Das bekommen Sie">
            <ul className="grid gap-3 sm:grid-cols-2">
                {outcomes.map(({ kind, names }) => {
                    const { icon, one, many, use } = OUTCOMES[kind]
                    return (
                        <li key={kind} className="flex gap-3 rounded-lg border p-4">
                            <IconTile icon={icon} tone="usecase" />
                            <div className="min-w-0">
                                <p className="font-medium text-foreground">{names.length === 1 ? one : many}</p>
                                <p className="break-words text-sm text-foreground">{named(names)}</p>
                                <p className="mt-1 text-sm text-muted-foreground">{use}</p>
                            </div>
                        </li>
                    )
                })}
            </ul>
        </Section>
    )
}
