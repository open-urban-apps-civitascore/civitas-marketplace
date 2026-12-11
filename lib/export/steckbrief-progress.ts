import { METADATA_GROUPS, type MetadataDraft, type MetadataGroup } from '@/lib/export/metadata'
import type { SteckbriefBasics } from '@/lib/export/new-version'

export interface FieldMark {
    /** The field's element id, to jump to it. */
    id: string
    label: string
    filled: boolean
}

/** One card of the form and its line in the list beside it. */
export interface SteckbriefPart {
    /** The card's element id. */
    id: string
    title: string
    group: 'required' | 'voluntary' | 'prefilled'
    marks: FieldMark[]
    /** Instead of the count. */
    said?: string
    wrong?: boolean
}

const VERSION = /^\d+\.\d+\.\d+$/

/** The required fields; filled only as the form accepts it. */
export function requiredMarks(basics: SteckbriefBasics, asksChange: boolean): FieldMark[] {
    const mark = (id: string, label: string, value: string): FieldMark => ({ id, label, filled: Boolean(value.trim()) })
    return [
        ...(asksChange ? [mark('was-geaendert', 'Änderung', basics.changeNote)] : []),
        mark('name-im-katalog', 'Name', basics.displayName),
        // A name that is not from the list has no code yet.
        mark('herausgeber', 'Herausgeber', basics.maintainer.trim() && basics.maintainerOrg),
        mark('lizenz', 'Lizenz', basics.license),
        { id: 'version', label: 'Version', filled: VERSION.test(basics.version.trim()) },
        mark('kurzbeschreibung', 'Kurzbeschreibung', basics.description),
    ]
}

/** `leadFollows`: an empty lead organisation stands for the Herausgeber. */
export function groupMarks(group: Pick<MetadataGroup, 'fields'>, draft: MetadataDraft, leadFollows: boolean): FieldMark[] {
    return group.fields
        .filter((field) => field.kind !== 'organisation')
        .map((field) => ({ id: field.path, label: field.label, filled: Boolean(draft.fields[field.path]?.trim()) || (leadFollows && field.path === 'implementation.operator') }))
}

export function voluntaryParts(draft: MetadataDraft, keywords: string, leadFollows: boolean): SteckbriefPart[] {
    const pictures = draft.media.filter((item) => item.src.trim()).length
    return [
        {
            id: 'themen', title: 'Themen & Schlagworte', group: 'voluntary',
            marks: [{ id: 'themengebiete', label: 'Themengebiete', filled: draft.themes.length > 0 }, { id: 'schlagworte', label: 'Schlagworte', filled: Boolean(keywords.trim()) }],
        },
        ...METADATA_GROUPS.map((group): SteckbriefPart => ({ id: group.id, title: group.title, group: 'voluntary', marks: groupMarks(group, draft, leadFollows) })),
        {
            id: 'bilder', title: 'Bilder & Screenshots', group: 'voluntary',
            marks: [{ id: 'bild', label: 'Bild', filled: pictures > 0 }],
            ...(pictures ? { said: `${pictures} ${pictures === 1 ? 'Bild' : 'Bilder'}` } : {}),
        },
    ]
}

export type PartState = 'wrong' | 'full' | 'some' | 'empty'

export function partState(part: SteckbriefPart): PartState {
    if (part.wrong) return 'wrong'
    const filled = part.marks.filter((mark) => mark.filled).length
    return filled === 0 ? 'empty' : filled === part.marks.length ? 'full' : 'some'
}

export function partWords(part: SteckbriefPart): string {
    const state = partState(part)
    if (state === 'wrong') return 'bitte prüfen'
    if (part.said) return part.said
    if (state === 'full') return 'Vollständig'
    if (state === 'empty' && part.group === 'voluntary') return 'freiwillig'
    return `${part.marks.filter((mark) => mark.filled).length} von ${part.marks.length} ausgefüllt`
}

/** What still keeps the preview from being made; a wrong part counts as one. */
export function missingOf(parts: SteckbriefPart[]): { id: string; label: string }[] {
    return parts.flatMap((part) =>
        part.group === 'voluntary' ? [] : part.wrong ? [{ id: part.id, label: part.title }] : part.marks.filter((mark) => !mark.filled).map(({ id, label }) => ({ id, label })),
    )
}
