import type { ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'

import { Field, FieldList } from '@/components/ui/layout'
import type { PackageContents } from '@/lib/catalog/package-contents'
import type { CatalogSummary } from '@/lib/catalog/types'
import { FIELD_LABELS } from '@/lib/catalog/vocabulary'

const DATE = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeZone: 'Europe/Berlin' })

/** What the standards are, for a reader who does not know the abbreviation. */
const STANDARD_GLOSS: Record<string, string> = {
    OWS: 'Kartendienst',
    STA: 'SensorThings API',
}

/**
 * The technical and formal facts: small print at the very end of the page,
 * for those who look for them. The package's parts and interfaces are rows
 * here, named as the portal will name them.
 */
export function TechnicalFacts({ entry, contents }: { entry: CatalogSummary; contents?: Pick<PackageContents, 'parts' | 'apis'> | null }) {
    const reference = entry.implementation?.reference
    const pin = entry.deploymentRef
    const curation = entry.curation
    // "v1.1.3" under Quelle already says "1.1.3"; the version gets its own row only when it says something else.
    const versionInSource = pin?.releaseTag === entry.version || pin?.releaseTag === `v${entry.version}`
    const apis = contents?.apis.map(({ name, standard }) => `${name} (${STANDARD_GLOSS[standard] ?? standard})`).join(', ')
    // Interfaces have their own row, with what they are.
    const parts = (contents?.parts ?? []).filter(({ type }) => type !== 'api')

    const facts: [label: string, value: ReactNode][] = [
        [FIELD_LABELS.stack, entry.implementation?.stack?.join(', ')],
        ...parts.map(({ label, names }): [string, ReactNode] => [label, names.join(', ')]),
        ['Schnittstellen', apis],
        ['Lizenz', entry.license],
        ['Gelistete Version', versionInSource ? undefined : entry.version],
        [
            'Quelle',
            pin &&
                // The mock catalogue's fixtures have no repository to link.
                (pin.url.startsWith('https://') ? (
                    <SourceLink href={pin.url}>{pin.releaseTag ?? pin.ref.slice(0, 12)}</SourceLink>
                ) : (
                    (pin.releaseTag ?? pin.ref)
                )),
        ],
        [FIELD_LABELS.reference, reference && <SourceLink href={reference.url}>{reference.source ?? 'Zur Quelle'}</SourceLink>],
        ['Geprüft von', curation && `${curation.reviewedBy} (${formatDate(curation.reviewedAt)})`],
        ['Katalog-ID', <span key="id" className="break-all font-mono">{entry.id}</span>],
        [FIELD_LABELS.keywords, entry.keywords.join(', ')],
    ]

    return (
        <section aria-labelledby="eckdaten-title" className="border-t pt-4">
            <h2 id="eckdaten-title" className="mb-3 text-xs font-medium text-muted-foreground">
                Technische Eckdaten
            </h2>
            <FieldList layout="columns" size="small">
                {facts.map(([label, value]) =>
                    value ? (
                        <Field key={label} layout="columns" label={label}>
                            {value}
                        </Field>
                    ) : null,
                )}
            </FieldList>
        </section>
    )
}

function SourceLink({ href, children }: { href: string; children: ReactNode }) {
    return (
        <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline">
            {children}
            <ExternalLink aria-hidden className="size-3" />
        </a>
    )
}

/** "2026-10-01" or a full timestamp, as a German date; the raw text when it is neither. */
function formatDate(value: string): string {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : DATE.format(date)
}
