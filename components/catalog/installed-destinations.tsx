import { ChartColumn, Database, ExternalLink, Map, PlayCircle, type LucideIcon } from 'lucide-react'

import { buttonClass } from '@/components/ui/button'
import type { Destination, Place } from '@/lib/installed-destinations'
import { cn } from '@/lib/utils'

const ICONS: Record<Place, LucideIcon> = {
    dashboard: ChartColumn,
    karte: Map,
    datensatz: Database,
    'demo-daten': PlayCircle,
}

/** The ways on from an installation as big buttons, the first one the main one. */
export function InstalledDestinations({ destinations, className }: { destinations: Destination[]; className?: string }) {
    if (destinations.length === 0) return null
    return (
        <ul aria-label="Weiter zu" className={cn('grid gap-3 sm:auto-cols-fr sm:grid-flow-col', className)}>
            {destinations.map(({ place, label, hint, href }, index) => {
                const Icon = ICONS[place]
                return (
                    <li key={place} className="flex">
                        <a
                            href={href}
                            target="_blank"
                            rel="noreferrer"
                            className={cn(buttonClass(index === 0 ? 'primary' : 'secondary'), 'w-full flex-col items-start gap-1 whitespace-normal px-4 py-3 text-left')}
                        >
                            <span className="flex items-center gap-2 font-semibold">
                                <Icon aria-hidden className="size-5" />
                                {label}
                                <ExternalLink aria-hidden className="size-3" />
                            </span>
                            <span className="text-xs font-normal opacity-80">{hint}</span>
                        </a>
                    </li>
                )
            })}
        </ul>
    )
}
