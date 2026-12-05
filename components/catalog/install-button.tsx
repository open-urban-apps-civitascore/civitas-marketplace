'use client'

import { useActionState } from 'react'
import { Download } from 'lucide-react'

import { SubmitButton } from '@/components/catalog/submit-button'
import { Notice, type NoticeTone } from '@/components/ui/notice'
import { installEntry, type InstallResult } from '@/lib/install-actions'

/** Shared by every install surface (button, dialog, assistant), so they read identically. */
export const INSTALL_RESULT_TONES: Record<InstallResult['status'], NoticeTone> = {
    created: 'success',
    conflict: 'neutral',
    invalid: 'error',
    error: 'error',
}

export function feedbackText(result: InstallResult): string {
    switch (result.status) {
        case 'created':
            return `Installiert - ${result.detail}`
        case 'conflict':
            return `Bereits installiert: ${result.detail}`
        case 'invalid':
            return `Abgelehnt (400): ${result.detail}`
        default:
            // Status 0: the request never reached the platform, so there is no code to show.
            return result.httpStatus
                ? `Fehler (${result.httpStatus}): ${result.detail}`
                : `Fehler: ${result.detail}`
    }
}

export function InstallButton({
    entryId,
    installed = false,
}: {
    entryId: string
    /** Already present in this instance: the card's badge then stands in for the button. */
    installed?: boolean
}) {
    const [result, formAction, pending] = useActionState(installEntry, null)
    // Also latch on a fresh success, so the button closes immediately instead of
    // waiting for the revalidated page to arrive.
    const done = installed || result?.status === 'created'

    // Installed: a disabled button would only repeat the badge. An install from
    // here re-renders the page as installed (revalidatePath) while this
    // component stays mounted, so its message stays readable.
    if (installed && !result) return null

    return (
        <div className="flex min-w-0 flex-1 flex-col gap-2">
            {!done && (
                <form action={formAction}>
                    <input type="hidden" name="entryId" value={entryId} />
                    <SubmitButton
                        pending={pending}
                        icon={Download}
                        label="Installieren"
                        pendingLabel="Installiere …"
                    />
                </form>
            )}
            {/* The minted URN has almost no break opportunities: `wrap-anywhere` lets the card's row shrink it. */}
            {result && (
                <Notice tone={INSTALL_RESULT_TONES[result.status]} live className="wrap-anywhere">
                    {feedbackText(result)}
                </Notice>
            )}
        </div>
    )
}
