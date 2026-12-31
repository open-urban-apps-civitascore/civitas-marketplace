import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/export-actions', () => ({ adjustDemoInSimulator: vi.fn() }))

import { checksOf, FieldChecksProvider, OpenFields, SelectField, TextField } from '@/components/export/form-field'
import { PackageChecklist } from '@/components/export/package-checklist'
import { DemoGroup } from '@/components/export/package-contents'
import type { InventoryArtifact } from '@/lib/export-actions'
import { addressChecks, basicsChecks, metadataProblems, problemsOf } from '@/lib/export/field-checks'
import { LICENSES, licenseOptions } from '@/lib/export/licenses'
import { asLink, isLink } from '@/lib/export/links'
import { acceptedMedia, draftMetadata, metadataDraft, parseExportMetadata } from '@/lib/export/metadata'
import { packageChecklist } from '@/lib/export/package-checklist'
import type { DemoSource } from '@/lib/export/simulations'
import { partState, partWords, voluntaryParts } from '@/lib/export/steckbrief-progress'

const noop = () => {}
const BASICS = {
    displayName: 'Schwimmbäder', description: 'Auslastung der Bäder.', keywords: '', maintainer: 'Stadt Musterstadt', maintainerOrg: 'musterstadt',
    license: 'EUPL-1.2', version: '1.0.0', publisher: 'musterstadt', slug: 'schwimmbaeder', domain: 'general', changeNote: '',
} as Parameters<typeof basicsChecks>[0]
const draft = (fields: Record<string, string>) => ({ ...metadataDraft(), fields: { ...metadataDraft().fields, ...fields } })
const ids = (problems: { id: string }[]) => problems.map(({ id }) => id)

describe('a link as people type it', () => {
    it('gets its https:// from us', () => {
        expect(asLink(' www.musterhausen.de/baeder ')).toBe('https://www.musterhausen.de/baeder')
        expect(asLink('http://musterhausen.de')).toBe('https://musterhausen.de')
        expect(asLink('https://musterhausen.de')).toBe('https://musterhausen.de')
        expect(asLink('')).toBe('')
    })

    it('is refused when it is none', () => {
        for (const text of ['www.musterhausen.de:8080/x', 'musterhausen.de']) expect(isLink(text), text).toBe(true)
        for (const text of ['Projektseite', 'siehe unsere Webseite.', 'mailto:a@b.de', 'a@b.de', '1.5']) expect(isLink(text), text).toBe(false)
    })

    it('goes into the entry as a whole link the catalogue takes', () => {
        const sent = draftMetadata(draft({ 'implementation.reference.url': 'www.musterhausen.de/baeder' }))
        expect(parseExportMetadata(JSON.stringify(sent)).data?.implementation?.reference?.url).toBe('https://www.musterhausen.de/baeder')
    })
})

describe('what is wrong, said at the field', () => {
    it('finds nothing in a complete form', () => {
        expect(problemsOf([...basicsChecks(BASICS, false), ...addressChecks(BASICS)])).toEqual([])
        expect(metadataProblems(metadataDraft(), true)).toEqual([])
    })

    it('names the empty and the wrong required fields in the order of the form', () => {
        const basics = { ...BASICS, displayName: ' ', version: '1.0', maintainerOrg: '', slug: 'Schwimm bäder' }
        expect(ids(problemsOf([...basicsChecks(basics, true), ...addressChecks(basics)]))).toEqual(['name-im-katalog', 'herausgeber', 'version', 'was-geaendert', 'adresse-slug'])
    })

    it('checks voluntary fields only when something is in them', () => {
        const problems = metadataProblems(draft({ 'contact.email': 'smartcity', 'implementation.reference.url': 'unsere Seite' }), true)
        expect(ids(problems)).toEqual(['contact.email', 'implementation.reference.url'])
        expect(problems[1].text).toMatch(/^Das ist kein Link\. Zum Beispiel: www\./)
    })

    it('asks for a way to reach a contact', () => {
        expect(ids(metadataProblems(draft({ 'contact.name': 'Team Smart City' }), true))).toEqual(['contact.url'])
        expect(metadataProblems(draft({ 'contact.name': 'Team', 'contact.url': 'www.musterhausen.de' }), true)).toEqual([])
    })

    it('asks for the lead organisation once it is not „wie Herausgeber“', () => {
        expect(metadataProblems(draft({}), true, true)).toMatchObject([{ id: 'implementation.operator', missing: true }])
        expect(metadataProblems(draft({ 'implementation.operator': 'Gemeinde Musterbach', 'implementation.operatorOrg': 'musterbach' }), true, true)).toEqual([])
    })

    it('leaves out a picture of an old draft that the catalogue would refuse', () => {
        const whole = { src: 'https://musterhausen.example/karte.png', alt: 'Karte', caption: '' }
        const kept = acceptedMedia([whole, { ...whole, alt: ' ' }, { ...whole, src: '' }])
        expect(kept).toEqual([whole])
        expect(parseExportMetadata(JSON.stringify(draftMetadata({ ...metadataDraft(), media: kept }))).error).toBeUndefined()
    })

    it('stays quiet until the field was left, and speaks everywhere once the person wants to go on', () => {
        const problems = [{ id: 'a', label: 'A', text: 'leer', missing: true }, { id: 'b', label: 'B', text: 'falsch' }]
        expect([...checksOf(problems, new Set(), false).shown.keys()]).toEqual([])
        expect(ids(checksOf(problems, new Set(), false).open)).toEqual(['a'])
        expect([...checksOf(problems, new Set(['b']), false).shown.keys()]).toEqual(['b'])
        expect([...checksOf(problems, new Set(), true).shown.keys()]).toEqual(['a', 'b'])
    })

    it('ties the message to its field', () => {
        const checks = { shown: new Map([['link', 'Das ist kein Link.']]), open: [], refused: false, leave: noop, passes: () => false }
        const field = createElement(TextField, { id: 'link', label: 'Link', value: 'x', onChange: noop, type: 'url', hint: 'Eine Seite.' })
        const html = renderToStaticMarkup(createElement(FieldChecksProvider, { value: checks }, field))
        expect(html).toMatch(/aria-invalid="true" aria-describedby="link-fehler link-hinweis"/)
        expect(html).toMatch(/id="link-fehler"[\s\S]*Das ist kein Link\./)
    })

    it('counts what is still missing', () => {
        const text = (count: number) => renderToStaticMarkup(createElement(OpenFields, { open: [{ id: 'a', label: 'Name', text: '' }, { id: 'b', label: 'Lizenz', text: '' }].slice(0, count) }))
        expect(text(1)).toMatch(/^Eine Angabe fehlt noch: /)
        expect(text(2)).toMatch(/^2 Angaben fehlen noch: /)
    })
})

