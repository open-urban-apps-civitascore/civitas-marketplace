import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// The pages' notices come with the right check, which would reach for the session.
vi.mock('@/lib/session', () => ({ getAccessToken: vi.fn(async () => 'test-token') }))
// The list's rows ask the server only after a click, which a static render never makes.
vi.mock('@/lib/export-actions', () => ({ deleteShare: vi.fn(), planShareDeletion: vi.fn(), proposeSharedCatalogEntry: vi.fn() }))
vi.mock('next/link', () => ({
    default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement('a', { href, ...rest }, children),
}))

import { InProgress } from '@/components/export/in-progress'
import { nothingSharedYet } from '@/components/export/share-process'
import { ShareListAccess, SharePageHead, ShareTabFrame } from '@/components/export/share-tab-frame'
import { EmptyTab, TAB_LEADS } from '@/components/export/share-tab-states'
import type { ShareDraft } from '@/lib/export/share-drafts'
import type { SharedPackageRow } from '@/lib/export/share-listing'
import { LISTING_HIDDEN_BECAUSE } from '@/lib/export/share-permission'
import { shareTabs, type ShareTab, type ShareTabs } from '@/lib/export/share-tabs'

/** What a reader meets: the text, without markup. */
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const render = (element: ReturnType<typeof createElement>) => renderToStaticMarkup(element)

describe('an empty tab', () => {
    it('says that nothing is in progress, and leads to the wizard in the words of the page’s button', () => {
        const html = render(createElement(EmptyTab, { tab: 'in-progress' }))
        expect(text(html)).toBe('Gerade ist nichts in Arbeit. Was du anfängst oder einreichst, steht hier, bis es im Katalog ist. Neu teilen')
        expect(html).toContain('<a href="/export/new"')
        // A link that looks like text: the button next to the heading stays the page's one primary.
        expect(html).not.toContain('bg-primary')
    })

    it('says that nothing is published, and where to look meanwhile', () => {
        const html = render(createElement(EmptyTab, { tab: 'published' }))
        expect(text(html)).toBe(
            'Von dieser Instanz steht noch nichts im Katalog. Ein Paket kommt hierher, wenn die Prüfung durch ist - den Stand siehst du unter „In Arbeit“. Neu teilen',
        )
    })

    it('says only that nothing ended', () => {
        const html = render(createElement(EmptyTab, { tab: 'ended' }))
        expect(text(html)).toBe('Noch nichts beendet.')
        expect(html).not.toContain('<a ')
    })

    it('has a lead for „Veröffentlicht“ and „Beendet“', () => {
        expect(TAB_LEADS['in-progress']).toBeUndefined()
        expect(TAB_LEADS.published).toContain('Herausnehmen kann einen Eintrag nur das Katalog-Team.')
        expect(TAB_LEADS.ended).toBe('Was zurückgezogen, nicht angenommen, entfernt oder aus dem Katalog genommen wurde, mit Datum und Namen, soweit GitLab sie kennt. Dort bleibt alles erhalten.')
    })
})

