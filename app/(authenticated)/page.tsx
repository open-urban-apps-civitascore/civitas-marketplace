import Link from 'next/link'
import { PackagePlus } from 'lucide-react'

import { CatalogFreshness } from '@/components/catalog/catalog-freshness'
import { CatalogHighlights } from '@/components/catalog/catalog-highlights'
import { CatalogSearchForm } from '@/components/catalog/catalog-search-form'
import { buttonClass } from '@/components/ui/button'
import { PageHeader } from '@/components/ui/layout'
import { NumberedSteps } from '@/components/ui/numbered-steps'
import { listAddons } from '@/lib/addon-catalog'
import { catalogPreview } from '@/lib/catalog/highlights'
import { getCatalogMeta, getCatalogSummaries } from '@/lib/catalog/source'
import { WIZARD_PATH } from '@/lib/export/wizard-address'
import { requireSession } from '@/lib/session'
import { catalogEntryHref } from '@/lib/use-case-catalog/path'

/**
 * The marketplace's front page, the clickdummy's (app/marketplace/page.tsx,
 * rewritten after the feedback of 2026-10-03, "zu viel Textwand"). It answers
 * four things, in this order: what you can do here (title, with the search),
 * why (one sentence), how it works (three steps), and what is in the catalogue.
 *
 * The steps are editorial type, not boxes (`NumberedSteps`, shared with the
 * first visit to „Teilen“).
 *
 * The steps name what a reader meets later: the "Nachnutzen" button, the
 * demo-data choice in its dialog, the switch to their own data.
 */
const STEPS = [
    {
        title: 'Finden',
        body: 'Jeder Eintrag zeigt, wer ihn betreibt, was er kostet und wie weit die Umsetzung ist.',
    },
    {
        title: 'Nachnutzen',
        body: 'Die Lösung wird in Ihrer eigenen Instanz eingerichtet. Bringt sie Demo-Daten mit, läuft sie sofort, noch ohne eigene Daten.',
    },
    {
        title: 'Eigene Daten anschließen',
        body: 'Passt die Lösung, stellen Sie im Portal auf Ihre eigenen Daten um. Wenn nicht, entfernen Sie sie wieder.',
    },
]

export default async function MarketplacePage() {
    await requireSession()
    const [useCases, { addons }, dataStructures, meta] = await Promise.all([
        getCatalogSummaries('usecase'),
        listAddons(),
        getCatalogSummaries('datastructure'),
        getCatalogMeta(),
    ])

    // One line per section on what it is and how it relates to the use cases:
    // the three sections are one system.
    const sections = [
        {
            ...catalogPreview(
                'use-case',
                'Anwendungsfälle',
                '/use-cases',
                useCases.map((entry) => ({ id: entry.id, title: entry.displayName, summary: entry.description, meta: entry.maintainer, href: catalogEntryHref(entry.id) })),
            ),
            hint: 'Fertige Lösungen für eine Aufgabe - samt der nötigen Datenstrukturen.',
        },
        {
            ...catalogPreview(
                'addon',
                'Add-ons',
                '/add-ons',
                addons.map(({ listing }) => ({ id: listing.id, title: listing.displayName, summary: listing.summary, meta: listing.publisher, href: `/add-ons/${listing.id}` })),
            ),
            hint: 'Zusätzliche Werkzeuge für Ihre Instanz - die Einrichtung übernimmt Ihr Betrieb.',
        },
        {
            // Data structures have no page of their own yet, so their rows lead to the list.
            ...catalogPreview(
                'data-structure',
                'Datenstrukturen',
                '/datastructures',
                dataStructures.map((entry) => ({ id: entry.id, title: entry.displayName, summary: entry.description, meta: entry.maintainer, href: '/datastructures' })),
            ),
            hint: 'Gemeinsame Datenformate - damit Lösungen zu Ihren Daten passen.',
        },
    ]

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
            <PageHeader
                title="Lösungen anderer Kommunen nachnutzen"
                lead="Sie wollen in Ihrer Kommune ein Problem lösen oder eine Idee umsetzen? Gut möglich, dass eine andere Kommune dafür schon eine Lösung auf CIVITAS/CORE gebaut hat. Die übernehmen Sie hier, statt neu zu bauen."
                actions={
                    // PackagePlus means "contribute" (design system §6); outlined, because the search is the main action.
                    <Link href={WIZARD_PATH} className={buttonClass('secondary')}>
                        <PackagePlus aria-hidden className="size-4" />
                        Eigene Lösung teilen
                    </Link>
                }
            />

            <CatalogSearchForm />

            <section aria-labelledby="ablauf-heading">
                <h2 id="ablauf-heading" className="text-xl font-semibold text-foreground">
                    So funktioniert’s
                </h2>
                <NumberedSteps steps={STEPS} className="mt-8" />
            </section>

            <CatalogHighlights sections={sections} heading="Im Katalog" />

            <CatalogFreshness meta={meta} />
        </div>
    )
}
