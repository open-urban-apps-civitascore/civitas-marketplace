import { SharePageHead } from '@/components/export/share-tab-frame'
import { ShareTabsBar } from '@/components/export/share-tabs-nav'
import { exportConfig, exportReadiness } from '@/lib/export/config'
import { fetchShareRight } from '@/lib/export/share-permission'
import { requireSession } from '@/lib/session'

/**
 * The page "Teilen" with its three tabs, „In Arbeit · Veröffentlicht ·
 * Beendet“: the head, the tab bar, then the tab's own page.
 *
 * The right is read here for the tab bar's counts only. The layout is not
 * rendered again on navigation between the tabs, so each tab's page checks
 * the session and the right itself.
 */
export default async function ShareListsLayout({ children }: { children: React.ReactNode }) {
    await requireSession()
    const readiness = exportReadiness(exportConfig())
    const right = readiness === 'ready' ? await fetchShareRight() : undefined
    const canList = readiness === 'ready' && right === 'allowed'

    return (
        <div className="flex flex-col gap-6">
            <SharePageHead />
            <ShareTabsBar enabled={canList} />
            {children}
        </div>
    )
}
