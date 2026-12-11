import { streamCount } from '@/lib/demo-data'
import { installationTitle } from '@/lib/installation-list'

/** One line of the platform's record of an installation. */
export interface InstallationPart {
    artifactType: string
    name?: string
    /** Absent where the platform does not record it. */
    action?: string | null
}

export interface UninstallFacts {
    id: string
    dataSetId?: string
    dataSetName?: string
    artifacts?: InstallationPart[]
    datapoolName?: string
    demoStreams?: number
    /** Superset is connected, and the uninstall clears it too. */
    removesCharts?: boolean
    /** The page knows the dataset is not released. */
    statusKnown?: boolean
}

/** What the question before an uninstall says. */
export interface UninstallSummary {
    title: string
    removed: string[]
    kept: string[]
    note?: string
}

const names = new Intl.ListFormat('de')
const quoted = (parts: InstallationPart[]) => names.format(parts.map((part) => `„${part.name ?? 'ohne Namen'}“`))

/**
 * Follows the platform's uninstall: it removes what the install created - the
 * dataset with everything in it, later additions included - and keeps what the
 * install found and reused.
 */
export function uninstallSummary(facts: UninstallFacts): UninstallSummary {
    const parts = facts.artifacts ?? []
    const ofKind = (type: string) => parts.filter((part) => part.artifactType === type && part.action !== 'REUSED')
    const line = (type: string, one: string, many: string) => {
        const found = ofKind(type)
        return found.length ? [`${found.length === 1 ? one : many} ${quoted(found)}`] : []
    }
    const reused = parts.filter((part) => part.action === 'REUSED')

    const created = [
        ...line('DATA_SET', 'Datensatz', 'Datensätze').map((dataset) => `${dataset} mit allem darin - auch was später dazukam`),
        ...line('DATA_SOURCE', 'Datenquelle', 'Datenquellen'),
        ...line('DATA_STRUCTURE', 'Datenstruktur', 'Datenstrukturen'),
    ]
    const removed = [
        ...(created.length ? created : ['Alles, was die Installation angelegt hat']),
        ...(facts.demoStreams ? [`Die Demo-Daten (${streamCount(facts.demoStreams)})`] : []),
        ...(facts.removesCharts && facts.dataSetId ? ['In Superset: mitgelieferte Dashboards und alle Diagramme zu diesen Daten - auch selbst gebaute'] : []),
    ]
    const kept = [
        ...(reused.length ? [`${quoted(reused)} - gab es schon vor der Installation`] : []),
        ...(facts.dataSetId ? [facts.datapoolName ? `Der Datenpool „${facts.datapoolName}“` : 'Der Datenpool'] : []),
        'Der Eintrag im Verlauf unter „Installiert“',
    ]
    return {
        title: installationTitle(facts),
        removed,
        kept,
        ...(facts.dataSetId && !facts.statusKnown
            ? { note: 'Ist der Datensatz im Portal freigegeben, nehmen Sie dort zuerst die Freigabe zurück und löschen Sie ihn. Vorher lässt sich nichts deinstallieren.' }
            : {}),
    }
}
