import { z } from 'zod'
import { pinnedRowObject } from '@/lib/catalog/schema'
import {
    COLLABORATION_LABELS, COST_BAND_LABELS, EFFORT_BAND_LABELS, FIELD_LABELS, LOGIC_MODEL_STEPS,
    USE_CASE_STATUS_LABELS,
} from '@/lib/catalog/vocabulary'
import { asLink } from '@/lib/export/links'

// Author-owned fields only: a submission cannot award itself a review or choose a commit pin.
export const exportMetadataSchema = pinnedRowObject.pick({
    themes: true, contact: true, media: true, implementation: true,
}).strict()
export type ExportMetadata = z.infer<typeof exportMetadataSchema>

export interface MetadataField {
    path: string
    label: string
    /** `organisation`: written by the operator's picker. `kept`: from an earlier version, no longer asked. Neither is a field of its own. */
    kind?: 'multiline' | 'list' | 'email' | 'url' | 'organisation' | 'kept'
    options?: Record<string, string>
    hint?: string
}
export interface MetadataGroup {
    id: string
    title: string
    lead?: string
    fields: MetadataField[]
}
/** A field the form shows. */
export const isAsked = ({ kind }: MetadataField) => kind !== 'organisation' && kind !== 'kept'

/** In the order that helps someone else decide. */
export const METADATA_GROUPS: MetadataGroup[] = [
    { id: 'wirkung', title: 'Was die Lösung bewirkt', lead: 'Die Wirkungslogik in vier Schritten, wie im CIVITAS-Connect-Formular. Stichworte reichen, ein Punkt pro Zeile.', fields: LOGIC_MODEL_STEPS.map((step) => ({
        path: `implementation.logicModel.${step.key}`, label: `${step.term} - ${step.question}`, hint: `Zum Beispiel: ${step.example}`, kind: 'multiline',
    })) },
    { id: 'kosten', title: 'Kosten & Ressourcen', fields: [
        { path: 'implementation.resources.totalCost', label: FIELD_LABELS.totalCost, options: COST_BAND_LABELS, hint: 'Gesamtkosten über 36 Monate - die Frage aus dem CIVITAS-Connect-Formular. Enthält die laufenden Kosten bereits; nicht zusätzlich unter „Aufbaukosten“ eintragen.' },
        { path: 'implementation.resources.setupCost', label: FIELD_LABELS.setupCost, options: COST_BAND_LABELS },
        { path: 'implementation.resources.runningCost', label: FIELD_LABELS.runningCost, options: COST_BAND_LABELS },
        { path: 'implementation.resources.effort', label: FIELD_LABELS.effort, options: EFFORT_BAND_LABELS },
        { path: 'implementation.resources.funding', label: FIELD_LABELS.funding },
        { path: 'implementation.resources.note', label: FIELD_LABELS.note, kind: 'multiline' },
    ] },
    { id: 'umsetzung', title: 'Umsetzung & Beteiligte', fields: [
        { path: 'implementation.status', label: FIELD_LABELS.status, options: USE_CASE_STATUS_LABELS },
        { path: 'implementation.operator', label: FIELD_LABELS.operator },
        { path: 'implementation.operatorOrg', label: `${FIELD_LABELS.operator} (Kürzel)`, kind: 'organisation' },
        { path: 'implementation.parties.stakeholders', label: FIELD_LABELS.stakeholders, kind: 'list' },
        { path: 'implementation.parties.serviceProviders', label: FIELD_LABELS.serviceProviders, kind: 'list' },
        { path: 'implementation.stack', label: 'Welche Geräte, Netze und Programme nutzt ihr?', kind: 'list', hint: 'Damit andere sehen, was sie selbst brauchen. Ein Eintrag pro Zeile, zum Beispiel: Regenmesser, LoRaWAN, ChirpStack' },
    ] },
    { id: 'kontakt', title: 'Kontakt', fields: [
        { path: 'contact.name', label: 'Name / Kontaktstelle' },
        { path: 'contact.role', label: 'Rolle' },
        { path: 'contact.email', label: 'E-Mail', kind: 'email' },
        { path: 'contact.url', label: 'Kontaktseite', kind: 'url', hint: 'Zum Beispiel www.musterhausen.de/kontakt. Eine E-Mail oder eine Kontaktseite reicht.' },
    ] },
    { id: 'kooperation', title: 'Kooperation & mehr Informationen', fields: [
        { path: 'implementation.collaboration.wanted', label: FIELD_LABELS.collaboration, options: { true: COLLABORATION_LABELS.sought, false: COLLABORATION_LABELS.notSought } },
        { path: 'implementation.collaboration.seeking', label: 'Gesuchte Unterstützung', kind: 'multiline' },
        { path: 'implementation.reference.url', label: 'Link zu mehr Informationen', kind: 'url', hint: 'Eine Seite zum Nachlesen, zum Beispiel die Projektseite eurer Stadt.' },
        { path: 'implementation.reference.source', label: 'Name der Seite', kind: 'kept' },
    ] },
]
export interface MetadataDraft {
    fields: Record<string, string>
    themes: string[]
    media: { src: string; alt: string; caption: string }[]
}
export function metadataDraft(metadata: ExportMetadata = {}): MetadataDraft {
    const fields: Record<string, string> = {}
    for (const field of METADATA_GROUPS.flatMap((group) => group.fields)) {
        let value: unknown = metadata
        for (const part of field.path.split('.')) value = value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined
        fields[field.path] = Array.isArray(value) ? value.join('\n') : value === undefined ? '' : String(value)
    }
    return { fields, themes: metadata.themes ?? [], media: (metadata.media ?? []).map((item) => ({ ...item, caption: item.caption ?? '' })) }
}
/** The pictures a saved draft may bring along: the form has no fields for them, so one the catalogue refuses could not be mended. */
export function acceptedMedia(media: MetadataDraft['media']): MetadataDraft['media'] {
    return media.filter((item) => exportMetadataSchema.safeParse(draftMetadata({ fields: {}, themes: [], media: [item] })).success)
}
/** Keep partial blocks so validation can explain a missing contact channel or image alt text. */
export function draftMetadata(draft: MetadataDraft): Record<string, unknown> {
    const result: Record<string, unknown> = {}
    if (draft.themes.length) result.themes = draft.themes
    for (const field of METADATA_GROUPS.flatMap((group) => group.fields)) {
        const typed = draft.fields[field.path]?.trim()
        if (!typed) continue
        const text = field.kind === 'url' ? asLink(typed) : typed
        const parts = field.path.split('.')
        const leaf = parts.pop()!
        let node = result
        for (const part of parts) node = (node[part] ??= {}) as Record<string, unknown>
        node[leaf] = field.kind === 'list' ? text.split('\n').map((v) => v.trim()).filter(Boolean)
            : field.path.endsWith('.wanted') ? text === 'true' : text
    }
    const media = draft.media.filter((item) => Object.values(item).some((v) => v.trim())).map((item) => ({
        src: item.src.trim(), alt: item.alt.trim(), ...(item.caption.trim() ? { caption: item.caption.trim() } : {}),
    }))
    if (media.length) result.media = media
    return result
}
export function parseKeywords(text: string): string[] {
    return text.split(',').map((keyword) => keyword.trim().toLowerCase()).filter(Boolean)
}
export function parseExportMetadata(raw: string): { data: ExportMetadata; error?: never } | { error: string; data?: never } {
    try {
        if (raw.length > 100_000) return { error: 'Katalogangaben sind zu lang (maximal 100.000 Zeichen).' }
        const result = exportMetadataSchema.safeParse(JSON.parse(raw || '{}'))
        if (result.success) return { data: result.data }
        return { error: result.error.issues.map((issue) => {
            const path = issue.path.join('.')
            const label = METADATA_GROUPS.flatMap((group) => group.fields).find((field) => field.path === path)?.label ?? path
            return `${label || 'Katalogangaben'}: ${issue.message}`
        }).join('\n') }
    } catch {
        return { error: 'Katalogangaben sind kein gültiges JSON.' }
    }
}
