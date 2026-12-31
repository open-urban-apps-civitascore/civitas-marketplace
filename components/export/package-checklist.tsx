import { CircleCheck } from 'lucide-react'

import { Button, ExternalAnchor } from '@/components/ui/button'
import { InlineNotice, Notice } from '@/components/ui/notice'
import { StatusPill } from '@/components/ui/status-pill'
import type { InventoryArtifact } from '@/lib/export-actions'
import { packageChecklist } from '@/lib/export/package-checklist'

/** For a dataset that cannot be shared yet: what a package is made of, and what of it is there. */
export function PackageChecklist({ artifacts, portalHref, onReload }: { artifacts: InventoryArtifact[]; portalHref?: string; onReload: () => void }) {
    const empty = artifacts.length === 0
    return (
        <Notice
            tone="warn"
            title={empty ? 'Dieser Datensatz ist noch leer' : 'Es fehlt noch eine eigene Datenstruktur'}
            action={
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    {portalHref && <ExternalAnchor href={portalHref}>Datensatz im Portal öffnen</ExternalAnchor>}
                    <Button onClick={onReload}>Neu laden</Button>
                </div>
            }
        >
            <p>Teilen kannst du ihn, sobald er im Portal eine eigene Datenstruktur hat. Ein gutes Paket hat alle vier:</p>
            <ul className="my-2 flex max-w-xl flex-col gap-1.5">
                {packageChecklist(artifacts).map(({ type, name, what, needed, present }) => (
                    <li key={type} className="flex items-baseline justify-between gap-3">
                        <span>
                            <span className="font-medium text-foreground">{name}</span> - {what}
                        </span>
                        {present ? (
                            <StatusPill tone="success" icon={CircleCheck}>
                                vorhanden
                            </StatusPill>
                        ) : (
                            <StatusPill tone="muted">{needed ? 'fehlt - nötig' : 'fehlt'}</StatusPill>
                        )}
                    </li>
                ))}
            </ul>
            <p>Ob der Datensatz ein Entwurf oder freigegeben ist, spielt fürs Teilen keine Rolle.</p>
        </Notice>
    )
}

const names = new Intl.ListFormat('de')

/** For a dataset that can be shared: what the other municipality would have to add itself. */
export function MissingParts({ artifacts }: { artifacts: InventoryArtifact[] }) {
    const missing = packageChecklist(artifacts).filter(({ present }) => !present)
    if (!missing.length) return null
    return (
        <InlineNotice tone="neutral">
            Nicht dabei: {names.format(missing.map(({ name }) => name))}. Teilen geht trotzdem - andere legen das dann selbst an.
        </InlineNotice>
    )
}
