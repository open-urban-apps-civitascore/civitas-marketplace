import Link from 'next/link'
import { ChevronRight, ExternalLink } from 'lucide-react'

import { TierExplainer } from '@/components/catalog/curation-tier'
import { buttonClass } from '@/components/ui/button'
import { Field, InfoBox, InfoGroup, NeutralBadge } from '@/components/ui/layout'
import type { CatalogSummary } from '@/lib/catalog/types'
import { buildUseCaseListing } from '@/lib/use-case-catalog/listing'
import { cn } from '@/lib/utils'
import {
    collaborationLabel,
    COST_BAND_LABELS,
    EFFORT_BAND_LABELS,
    FIELD_LABELS,
    USE_CASE_STATUS_HINTS,
    USE_CASE_STATUS_LABELS,
    type CostBand,
} from '@/lib/catalog/vocabulary'

/**
 * The facts that decide an entry, in one box beside the text. Three groups,
 * one question each: how sound, who stands behind it, what it costs. Three
 * text levels and one weight, no icons in front of values. The lead
 * organisation is a button when the catalogue lists it. No actions: the
 * install button stays in the hero.
 */
export function UseCaseInfobox({
    entry,
    demoData,
    leadHref,
}: {
    entry: CatalogSummary
    /** Whether the package ships demo data; unknown (a described entry, an unreadable package) leaves the row out. */
    demoData?: boolean
    /** The lead organisation's page, see `leadOrganisationHref`. */
    leadHref?: string
}) {
    const { implementation, curation, contact } = entry
    const resources = implementation?.resources
    const status = implementation?.status
    const operator = implementation?.operator
    const collaboration = implementation?.collaboration
    const hasCosts = Boolean(resources?.totalCost || resources?.setupCost || resources?.runningCost || resources?.effort || resources?.funding || resources?.note)

    return (
        <InfoBox title="Auf einen Blick" label="Steckbrief">
            <InfoGroup label="Einordnung">
                {curation ? (
                    <TierExplainer tier={curation.tier} notes={curation.notes} />
                ) : (
                    <Field label="Siegel">
                        <span className="text-muted-foreground">Noch ohne Siegel</span>
                    </Field>
                )}
                {status && (
                    <Field label={FIELD_LABELS.status} explanation={USE_CASE_STATUS_HINTS[status]} explainedValue={USE_CASE_STATUS_LABELS[status]}>
                        {USE_CASE_STATUS_LABELS[status]}
                    </Field>
                )}
                {/* Only the fact: what the demo data holds is in its panel. */}
                {demoData !== undefined && (
                    <Field label="Ausprobieren">
                        {demoData ? 'Kommt mit Demo-Daten' : <span className="text-muted-foreground">Nur mit eigenen Daten</span>}
                    </Field>
                )}
            </InfoGroup>

            <InfoGroup label="Wer dahintersteht">
                <Field label={FIELD_LABELS.operator}>
                    {leadHref ? (
                        <Link href={leadHref} className={cn(buttonClass('secondary'), 'max-w-full whitespace-normal text-left')}>
                            {operator ?? entry.maintainer}
                            <ChevronRight aria-hidden className="size-4 shrink-0" />
                        </Link>
                    ) : (
                        (operator ?? entry.maintainer)
                    )}
                </Field>
                {/* Whoever publishes the package, or keeps a described entry, when that is someone else. */}
                {operator && operator !== entry.maintainer && (
                    <Field label={buildUseCaseListing(entry).publisherRole}>{entry.maintainer}</Field>
                )}
                <List label={FIELD_LABELS.stakeholders} items={implementation?.parties?.stakeholders} />
                <List label={FIELD_LABELS.serviceProviders} items={implementation?.parties?.serviceProviders} />
                {contact && (
                    <Field label={FIELD_LABELS.contact}>
                        {contact.name && <span className="block">{contact.name}</span>}
                        {contact.role && <span className="block text-xs text-muted-foreground">{contact.role}</span>}
                        {/* An e-mail alone is enough, the name is often in it; then it is the line itself. */}
                        {contact.email && (
                            <a
                                href={`mailto:${contact.email}`}
                                className={cn('block break-all text-primary underline-offset-2 hover:underline', contact.name && 'text-xs')}
                            >
                                {contact.email}
                            </a>
                        )}
                        {contact.url && (
                            <a
                                href={contact.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline"
                            >
                                Zur Ansprechstelle
                                <ExternalLink aria-hidden className="size-3 shrink-0" />
                            </a>
                        )}
                    </Field>
                )}
                {collaboration && (
                    <Field label={FIELD_LABELS.collaboration} hint={collaboration.wanted ? collaboration.seeking : undefined}>
                        {collaborationLabel(collaboration.wanted)}
                    </Field>
                )}
            </InfoGroup>

            {/* Build and run costs apart: a project budget can invest once, the running cost has to be carried every year. */}
            {hasCosts && (
                <InfoGroup label="Kosten und Aufwand">
                    <Band label={FIELD_LABELS.totalCost} value={resources?.totalCost} />
                    <Band label={FIELD_LABELS.setupCost} value={resources?.setupCost} />
                    <Band label={FIELD_LABELS.runningCost} value={resources?.runningCost} />
                    {resources?.effort && (
                        <Field label={FIELD_LABELS.effort} hint={resources.note}>
                            <NeutralBadge>{EFFORT_BAND_LABELS[resources.effort]}</NeutralBadge>
                        </Field>
                    )}
                    {/* The note explains the effort; without an effort band it stands on its own. */}
                    {resources?.note && !resources.effort && <Field label={FIELD_LABELS.note}>{resources.note}</Field>}
                    {resources?.funding && <Field label={FIELD_LABELS.funding}>{resources.funding}</Field>}
                </InfoGroup>
            )}
        </InfoBox>
    )
}

function List({ label, items }: { label: string; items: string[] | undefined }) {
    if (!items?.length) return null
    return (
        <Field label={label}>
            <ul className="flex flex-col gap-0.5">
                {items.map((item) => (
                    <li key={item}>{item}</li>
                ))}
            </ul>
        </Field>
    )
}

/** A cost band as words, without a letter tile. */
function Band({ label, value }: { label: string; value: CostBand | undefined }) {
    if (!value) return null
    return (
        <Field label={label}>
            <NeutralBadge>{COST_BAND_LABELS[value]}</NeutralBadge>
        </Field>
    )
}
