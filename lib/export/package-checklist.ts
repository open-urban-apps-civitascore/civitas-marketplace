import type { InventoryArtifact } from '@/lib/export-actions'

type PartType = 'structure' | 'source' | 'pipeline' | 'sink'

/** What a package another municipality can use is made of. Only the first is a must. */
export const PACKAGE_PARTS: { type: PartType; name: string; what: string; needed?: boolean }[] = [
    { type: 'structure', name: 'Eigene Datenstruktur', what: 'welche Angaben jeder Eintrag hat', needed: true },
    { type: 'source', name: 'Datenquelle', what: 'woher die Daten kommen' },
    { type: 'pipeline', name: 'Pipeline', what: 'bringt die Daten von der Quelle zum Speicherort' },
    { type: 'sink', name: 'Datensenke', what: 'wo die Daten gespeichert werden' },
]

export function packageChecklist(artifacts: Pick<InventoryArtifact, 'type'>[]) {
    return PACKAGE_PARTS.map((part) => ({ ...part, present: artifacts.some(({ type }) => type === part.type) }))
}
