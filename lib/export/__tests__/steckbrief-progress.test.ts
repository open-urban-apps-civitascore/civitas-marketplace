import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { MetadataForm } from '@/components/export/metadata-form'
import { PartPanel, SteckbriefLayout } from '@/components/export/steckbrief-layout'
import { METADATA_GROUPS } from '@/lib/export/metadata'
import { groupMarks, requiredMarks, voluntaryParts, type SteckbriefPart } from '@/lib/export/steckbrief-progress'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
const group = (title: string) => METADATA_GROUPS.find((entry) => entry.title === title)!

const basics = {
    displayName: 'Baumkataster', description: '', slug: 'baeume', publisher: 'stadt', version: '1.0.0', domain: 'general',
    maintainer: 'Stadt Musterhausen', maintainerOrg: 'musterhausen', license: ' ', keywords: '', changeNote: '',
}

describe('what counts as filled in', () => {
    it('counts the five required fields, with what is filled in already', () => {
        expect(requiredMarks(basics, false).map(({ label, filled }) => [label, filled])).toEqual([
            ['Name', true], ['Herausgeber', true], ['Lizenz', false], ['Version', true], ['Kurzbeschreibung', false],
        ])
    })

    it('counts a version only when it is one, and „Was hast du geändert?“ only where it is asked', () => {
        expect(requiredMarks({ ...basics, version: '1.0' }, false).find((mark) => mark.label === 'Version')?.filled).toBe(false)
        expect(requiredMarks(basics, true)[0]).toMatchObject({ label: 'Änderung', filled: false })
    })

    it('counts a Herausgeber only from the list, as the form does', () => {
        expect(requiredMarks({ ...basics, maintainerOrg: '' }, false).find((mark) => mark.label === 'Herausgeber')?.filled).toBe(false)
    })

    it('counts a group’s visible fields, the lead organisation also while it follows the Herausgeber', () => {
        const draft = { fields: { 'implementation.status': 'live', 'implementation.stack': '  ' }, themes: [], media: [] }
        const marks = groupMarks(group('Umsetzung & Beteiligte'), draft, false)
        expect(marks).toHaveLength(5)
        expect(marks.filter((mark) => mark.filled)).toHaveLength(1)
        expect(groupMarks(group('Umsetzung & Beteiligte'), draft, true).filter((mark) => mark.filled)).toHaveLength(2)
    })
})

const part = (filled: boolean[], more: Partial<SteckbriefPart> = {}): SteckbriefPart => ({
    id: 'kontakt', title: 'Kontakt', group: 'voluntary',
    marks: filled.map((one, index) => ({ id: `feld-${index}`, label: `Feld ${index}`, filled: one })), ...more,
})
const missingLicence: SteckbriefPart = { id: 'pflichtangaben', title: 'Pflichtangaben', group: 'required', marks: requiredMarks(basics, false) }

