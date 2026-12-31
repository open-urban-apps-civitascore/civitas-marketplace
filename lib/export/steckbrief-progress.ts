import { basicsChecks, type FieldCheck } from '@/lib/export/field-checks'
import { isAsked, METADATA_GROUPS, type MetadataDraft, type MetadataGroup } from '@/lib/export/metadata'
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
}

export const marksOf = (checks: FieldCheck[]): FieldMark[] => checks.map(({ id, label, problem }) => ({ id, label, filled: !problem }))

/** The required fields; filled only as the form accepts it. */
export function requiredMarks(basics: SteckbriefBasics, asksChange: boolean): FieldMark[] {
    return marksOf(basicsChecks(basics, asksChange))
}

/** `leadFollows`: an empty lead organisation stands for the Herausgeber. */
export function groupMarks(group: Pick<MetadataGroup, 'fields'>, draft: MetadataDraft, leadFollows: boolean): FieldMark[] {
    return group.fields
        .filter(isAsked)
        .map((field) => ({ id: field.path, label: field.label, filled: Boolean(draft.fields[field.path]?.trim()) || (leadFollows && field.path === 'implementation.operator') }))
}

export function voluntaryParts(draft: MetadataDraft, keywords: string, leadFollows: boolean): SteckbriefPart[] {
    return [
        {
            id: 'themen', title: 'Themen & Schlagworte', group: 'voluntary',
            marks: [{ id: 'themengebiete', label: 'Themengebiete', filled: draft.themes.length > 0 }, { id: 'schlagworte', label: 'Schlagworte', filled: Boolean(keywords.trim()) }],
        },
        ...METADATA_GROUPS.map((group): SteckbriefPart => ({ id: group.id, title: group.title, group: 'voluntary', marks: groupMarks(group, draft, leadFollows) })),
    ]
}

export type PartState = 'wrong' | 'full' | 'some' | 'empty'

/** `wrong`: the fields whose message is showing. */
export function partState(part: SteckbriefPart, wrong?: ReadonlySet<string>): PartState {
    if (part.marks.some((mark) => wrong?.has(mark.id))) return 'wrong'
    const filled = part.marks.filter((mark) => mark.filled).length
    return filled === 0 ? 'empty' : filled === part.marks.length ? 'full' : 'some'
}

export function partWords(part: SteckbriefPart, state: PartState = partState(part)): string {
    if (state === 'wrong') return 'bitte prüfen'
    if (part.said) return part.said
    if (state === 'full') return 'ausgefüllt'
    if (state === 'empty' && part.group === 'voluntary') return 'freiwillig'
    return `${part.marks.filter((mark) => mark.filled).length} von ${part.marks.length} ausgefüllt`
}
