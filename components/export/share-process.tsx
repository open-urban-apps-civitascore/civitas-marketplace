import Link from 'next/link'

import { Section } from '@/components/ui/layout'
import { NumberedSteps } from '@/components/ui/numbered-steps'
import { PHASES, phaseTitle, type PhaseKey } from '@/lib/export/share-stages'
import type { ShareTabs } from '@/lib/export/share-tabs'
import { WIZARD_PATH } from '@/lib/export/wizard-address'

// No hooks and no server code: the list and its tests render these alike.

const BODIES: Record<PhaseKey, string> = {
    submitted: 'Du wählst einen Datensatz und ergänzt den Steckbrief. Daraus entsteht das Paket, das du zur Prüfung einreichst.',
    review: 'Das Katalog-Team sieht sich das Paket bei GitLab an. Ist es angenommen, schlägst du mit einem Klick den Katalog-Eintrag vor - auch den prüft das Team.',
    listed: 'Der Anwendungsfall steht im Katalog. Andere finden ihn im Marktplatz und können ihn nachnutzen.',
}

/** The three phases of sharing, named as on a row before its hand-in. */
const STEPS = PHASES.map((phase) => ({ title: phaseTitle(phase, false), body: BODIES[phase.key] }))

/** A first visit: nothing started, in progress, published or ended. Never claimed while the browser or GitLab is unread or GitLab failed. */
export function nothingSharedYet(view: { draftsReady: boolean; rows: unknown[] | null; error?: string; tabs: Pick<ShareTabs, 'counts' | 'ended'> }): boolean {
    if (!view.draftsReady || view.rows === null || view.error) return false
    const { counts, ended } = view.tabs
    return counts.inProgress === 0 && counts.published === 0 && ended.length === 0
}

/** „In Arbeit“ on a first visit: how sharing goes, in place of an empty list. Later the rows show it. */
export function ShareProcessIntro() {
    return (
        <Section title="Noch nichts geteilt - so läuft es ab">
            <NumberedSteps steps={STEPS} />
            <Link href={WIZARD_PATH} className="self-start text-sm font-medium text-primary underline-offset-2 hover:underline">
                Neu teilen
            </Link>
        </Section>
    )
}