describe('a part of the form', () => {
    const panel = (one: SteckbriefPart) => renderToStaticMarkup(createElement(PartPanel, { part: one } as Parameters<typeof PartPanel>[0], 'Inhalt'))

    it('is headed like its line in the list: the same mark and name, nothing else', () => {
        const some = part([true, false])
        const html = panel(some)
        expect(html).toMatch(/<h3[^>]*>Kontakt<\/h3>/)
        expect(text(html)).toBe('Kontakt Inhalt')
        const markIn = (markup: string) => markup.match(/lucide-circle-dot[^"]*/)?.[0]
        const list = renderToStaticMarkup(createElement(SteckbriefLayout, { parts: [some] } as Parameters<typeof SteckbriefLayout>[0], 'Formular'))
        expect(markIn(html)).toBeTruthy()
        expect(markIn(html)).toBe(markIn(list))
        // Nothing to unfold: everything is in view.
        expect(html).not.toMatch(/aria-expanded|inert/)
    })

    it('gets a green frame and a tick once complete, and never marks an empty voluntary part as a problem', () => {
        expect(panel(part([false, false]))).not.toMatch(/success|warn|error|amber/)
        expect(panel(part([true, false]))).not.toContain('border-success')
        const all = panel(part([true, true]))
        expect(all).toContain('lucide-circle-check')
        expect(all).toContain('border-success/40 bg-success/5')
    })

    it('shows a warning sign where something in it is wrong', () => {
        const html = panel(part([true], { wrong: true }))
        expect(html).toContain('lucide-triangle-alert')
        expect(html).not.toContain('border-success')
    })
})

describe('the list beside the form', () => {
    const layout = (parts: SteckbriefPart[], action?: string) =>
        renderToStaticMarkup(createElement(SteckbriefLayout, { parts, action } as Parameters<typeof SteckbriefLayout>[0], 'Formular'))
    const full = { ...missingLicence, marks: requiredMarks({ ...basics, license: 'EUPL-1.2', description: 'Bäume' }, false) }

    it('names every part with how far it is, the required ones apart', () => {
        const said = text(layout([missingLicence, part([true, false]), part([true], { id: 'adresse', title: 'Adresse und Ablageort', group: 'prefilled', said: 'schon ausgefüllt' })]))
        expect(said).toMatch(/Pflicht Pflichtangaben.*3 von 5 ausgefüllt.*Freiwillig Kontakt.*1 von 2 ausgefüllt.*Schon ausgefüllt Adresse und Ablageort/)
    })

    it('names the required fields still missing, each a way to its field', () => {
        const html = layout([missingLicence, part([false])], 'Vorschau erstellen')
        expect(text(html)).toContain('Es fehlen noch: Lizenz , Kurzbeschreibung')
        expect(html).toMatch(/<button type="button"[^>]*>Lizenz<\/button>/)
        expect(text(html)).not.toContain('Vorschau erstellen')
    })

    it('says when all required ones are there, and leads on from any place in the form', () => {
        const said = text(layout([full, part([false])], 'Vorschau erstellen'))
        expect(said).toContain('Alle Pflichtangaben sind da.')
        expect(said).toContain('Vorschau erstellen')
    })

    it('does not call it done while the address is wrong', () => {
        const said = text(layout([full, part([true], { id: 'adresse', title: 'Adresse und Ablageort', group: 'prefilled', wrong: true })], 'Vorschau erstellen'))
        expect(said).toContain('Es fehlen noch: Adresse und Ablageort')
        expect(said).not.toContain('Vorschau erstellen')
    })
})

describe('the voluntary part', () => {
    const draft = { fields: {}, themes: ['mobility'], media: [] }
    const parts = voluntaryParts(draft, 'baum, karte', false)
    const html = (later: boolean) => renderToStaticMarkup(createElement(MetadataForm, { value: draft, onChange: () => {}, keywords: 'baum, karte', onKeywordsChange: () => {}, parts, later }))

    it('leads with what helps others decide, each part under its name', () => {
        const titles = ['Themen & Schlagworte', 'Wirkungslogik', 'Kosten & Ressourcen', 'Umsetzung & Beteiligte', 'Kontakt', 'Kooperation & Referenz', 'Bilder & Screenshots']
        expect(parts.map(({ title }) => title)).toEqual(titles)
        expect([...html(true).matchAll(/<h3[^>]*>([^<]+)<\/h3>/g)].map((match) => match[1].replace('&amp;', '&'))).toEqual(titles)
        expect(html(true)).toContain('value="baum, karte"')
    })

    it('says it is voluntary, and in a share that it can also come later', () => {
        expect(text(html(true))).toContain('Die nächsten Angaben sind freiwillig und helfen anderen beim Entscheiden. Du kannst sie auch später ergänzen: Steht der Eintrag im Katalog, geht das unter „Veröffentlicht“ mit „Texte ändern“.')
        expect(text(html(false))).not.toContain('später')
    })
})
