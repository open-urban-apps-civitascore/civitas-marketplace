import { describe, expect, it } from 'vitest'

import { installReport } from '@/lib/assistant/install-report'
import type { InstallResult } from '@/lib/install-actions'
import type { InstallStep } from '@/lib/install-payload'

const installed = (steps: InstallStep[]): InstallResult => ({
    status: 'created',
    detail: 'Installiert',
    httpStatus: 201,
    installationId: 'inst-1',
    outcome: { title: 'Lärm', version: '1.0.0', counts: [], steps },
})

describe('installReport', () => {
    it('lists what did not work by the kind of its line, not by its words', () => {
        const report = installReport('Lärm', installed([
            { tone: 'success', text: 'Demo-Daten laufen: 2 Datenströme' },
            { tone: 'warn', text: 'Demo-Daten nicht gestartet: Broker nicht erreichbar' },
            { tone: 'neutral', text: 'Dieses Paket bringt keine Demo-Daten mit' },
        ]), false)
        expect(report).toContain('Dabei hat nicht alles geklappt:\n- Demo-Daten nicht gestartet: Broker nicht erreichbar')
        expect(report).not.toContain('laufen')
        expect(report).not.toContain('bringt keine')
    })

    it('says nothing about problems when there were none, and points to the overview', () => {
        const report = installReport('Lärm', installed([{ tone: 'success', text: 'Demo-Daten laufen: 2 Datenströme' }]), false)
        expect(report).not.toContain('nicht alles geklappt')
        expect(report).toContain('(/installed?installation=inst-1)')
    })

    it('passes a missing dashboard on, and promises no way to import it later', () => {
        const report = installReport('Lärm', installed([{ tone: 'warn', text: 'Dashboard „Lärm“ NICHT angelegt: 422 Bundle ungültig' }]), false)
        expect(report).toContain('- Dashboard „Lärm“ NICHT angelegt: 422 Bundle ungültig')
        expect(report).not.toContain('erneut einspielen')
        expect(report).not.toContain('Dashboard auf einen Blick')
    })
})
