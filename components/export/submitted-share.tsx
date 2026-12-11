import Link from 'next/link'

import { ProposalOutcome } from '@/components/export/catalog-proposal'
import { ShareSteps } from '@/components/export/share-steps'
import { InProgressLink } from '@/components/export/source-picker'
import { Button, buttonClass } from '@/components/ui/button'
import { Section } from '@/components/ui/layout'
import { Notice, Pending } from '@/components/ui/notice'
import type { ExportActionResult } from '@/lib/export-actions'
import { declinedProposal, declineOf, removalDeclineShown } from '@/lib/export/declines'
import type { SharedPackageRow } from '@/lib/export/share-listing'
import { rowOutcome, rowProgress, turnedDown } from '@/lib/export/share-tabs'
import { newVersionHref, type SubmittedVersion } from '@/lib/export/wizard-address'
import { catalogEntryHref } from '@/lib/use-case-catalog/path'

/** Another instance may use the same name: the row from this dataset comes first. */
export function submittedRow(rows: readonly SharedPackageRow[], shared: SubmittedVersion, datasetId: string): SharedPackageRow | undefined {
    const same = rows.filter((row) => row.slug === shared.slug && row.version === shared.version)
    return same.find((row) => row.source?.id === datasetId) ?? same[0]
}

/** The end of a share: the version is in the catalogue. */
export function ListedShare({ name, version, packageId }: { name: string; version: string; packageId?: string }) {
    return (
        <Section title={`„${name}“ ist jetzt im Katalog`}>
            <Notice tone="success" live>
                Version {version} ist geprüft und veröffentlicht. Andere Kommunen können den Anwendungsfall jetzt finden und nachnutzen.
            </Notice>
            <div className="flex flex-wrap gap-2">
                {packageId && (
                    <Link href={catalogEntryHref(packageId)} className={buttonClass('primary')}>
                        Im Katalog ansehen
                    </Link>
                )}
                <Link href="/export/shared" className={buttonClass('secondary')}>
                    Fertig
                </Link>
            </div>
        </Section>
    )
}

/** Step 3 of a share already submitted, from GitLab alone: after a reload the form is gone. */
export function SubmittedShare({
    shared,
    row,
    reading,
    person,
    suggested,
    catalogBlocker,
    checking,
    proposing,
    outcome,
    onCheck,
    onPropose,
}: {
    shared: SubmittedVersion
    row?: SharedPackageRow
    reading: 'loading' | 'failed' | 'read'
    person?: string
    suggested?: string
    catalogBlocker?: string
    checking: boolean
    proposing: boolean
    outcome?: ExportActionResult
    onCheck: () => void
    onPropose: (row: SharedPackageRow) => void
}) {
    if (!row) {
        if (reading === 'loading') return <Pending>Stand bei GitLab wird abgefragt …</Pending>
        return (
            <Notice tone={reading === 'failed' ? 'error' : 'neutral'} action={<Button pending={checking} onClick={onCheck}>Erneut versuchen</Button>}>
                {reading === 'failed' ? 'Der Stand ließ sich gerade nicht abfragen.' : `Version ${shared.version} steht bei GitLab noch nicht in der Liste.`}
            </Notice>
        )
    }
    const progress = rowProgress(row)
    const ended = progress.states.propose === 'later'
    const { bundle, catalog } = row
    const shareOutcome = rowOutcome(row, progress)
    if (shareOutcome === 'listed') return <ListedShare name={row.displayName} version={row.version} packageId={row.packageId} />
    // The listing reads a package only once it is merged: a "no" to it stands on its proposal.
    const packageNo = shareOutcome === 'declined' ? declinedProposal(row.proposals ?? [], 'bundle') : undefined
    return (
        <>
            <div>
                <h2 className="text-xl font-semibold">{ended ? row.displayName : `${row.displayName} Version ${row.version} ist eingereicht`}</h2>
                {!ended && (
                    <p className="mt-1 text-sm text-muted-foreground">
                        Den Stand siehst du hier und jederzeit unter „In Arbeit“. Am Steckbrief lässt sich für diese Version nichts mehr ändern.
                    </p>
                )}
            </div>
            {ended ? (
                <Notice
                    tone="neutral"
                    action={
                        <Link href="/export/ended" className="font-medium text-primary underline-offset-2 hover:underline">
                            Zu „Beendet“
                        </Link>
                    }
                >
                    {`Version ${row.version} ist beendet (${progress.summary}).`}
                </Notice>
            ) : (
                <ShareSteps
                    person={person}
                    progress={progress}
                    pendingIntent={proposing ? 'catalog' : checking ? 'status' : undefined}
                    busy={proposing || checking}
                    catalogBlocker={catalogBlocker}
                    canCheck
                    bundleMrUrl={row.bundleMr.url}
                    catalogMrUrl={catalog?.mrUrl}
                    removalMrUrl={bundle?.removal?.mrUrl}
                    version={row.version}
                    suggested={suggested}
                    declines={{ review: bundle?.declined ?? (packageNo && declineOf(packageNo)), listing: catalog?.state === 'declined' ? catalog.declined : undefined }}
                    removalDeclined={removalDeclineShown(bundle, catalog)}
                    // Submitted already: the first step offers no button.
                    onPropose={() => {}}
                    onCheck={onCheck}
                    onCatalog={() => onPropose(row)}
                />
            )}
            {outcome && <ProposalOutcome result={outcome} />}
            <div className="flex flex-wrap items-center gap-4 text-sm">
                {turnedDown(shareOutcome) && (
                    <Link href={newVersionHref({ datasetId: row.source?.id, slug: row.slug, version: row.version })} className={buttonClass('primary')}>
                        Neue Version teilen
                    </Link>
                )}
                {!ended && <InProgressLink />}
            </div>
        </>
    )
}
