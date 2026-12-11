import { CatalogFreshness } from '@/components/catalog/catalog-freshness'
import { UseCaseCatalog } from '@/components/catalog/use-case-catalog'
import { PageHeader } from '@/components/ui/layout'
import { isAssistantConfigured } from '@/lib/assistant/config'
import { getCatalogMeta, getCatalogSummaries } from '@/lib/catalog/source'
import { fetchInstalledCatalogEntryIds } from '@/lib/installations'
import { requireSession } from '@/lib/session'

/**
 * The use-case catalogue, laid out as in the clickdummy: title, one line on
 * what is listed here, freshness, then search, filters and the cards.
 *
 * The list reads search and filters from the address itself: `?q=baum` opens it filtered.
 */
export default async function UseCasesPage() {
    await requireSession()
    const [useCases, meta, installedIds] = await Promise.all([
        getCatalogSummaries('usecase'),
        getCatalogMeta(),
        // Which bundles are installed comes from the platform's provenance, not from
        // marketplace bookkeeping: the catalogue id is recorded on every install.
        fetchInstalledCatalogEntryIds(),
    ])

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            <div>
                <PageHeader
                    title="Anwendungsfälle"
                    lead="Fertige Lösungen für eine Aufgabe, in einem Schritt in dieser Instanz installierbar - samt Datenstrukturen, Pipelines, Karten und Dashboards. Dazu Praxisbeispiele, die anderswo laufen und hier beschrieben sind."
                />
                <div className="mt-2">
                    <CatalogFreshness meta={meta} />
                </div>
            </div>

            <UseCaseCatalog entries={useCases} installedIds={[...installedIds]} assistant={isAssistantConfigured()} />
        </div>
    )
}