describe('the list „In Arbeit“', () => {
    const WEB = 'https://gitlab.example/group/catalog/-/merge_requests'
    const draft = (step: 1 | 2): ShareDraft => ({
        datasetId: 'ds 1',
        datasetName: 'Bäume',
        savedAt: '2026-10-16T12:00:00Z',
        startedAt: '2026-10-12T10:00:00Z',
        step,
        basics: {},
        metadata: { fields: {}, themes: [], media: [] },
        targetKey: 't',
        demoExcluded: [],
    })
    const inReview: SharedPackageRow = {
        key: 't#export/regen-1.0.0',
        targetKey: 't',
        targetLabel: 'Ablage',
        slug: 'regen',
        version: '1.0.0',
        displayName: 'Regen',
        bundleMr: { url: `${WEB}/7`, state: 'opened' },
    }
    const list = (props: Partial<Parameters<typeof InProgress>[0]>) =>
        renderToStaticMarkup(createElement(InProgress, { drafts: [], rows: [], loaded: 1, onReload: () => {}, onDiscard: () => {}, ...props }))

    it('leads a started share back into the wizard, at the step it was saved at', () => {
        const html = list({ drafts: [draft(2)] })
        expect(html).toContain('href="/export/new?source=dataset:ds%201&amp;step=steckbrief"')
        expect(text(html)).toContain('Angefangen am 12.10. - noch nicht eingereicht')
        expect(list({ drafts: [draft(1)] })).toContain('href="/export/new?source=dataset:ds%201&amp;resume=1"')
    })

    it('offers no way on for a started share whose dataset is gone', () => {
        const html = list({ drafts: [draft(2)], datasets: [{ id: 'other', name: 'Andere' }] })
        expect(text(html)).toContain('Der Datensatz „Bäume“ ist auf dieser Instanz nicht mehr da · du bist dran: Zwischenstand verwerfen')
        expect(html).not.toContain('/export/new')
    })

    it('lists every row, with no cut-off and none of the links to the pages the tabs replace', () => {
        const rows = Array.from({ length: 5 }, (_, index) => ({ ...inReview, key: `${inReview.key}-${index}`, displayName: `Regen ${index}` }))
        const html = list({ drafts: [draft(2)], rows: shareTabs(rows).inProgress })
        for (let index = 0; index < 5; index++) expect(text(html)).toContain(`Regen ${index}`)
        expect(html).toContain(`href="${WEB}/7"`)
        expect(text(html)).not.toMatch(/Alle \d+ anzeigen|Weniger anzeigen|Geteilte Pakete|Alle geteilten Pakete/)
        expect(html).not.toContain('/export/shared')
    })

    it('says that nothing is in progress once GitLab answered, and waits for it before', () => {
        expect(text(list({}))).toContain('Gerade ist nichts in Arbeit.')
        expect(text(list({ rows: null }))).toBe('Stand bei GitLab wird abgefragt …')
    })

    it('keeps the started shares when GitLab could not be read, and says so', () => {
        const html = text(list({ drafts: [draft(2)], rows: [], error: 'GitLab-Fehler (500)' }))
        expect(html).toContain('Bäume')
        expect(html).toContain('Was bei GitLab offen ist, ließ sich gerade nicht abfragen (GitLab-Fehler (500)).')
        expect(html).not.toContain('Gerade ist nichts in Arbeit.')
    })
})

describe('why a tab stays empty for a person', () => {
    const access = (tab: 'in-progress' | 'published' | 'ended', readiness: 'ready' | 'missing-targets' | 'missing-token', right?: 'allowed' | 'refused' | 'unknown') =>
        text(render(createElement(ShareListAccess, { tab, readiness, right })))

    it('says that sharing is not set up, and that started shares still show in „In Arbeit“', () => {
        expect(access('in-progress', 'missing-targets')).toBe(
            'Teilen ist auf dieser Instanz noch nicht eingerichtet Einreichen geht erst, wenn der Betrieb einen Ablageort und einen GitLab-Zugang eingerichtet hat. Was du in diesem Browser angefangen hast, steht trotzdem hier.',
        )
        expect(access('published', 'missing-token')).toBe('Teilen ist auf dieser Instanz noch nicht eingerichtet Deshalb gibt es hier noch nichts zu sehen. Das Einrichten übernimmt der Betrieb.')
        expect(access('ended', 'missing-targets')).toContain('Deshalb gibt es hier noch nichts zu sehen.')
    })

    it('says who may see what was submitted, or that the right could not be checked', () => {
        expect(access('in-progress', 'ready', 'refused')).toBe(LISTING_HIDDEN_BECAUSE.refused)
        expect(access('published', 'ready', 'unknown')).toBe(LISTING_HIDDEN_BECAUSE.unknown)
        expect(access('ended', 'ready', undefined)).toBe(LISTING_HIDDEN_BECAUSE.unknown)
    })

    it('says nothing to a person who may see it', () => {
        expect(access('in-progress', 'ready', 'allowed')).toBe('')
    })

    it('is a neutral notice, never a warning or an error', () => {
        const html = render(createElement(ShareListAccess, { tab: 'published', readiness: 'ready', right: 'refused' }))
        expect(html).toContain('bg-muted/40')
        expect(html).not.toMatch(/border-(warn|error)/)
    })
})

