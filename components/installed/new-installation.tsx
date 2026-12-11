'use client'

import { useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode, type Ref } from 'react'

import { InstallOutcomeView } from '@/components/catalog/install-outcome'
import type { InstallOutcome } from '@/lib/install-actions'
import { INSTALL_RESULT_KEY, readInstallOutcome } from '@/lib/install-result'

/** The card of what was just installed: in view, outlined, with the install's result above it. */
export function NewInstallation({ installationId, children }: { installationId: string; children: ReactNode }) {
    const card = useRef<HTMLDivElement>(null)
    const raw = useSyncExternalStore(subscribe, keptResult, () => null)
    const outcome = useMemo(() => readInstallOutcome(raw, installationId), [raw, installationId])
    useEffect(() => {
        card.current?.focus({ preventScroll: true })
        card.current?.scrollIntoView({ block: 'start' })
    }, [installationId])
    return (
        <NewInstallationView outcome={outcome} cardRef={card}>
            {children}
        </NewInstallationView>
    )
}

export function NewInstallationView({ outcome, cardRef, children }: { outcome?: InstallOutcome; cardRef?: Ref<HTMLDivElement>; children?: ReactNode }) {
    return (
        <div ref={cardRef} tabIndex={-1} role="group" aria-label="Gerade installiert" className="flex scroll-mt-4 flex-col gap-3 rounded-xl ring-2 ring-success/40 ring-offset-4 ring-offset-background outline-none">
            {outcome && <InstallOutcomeView outcome={outcome} />}
            {children}
        </div>
    )
}

const subscribe = () => () => {}

function keptResult(): string | null {
    try {
        return window.sessionStorage.getItem(INSTALL_RESULT_KEY)
    } catch {
        return null
    }
}
