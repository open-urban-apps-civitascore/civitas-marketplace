'use client'

import { useActionState } from 'react'
import { Loader2, PlayCircle } from 'lucide-react'

import { Notice, type NoticeTone } from '@/components/ui/notice'
import { streamCount } from '@/lib/demo-data'
import { startDemoData, type StartDemoDataResult } from '@/lib/simulator-actions'

/** A partial result is the person's to finish: starting again registers only the missing streams. */
const TONES: Record<StartDemoDataResult['status'], NoticeTone> = { ok: 'success', partial: 'warn', error: 'error' }

export function startFeedback(result: StartDemoDataResult): string {
    const failures = (result.failed ?? []).map(({ streamName, detail }) => `${streamName} (${detail})`).join(', ')
    switch (result.status) {
        case 'ok':
            return `Demo-Daten laufen: ${streamCount(result.registered ?? 0)}.`
        case 'partial':
            return `Demo-Daten laufen nur teilweise: ${streamCount(result.registered ?? 0)} gestartet, nicht gestartet: ${failures}.`
        default:
            return `Demo-Daten nicht gestartet: ${failures ? `${failures}.` : result.detail}`
    }
}

/**
 * Starts an installation's demo data: for a package that brings some, on an
 * instance with a simulator, when none runs - because the install went
 * without it, or the simulator forgot it on a restart. On success the page
 * re-renders and the live view takes this button's place.
 *
 * Button and result are two children of the caller's wrapping flex row, so
 * the result takes a line of its own beneath.
 */
export function StartDemoDataForm({
    installationId,
    catalogEntryId,
    className,
}: {
    installationId: string
    catalogEntryId: string
    className?: string
}) {
    const [result, formAction, pending] = useActionState(startDemoData, null)

    return (
        <>
            <form action={formAction} className={className}>
                <input type="hidden" name="installationId" value={installationId} />
                <input type="hidden" name="catalogEntryId" value={catalogEntryId} />
                <button
                    type="submit"
                    disabled={pending}
                    className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                >
                    {pending ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <PlayCircle aria-hidden className="size-3.5" />}
                    {pending ? 'Wird gestartet …' : 'Demo-Daten starten'}
                </button>
            </form>
            {result && (
                <Notice tone={TONES[result.status]} live className="basis-full">
                    {startFeedback(result)}
                </Notice>
            )}
        </>
    )
}

/** The installed page's row in the live panel's place. */
export function StartDemoDataRow({ installationId, catalogEntryId }: { installationId: string; catalogEntryId: string }) {
    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b bg-muted/20 px-4 py-2">
            <span className="text-xs font-medium text-foreground">Demo-Daten</span>
            <span className="text-xs text-muted-foreground">Keine Demo-Daten aktiv</span>
            <StartDemoDataForm installationId={installationId} catalogEntryId={catalogEntryId} className="ml-auto" />
        </div>
    )
}
