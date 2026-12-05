'use client'

import { useActionState } from 'react'
import { GitPullRequest } from 'lucide-react'

import { SubmitButton } from '@/components/catalog/submit-button'
import { ExternalAnchor } from '@/components/ui/button'
import { Notice, type NoticeTone } from '@/components/ui/notice'
import { proposeAddonInstall, type AddonInstallResult } from '@/lib/addon-install-actions'

/** Already proposed, already there or not set up: facts, or the operator's to settle (design system §4.4). */
const TONES: Record<AddonInstallResult['status'], NoticeTone> = {
    proposed: 'success',
    'already-open': 'neutral',
    'already-registered': 'neutral',
    unconfigured: 'neutral',
    error: 'error',
}

/**
 * The wording says "vorschlagen", not "installieren", because that is what
 * actually happens: the marketplace opens a pull request and a human decides.
 * Promising an install here would be the one dishonest label in the flow.
 */
export function AddonInstallButton({ entryId }: { entryId: string }) {
    const [result, formAction, pending] = useActionState(proposeAddonInstall, null)

    return (
        <div className="flex min-w-0 flex-col gap-2">
            <form action={formAction}>
                <input type="hidden" name="entryId" value={entryId} />
                <SubmitButton
                    pending={pending}
                    icon={GitPullRequest}
                    label="Installation vorschlagen"
                    pendingLabel="Erstelle Pull Request …"
                />
            </form>

            {result && (
                <Notice
                    tone={TONES[result.status]}
                    live
                    action={result.prUrl ? <ExternalAnchor href={result.prUrl}>Pull Request öffnen</ExternalAnchor> : undefined}
                >
                    {result.detail}
                </Notice>
            )}
        </div>
    )
}
