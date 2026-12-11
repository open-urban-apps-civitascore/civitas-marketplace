import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/install-actions', () => ({ uninstallInstallation: vi.fn() }))

import { UninstallButton, UninstallDialog, UninstallScope } from '@/components/installed/uninstall-button'
import { uninstallSummary, type UninstallFacts } from '@/lib/uninstall-summary'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

const TRAFFIC: UninstallFacts = {
    id: 'inst-1',
    dataSetId: 'ds-1',
    dataSetName: 'Verkehr Musterhausen',
    artifacts: [
        { artifactType: 'DATA_STRUCTURE', name: 'Messstelle', action: 'REUSED' },
        { artifactType: 'DATA_STRUCTURE', name: 'Zählung', action: 'CREATED' },
        { artifactType: 'DATA_SOURCE', name: 'Zähler Nord', action: 'CREATED' },
        { artifactType: 'DATA_SOURCE', name: 'Zähler Süd', action: 'CREATED' },
        { artifactType: 'DATA_SET', name: 'Verkehr Musterhausen', action: 'CREATED' },
        { artifactType: 'PIPELINE', name: 'Zählung laden', action: 'CREATED' },
    ],
}

describe('what an uninstall removes and keeps', () => {
    it('names the dataset with what it holds, then sources and structures', () => {
        expect(uninstallSummary(TRAFFIC).removed).toEqual([
            'Datensatz „Verkehr Musterhausen“ mit allem darin - auch was später dazukam',
            'Datenquellen „Zähler Nord“ und „Zähler Süd“',
            'Datenstruktur „Zählung“',
        ])
    })

    it('keeps what was there before, the datapool and the record', () => {
        expect(uninstallSummary({ ...TRAFFIC, datapoolName: 'Verkehr' }).kept).toEqual([
            '„Messstelle“ - gab es schon vor der Installation',
            'Der Datenpool „Verkehr“',
            'Der Eintrag im Verlauf unter „Installiert“',
        ])
        expect(uninstallSummary(TRAFFIC).kept).toContain('Der Datenpool')
    })

    it('names running demo data and charts only when they go', () => {
        const { removed } = uninstallSummary({ ...TRAFFIC, demoStreams: 3, removesCharts: true })
        expect(removed).toContain('Die Demo-Daten (3 Datenströme)')
        expect(removed).toContain('In Superset: mitgelieferte Dashboards und alle Diagramme zu diesen Daten - auch selbst gebaute')
        expect(uninstallSummary({ ...TRAFFIC, demoStreams: 0 }).removed.join()).not.toMatch(/Demo|Superset/)
    })

    it('speaks of no dataset, datapool or chart for a single data structure', () => {
        const structure = uninstallSummary({ id: 'inst-2', artifacts: [{ artifactType: 'DATA_STRUCTURE', name: 'Baum', action: 'CREATED' }], removesCharts: true })
        expect(structure).toEqual({ title: 'Baum', removed: ['Datenstruktur „Baum“'], kept: ['Der Eintrag im Verlauf unter „Installiert“'] })
    })

    it('stays true when the platform sent no parts', () => {
        expect(uninstallSummary({ id: 'inst-3' }).removed).toEqual(['Alles, was die Installation angelegt hat'])
    })

    it('warns of a release only while the page does not know about it', () => {
        expect(uninstallSummary(TRAFFIC).note).toContain('Ist der Datensatz im Portal freigegeben')
        expect(uninstallSummary({ ...TRAFFIC, statusKnown: true }).note).toBeUndefined()
    })
})

describe('the question before an uninstall', () => {
    const dialog = text(renderToStaticMarkup(createElement(UninstallDialog, { summary: uninstallSummary(TRAFFIC), onCancel: () => {}, onConfirm: () => {} })))

    it('names the installation, what goes and what stays', () => {
        expect(dialog).toContain('„Verkehr Musterhausen“ deinstallieren?')
        expect(dialog).toMatch(/Das wird entfernt .*Zähler Süd.* Das bleibt .*Messstelle/)
        expect(dialog).not.toMatch(/Artefakt|Bundle|Dataset/)
    })

    it('offers to keep it before the red button, which names the deed', () => {
        expect(dialog).toMatch(/Behalten Deinstallieren$/)
    })

    it('is not open until somebody asks', () => {
        const html = renderToStaticMarkup(createElement(UninstallScope, null, createElement(UninstallButton, { installationId: 'inst-1', summary: uninstallSummary(TRAFFIC) })))
        expect(text(html)).toBe('Deinstallieren')
        expect(html).not.toContain('role="dialog"')
    })
})
