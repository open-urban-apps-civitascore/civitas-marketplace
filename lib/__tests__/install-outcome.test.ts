import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { InstallOutcomeView } from '@/components/catalog/install-outcome'
import { artifactCounts, installStep, type InstallStep } from '@/lib/install-payload'

describe('artifactCounts', () => {
    it('counts the core kinds always and the map kinds only where there are some', () => {
        const counts = artifactCounts({
            artifacts: [
                { artifactType: 'DATA_STRUCTURE' },
                { artifactType: 'DATA_STRUCTURE' },
                { artifactType: 'DATA_SOURCE' },
                { artifactType: 'LAYER' },
            ],
        })
        expect(counts).toEqual([
            { count: 0, label: 'Datensätze' },
            { count: 2, label: 'Strukturen' },
            { count: 1, label: 'Quelle' },
            { count: 0, label: 'Mappings' },
            { count: 0, label: 'Senken' },
            { count: 0, label: 'Pipelines' },
            { count: 1, label: 'Kartenebene' },
        ])
    })

    it('counts the tables of a storage next to it, where there are some', () => {
        const counts = artifactCounts({
            artifacts: [{ artifactType: 'DATA_SINK' }, { artifactType: 'DATA_SINK_TABLE' }, { artifactType: 'DATA_SINK_TABLE' }],
        })
        expect(counts.slice(4, 6)).toEqual([
            { count: 1, label: 'Senke' },
            { count: 2, label: 'Tabellen' },
        ])
    })
})

describe('installStep', () => {
    it('keeps the tone the follow-up set, whatever its words say', () => {
        expect(installStep({ tone: 'success', text: 'Freigabe NICHT nötig' }).tone).toBe('success')
        expect(installStep({ tone: 'neutral', text: 'Dieses Paket bringt keine Demo-Daten mit' }).tone).toBe('neutral')
        expect(installStep({ tone: 'warn', text: 'Demo-Daten nicht gestartet: Broker nicht erreichbar' }).tone).toBe('warn')
    })

    it('pulls a dashboard address out of the text into a link', () => {
        expect(
            installStep({
                tone: 'success',
                text: 'Dashboard „Regen“: https://dashboard.example/superset/dashboard/regen-1/ (zeigt Daten, sobald die Freigabe abgeschlossen ist)',
            }),
        ).toEqual({
            tone: 'success',
            text: 'Dashboard „Regen“ (zeigt Daten, sobald die Freigabe abgeschlossen ist)',
            link: { label: 'Öffnen', href: 'https://dashboard.example/superset/dashboard/regen-1/' },
        })
    })
})

describe('InstallOutcomeView', () => {
    const view = (steps: InstallStep[]) =>
        renderToStaticMarkup(
            createElement(InstallOutcomeView, { outcome: { title: 'Kiez-Bäume', version: '1.1.0', counts: [], steps } }),
        )

    it('gives a tick only to what was done, and a warning only to a problem', () => {
        const html = view([
            { tone: 'success', text: 'Demo-Daten laufen: 3 Datenströme' },
            { tone: 'neutral', text: 'Dieses Paket bringt keine Demo-Daten mit' },
            { tone: 'warn', text: 'Dashboard NICHT eingespielt' },
        ])
        expect(html.match(/aria-label="erledigt"/g)).toHaveLength(1)
        expect(html.match(/aria-label="Hinweis"/g)).toHaveLength(1)
        expect(html.match(/aria-label="Problem"/g)).toHaveLength(1)
    })
})
