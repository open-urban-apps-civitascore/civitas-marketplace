'use client'

import { createContext, startTransition, useActionState, useContext, useState, type ReactNode } from 'react'
import { Trash2 } from 'lucide-react'

import { Button, ExternalAnchor } from '@/components/ui/button'
import { ConfirmDialog, Consequences } from '@/components/ui/confirm-dialog'
import { Notice, NoticeList, type NoticeTone } from '@/components/ui/notice'
import { uninstallInstallation, type UninstallResult } from '@/lib/install-actions'
import type { UninstallSummary } from '@/lib/uninstall-summary'

type UninstallState = [result: UninstallResult | null, formAction: (data: FormData) => void, pending: boolean]

const UninstallContext = createContext<UninstallState | null>(null)

function useUninstall(): UninstallState {
    const state = useContext(UninstallContext)
    if (!state) throw new Error('UninstallButton and UninstallNotice belong inside an UninstallScope.')
    return state
}

/**
 * One uninstall: the button and its message share the result, so the message can stand beneath
 * the whole row of buttons instead of inside it (design system §4.4).
 */
export function UninstallScope({ children }: { children: ReactNode }) {
    const state = useActionState(uninstallInstallation, null)
    return <UninstallContext value={state}>{children}</UninstallContext>
}

/**
 * The button, and the question it asks first. The platform removes what the install CREATED; a
 * released dataset is refused with a message the notice shows.
 *
 * `size`: 'sm' in the header of an installation card, 'md' next to the other buttons of a use
 * case's detail page. `disabled`: set by a page that already knows the platform would refuse, and
 * says why in the element `describedBy` names; the server still decides on every click.
 */
export function UninstallButton({
    installationId,
    summary,
    size = 'sm',
    disabled = false,
    describedBy,
}: {
    installationId: string
    summary: UninstallSummary
    size?: 'sm' | 'md'
    disabled?: boolean
    describedBy?: string
}) {
    const [result, uninstall, pending] = useUninstall()
    const [asking, setAsking] = useState(false)
    if (result?.status === 'uninstalled') return null

    function confirm() {
        // Closed at once: the button shows the work, the notice beneath it the result.
        setAsking(false)
        const form = new FormData()
        form.set('installationId', installationId)
        startTransition(() => uninstall(form))
    }

    return (
        <>
            <Button
                variant="danger"
                icon={Trash2}
                pending={pending}
                disabled={disabled}
                aria-describedby={describedBy}
                onClick={() => setAsking(true)}
                className={size === 'sm' ? 'px-2.5 py-1 text-xs [&_svg]:size-3.5' : undefined}
            >
                {pending ? 'Deinstalliere …' : 'Deinstallieren'}
            </Button>
            {asking && <UninstallDialog summary={summary} onCancel={() => setAsking(false)} onConfirm={confirm} />}
        </>
    )
}

export function UninstallDialog({ summary, onCancel, onConfirm }: { summary: UninstallSummary; onCancel: () => void; onConfirm: () => void }) {
    return (
        <ConfirmDialog
            heading={`„${summary.title}“ deinstallieren?`}
            footnote="Entferntes lässt sich nicht zurückholen."
            onClose={onCancel}
            confirm={
                <Button variant="danger" icon={Trash2} onClick={onConfirm}>
                    Deinstallieren
                </Button>
            }
        >
            <Consequences happens={summary.removed} stays={summary.kept} happensLabel="Das wird entfernt" />
            {summary.note && <Notice tone="neutral">{summary.note}</Notice>}
        </ConfirmDialog>
    )
}

const TONES: Record<UninstallResult['status'], NoticeTone> = {
    uninstalled: 'success',
    conflict: 'error',
    invalid: 'error',
    error: 'error',
}

const TITLES: Record<UninstallResult['status'], string> = {
    uninstalled: 'Deinstalliert',
    conflict: 'Noch in Verwendung',
    invalid: 'Abgelehnt',
    error: 'Deinstallation fehlgeschlagen',
}

/** The result of the last click, once there is one. `datasetHref`: where a refusal can be resolved. */
export function UninstallNotice({ datasetHref, className }: { datasetHref?: string; className?: string }) {
    const [result] = useUninstall()
    if (!result) return null

    if (result.status === 'uninstalled') {
        // The detail is "Deinstalliert", then one remark per cleanup step (demo streams, Superset).
        const remarks = result.detail.split(' · ').slice(1)
        return (
            <Notice tone="success" title={TITLES.uninstalled} live className={className}>
                Alles, was die Installation angelegt hat, ist entfernt.
                {remarks.length > 0 && <NoticeList items={remarks} />}
            </Notice>
        )
    }
    return (
        <Notice
            tone={TONES[result.status]}
            title={TITLES[result.status]}
            live
            className={className}
            action={
                result.status === 'conflict' && datasetHref ? (
                    <ExternalAnchor href={datasetHref}>Datensatz im Portal öffnen</ExternalAnchor>
                ) : undefined
            }
        >
            {result.detail}
        </Notice>
    )
}
