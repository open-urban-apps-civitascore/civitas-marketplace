import type { ReactNode } from 'react'

import { feedbackText } from '@/components/catalog/install-button'
import { InstallOutcomeView } from '@/components/catalog/install-outcome'
import { ExternalAnchor } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import type { InstallResult } from '@/lib/install-actions'

/** The install dialog's last view: what is there now and how to reach it, so nobody has to look for it elsewhere. */
export function InstalledView({
    result,
    draft,
    overview,
    installationHref,
}: {
    result: InstallResult
    /** Installed as a draft: the data waits for the release. */
    draft: boolean
    /** The page's own overview of the installation; without it the result is told as a list. */
    overview?: ReactNode
    installationHref?: string
}) {
    const { outcome } = result
    return (
        <>
            {draft && (
                <Notice tone="neutral" title="Noch ein Entwurf">
                    Daten fließen erst, wenn der Datensatz im Portal freigegeben ist.
                </Notice>
            )}
            {overview
                ? outcome?.steps.filter(({ tone }) => tone !== 'success').map(({ tone, text, link }) => (
                      <Notice key={text} tone={tone}>
                          {text} {link && <ExternalAnchor href={link.href}>{link.label}</ExternalAnchor>}
                      </Notice>
                  ))
                : outcome
                  ? <InstallOutcomeView outcome={outcome} installationHref={installationHref} />
                  : <Notice tone="success">{feedbackText(result)}</Notice>}
            {overview}
        </>
    )
}