describe('the parts of the Steckbrief', () => {
    it('asks for no pictures and no second name for the link', () => {
        const parts = voluntaryParts(metadataDraft(), '', false)
        expect(ids(parts)).not.toContain('bilder')
        expect(parts.flatMap((part) => part.marks).some((mark) => mark.id === 'implementation.reference.source')).toBe(false)
    })

    it('calls an empty voluntary part voluntary, and a wrong one wrong', () => {
        const contact = voluntaryParts(draft({ 'contact.email': 'smartcity' }), '', false).find((part) => part.id === 'kontakt')!
        expect(partWords(voluntaryParts(metadataDraft(), '', false)[1])).toBe('freiwillig')
        expect(partState(contact)).toBe('some')
        expect(partState(contact, new Set(['contact.email']))).toBe('wrong')
    })
})

describe('a dataset that is not ready', () => {
    const parking: InventoryArtifact[] = [
        { type: 'source', kind: 'Datenquelle', name: 'Parkhaus-Schnittstelle' },
        { type: 'sink', kind: 'Datensenke', name: 'PostGIS Parken' },
    ]
    const counters: DemoSource[] = [{ id: 'src-zaehlstellen', name: 'MQTT Zählstellen', transport: 'mqtt', streams: [{ id: 'sim-zaehlstellen', label: 'Zählstellen (7 Sensoren)', matchedBy: 'origin' }] }]

    it('says once that it is empty and what a package needs', () => {
        const html = renderToStaticMarkup(createElement(PackageChecklist, { artifacts: [], portalHref: 'https://portal.musterstadt.example/datasets/test', onReload: noop }))
        expect(html).toMatch(/Dieser Datensatz ist noch leer/)
        expect(html).toMatch(/Datensatz im Portal öffnen[\s\S]*Neu laden/)
        expect(html.match(/>fehlt/g)).toHaveLength(4)
        expect(html).not.toMatch(/prüfen/)
    })

    it('marks what is already there', () => {
        expect(packageChecklist(parking).filter(({ present }) => present).map(({ type }) => type)).toEqual(['source', 'sink'])
    })

    it('offers no new reading where nothing can have changed', () => {
        const group = (sources: DemoSource[]) =>
            renderToStaticMarkup(createElement(DemoGroup, { demo: { sources }, excluded: new Set<string>(), wanted: new Set<string>(), onToggle: noop, onReload: noop, adjust: { onAdjust: noop } }))
        expect(group([])).not.toMatch(/Neu laden|prüfen/)
        expect(group(counters)).toMatch(/Neu laden/)
    })
})

describe('the licence', () => {
    it('is chosen from a list, the usual one for administrations first', () => {
        expect(LICENSES[0].value).toBe('EUPL-1.2')
        expect(licenseOptions('MIT')).toBe(LICENSES)
        expect(licenseOptions('')).toBe(LICENSES)
    })

    it('keeps a licence of an earlier version that is not in the list', () => {
        expect(licenseOptions('CC-BY-4.0').map(({ value }) => value).slice(0, 2)).toEqual(['CC-BY-4.0', 'EUPL-1.2'])
    })

    it('is a labelled dropdown that shows its message like a text field', () => {
        const html = renderToStaticMarkup(
            createElement(
                FieldChecksProvider,
                { value: { ...checksOf([{ id: 'lizenz', label: 'Lizenz', text: 'Bitte eine Lizenz wählen.' }], new Set(['lizenz']), false), refused: false, leave: noop, passes: () => true } },
                createElement(SelectField, { id: 'lizenz', label: 'Lizenz', required: true, value: '', onChange: noop, options: LICENSES }),
            ),
        )
        expect(html).toMatch(/<label for="lizenz">Lizenz \*<\/label>/)
        expect(html).toMatch(/<button[^>]*id="lizenz"[^>]*aria-invalid="true"/)
        expect(html).toMatch(/Bitte eine Lizenz wählen\./)
    })
})

describe('the four steps of the impact', () => {
    it('are asked for by the terms of the field, each explained by its question, with an example', async () => {
        const { METADATA_GROUPS } = await import('@/lib/export/metadata')
        const impact = METADATA_GROUPS.find(({ id }) => id === 'wirkung')
        expect(impact?.fields.map(({ label }) => label)).toEqual([
            'Input - Was wurde eingesetzt?',
            'Output - Was ist entstanden?',
            'Outcome - Was hat sich dadurch geändert?',
            'Impact - Was soll es langfristig bewirken?',
        ])
        expect(impact?.fields.every(({ hint }) => hint?.startsWith('Zum Beispiel: '))).toBe(true)
    })
})
