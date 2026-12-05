'use client'

import { createContext, useActionState, useContext, type ReactNode } from 'react'
import { Loader2, Trash2 } from 'lucide-react'

import { buttonClass, ExternalAnchor } from '@/components/ui/button'
import { Notice, NoticeList, type NoticeTone } from '@/components/ui/notice'
import { uninstallInstallation, type UninstallResult } from '@/lib/install-actions'
import { cn } from '@/lib/utils'

type UninstallState = [result: UninstallResult | null, formAction: (data: FormData) => void, pending: boolean]

const UninstallContext = createContext<UninstallState | null>(null)

function useUninstall(): UninstallState {
    const state = useContext(UninstallContext)
    if (!state) throw new Error('UninstallForm and UninstallNotice belong inside an UninstallScope.')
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
 * The button. The platform tears down everything the install CREATED and keeps what other active
 * installations still use; a released dataset is refused with a message the notice shows.
 *
 * `size`: 'sm' in the header of an installation card, 'md' next to the other buttons of a use
 * case's detail page. `disabled`: set by a page that already knows the platform would refuse, and
 * says why in the element `describedBy` names; the server still decides on every click.
 */
export function UninstallForm({
    installationId,
    size = 'sm',
    disabled = false,
    describedBy,
}: {
    installationId: string
    size?: 'sm' | 'md'
    disabled?: boolean
    describedBy?: string
}) {
    const [result, formAction, pending] = useUninstall()
    if (result?.status === 'uninstalled') return null

    const iconClass = size === 'md' ? 'size-4' : 'size-3.5'
    return (
        <form
            action={formAction}
            onSubmit={(event) => {
                // Native confirm keeps the destructive step deliberate without a dialog stack.
                if (!window.confirm('Installation wirklich deinstallieren? Alle dabei angelegten Artefakte werden entfernt.')) {
                    event.preventDefault()
                }
            }}
        >
            <input type="hidden" name="installationId" value={installationId} />
            <button
                type="submit"
                disabled={pending || disabled}
                aria-describedby={describedBy}
                className={cn(buttonClass('danger'), size === 'sm' && 'px-2.5 py-1 text-xs')}
            >
                {pending ? <Loader2 className={`${iconClass} animate-spin`} /> : <Trash2 className={iconClass} />}
                {pending ? 'Deinstalliere …' : 'Deinstallieren'}
            </button>
        </form>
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
                Alle dabei angelegten Artefakte wurden entfernt.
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
