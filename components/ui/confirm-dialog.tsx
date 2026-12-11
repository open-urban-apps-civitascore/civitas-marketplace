'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'

/** The question before something that cannot be taken back. `confirm` is the button that names the deed. */
export function ConfirmDialog({
    heading,
    busy = false,
    onClose,
    cancelLabel = 'Behalten',
    confirm,
    footnote,
    children,
}: {
    heading: string
    busy?: boolean
    onClose: () => void
    cancelLabel?: string
    confirm?: ReactNode
    footnote: string
    children: ReactNode
}) {
    const titleId = useId()
    const footer = useRef<HTMLDivElement>(null)
    // While the work runs the dialog stays: closing it would hide how it ended.
    const close = busy ? () => {} : onClose
    // „Behalten“ has the focus first, so a quick Enter keeps everything. After the Modal's own focus
    // move, which it makes on the dialog box: a parent's effects run after its children's.
    useEffect(() => {
        footer.current?.querySelector<HTMLButtonElement>('button')?.focus()
    }, [])
    return (
        <Modal open onClose={close} labelledBy={titleId} className="max-w-lg">
            <div className="flex items-start justify-between gap-3 border-b p-5">
                <h2 id={titleId} className="text-lg font-semibold text-foreground">
                    {heading}
                </h2>
                <button
                    type="button"
                    onClick={close}
                    disabled={busy}
                    aria-label="Schließen"
                    className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                >
                    <X className="size-5" />
                </button>
            </div>
            <div className="flex flex-col gap-4 overflow-y-auto p-5 text-sm">{children}</div>
            <div className="flex flex-col gap-3 border-t p-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-muted-foreground">{footnote}</p>
                <div ref={footer} className="flex shrink-0 flex-wrap justify-end gap-2">
                    <Button onClick={close} disabled={busy}>
                        {cancelLabel}
                    </Button>
                    {confirm}
                </div>
            </div>
        </Modal>
    )
}

/** What happens and what stays: two short lists, so the consequence and the reassurance do not blur. */
export function Consequences({ happens, stays, happensLabel = 'Das passiert' }: { happens: ReactNode[]; stays: ReactNode[]; happensLabel?: string }) {
    return (
        <>
            <ConsequenceList label={happensLabel} lines={happens} />
            <ConsequenceList label="Das bleibt" lines={stays} />
        </>
    )
}

function ConsequenceList({ label, lines }: { label: string; lines: ReactNode[] }) {
    if (lines.length === 0) return null
    return (
        <div className="flex flex-col gap-1.5">
            <p className="text-xs text-muted-foreground">{label}</p>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-foreground">
                {lines.map((line, index) => (
                    <li key={index}>{line}</li>
                ))}
            </ul>
        </div>
    )
}