describe('a first visit to „Teilen“', () => {
    const view = { draftsReady: true, rows: [], tabs: { counts: { inProgress: 0, published: 0 }, ended: [] } }
    const list = (props: Partial<Parameters<typeof InProgress>[0]>) =>
        render(createElement(InProgress, { drafts: [], rows: [], loaded: 1, onReload: () => {}, onDiscard: () => {}, ...props }))
    const counts = (inProgress: number, published: number) => ({ ...view, tabs: { ...view.tabs, counts: { inProgress, published } } })

    it('is one with nothing started, in progress, published or ended', () => {
        expect(nothingSharedYet(view)).toBe(true)
        expect(nothingSharedYet(counts(1, 0))).toBe(false)
        expect(nothingSharedYet(counts(0, 2))).toBe(false)
        expect(nothingSharedYet({ ...view, tabs: { ...view.tabs, ended: [{} as ShareTabs['ended'][number]] } })).toBe(false)
    })

    it('is not claimed while the lists load, or when GitLab could not be read', () => {
        expect(nothingSharedYet({ ...view, draftsReady: false })).toBe(false)
        expect(nothingSharedYet({ ...view, rows: null })).toBe(false)
        expect(nothingSharedYet({ ...view, error: 'GitLab-Fehler (500)' })).toBe(false)
    })

    it('shows the three steps openly in place of the empty list, with the way into the wizard', () => {
        const html = list({ nothingShared: true })
        expect(text(html)).toBe(
            'Noch nichts geteilt - so läuft es ab ' +
                '01 Einreichen Du wählst einen Datensatz und ergänzt den Steckbrief. Daraus entsteht das Paket, das du zur Prüfung einreichst. ' +
                '02 In Prüfung Das Katalog-Team sieht sich das Paket bei GitLab an. Ist es angenommen, schlägst du mit einem Klick den Katalog-Eintrag vor - auch den prüft das Team. ' +
                '03 Im Katalog Der Anwendungsfall steht im Katalog. Andere finden ihn im Marktplatz und können ihn nachnutzen. ' +
                'Neu teilen',
        )
        expect(html).toContain('<a href="/export/new"')
        // Nothing to fold open, and the head's button stays the page's one primary.
        expect(html).not.toMatch(/aria-expanded|inert|bg-primary/)
    })

    it('says only that nothing is in progress once something was shared', () => {
        expect(text(list({}))).not.toContain('so läuft es ab')
    })
})

describe('the head of „Teilen“', () => {
    it('says what is shared, and starts a share', () => {
        const html = render(createElement(SharePageHead))
        expect(text(html)).toBe('Teilen Geteilt wird der Aufbau, nie die Daten. Neu teilen')
        expect(html).toMatch(/<a href="\/export\/new" class="[^"]*bg-primary/)
    })
})

describe('the frame of a tab', () => {
    const frame = (tab: ShareTab) => render(createElement(ShareTabFrame, { tab } as Parameters<typeof ShareTabFrame>[0], 'Liste'))

    it('puts no line between the tabs and the list of „In Arbeit“, whose rows say who is next', () => {
        expect(frame('in-progress')).not.toMatch(/<p[ >]/)
        expect(text(frame('published'))).toContain('Was aus dieser Instanz im Katalog steht.')
        expect(text(frame('ended'))).toContain('Dort bleibt alles erhalten.')
    })
})
