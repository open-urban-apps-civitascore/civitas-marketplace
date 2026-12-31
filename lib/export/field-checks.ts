import { z } from 'zod'

import { useCaseSlugPattern } from '@/lib/catalog/use-case-id'
import { isLink, LINK_PROBLEM } from '@/lib/export/links'
import { draftMetadata, exportMetadataSchema, METADATA_GROUPS, type MetadataDraft } from '@/lib/export/metadata'
import { changeNoteProblem, type SteckbriefBasics } from '@/lib/export/new-version'

/** What is wrong with one field, said at the field. */
export interface FieldProblem {
    /** The field's element id. */
    id: string
    label: string
    text: string
    /** Still empty: counts as missing before the person was there. */
    missing?: boolean
}

export interface FieldCheck {
    id: string
    label: string
    problem?: Pick<FieldProblem, 'text' | 'missing'>
}

const VERSION = /^\d+\.\d+\.\d+$/
/** Must match `parseForm`'s rule for the address fields. */
const SEGMENT = /^[a-z0-9]{2,40}$/
const EMPTY = { text: 'Bitte ausfüllen.', missing: true }
const EMAIL_PROBLEM = 'Das ist keine E-Mail-Adresse. Zum Beispiel: smartcity@musterhausen.de'

const filledIn = (value: string) => (value.trim() ? undefined : EMPTY)
const matching = (value: string, pattern: RegExp, text: string) => filledIn(value) ?? (pattern.test(value.trim()) ? undefined : { text })

/** The required facts, in the order of the form. */
export function basicsChecks(basics: SteckbriefBasics, asksChange: boolean): FieldCheck[] {
    const { maintainer, maintainerOrg } = basics
    return [
        { id: 'name-im-katalog', label: 'Name', problem: filledIn(basics.displayName) },
        {
            id: 'herausgeber',
            label: 'Herausgeber',
            // A name that is not from the list has no code yet.
            problem: filledIn(maintainer) ?? (maintainerOrg ? undefined : { text: 'Noch nicht im Katalog. Bitte aus der Liste wählen oder neu vorschlagen.', missing: true }),
        },
        { id: 'lizenz', label: 'Lizenz', problem: filledIn(basics.license) },
        { id: 'version', label: 'Version', problem: matching(basics.version, VERSION, 'Das ist keine Versionsnummer.') },
        { id: 'kurzbeschreibung', label: 'Kurzbeschreibung', problem: filledIn(basics.description) },
        ...(asksChange ? [{ id: 'was-geaendert', label: 'Änderung', problem: filledIn(basics.changeNote) ?? (changeNoteProblem(basics.changeNote) ? { text: changeNoteProblem(basics.changeNote)! } : undefined) }] : []),
    ]
}

export function addressChecks(basics: SteckbriefBasics): FieldCheck[] {
    const lower = (value: string) => value.trim().toLowerCase()
    return [
        { id: 'adresse-publisher', label: 'Herausgeber-Kürzel', problem: matching(lower(basics.publisher), SEGMENT, 'Geht nur mit 2 bis 40 Kleinbuchstaben oder Ziffern.') },
        { id: 'adresse-slug', label: 'Kurzname', problem: matching(lower(basics.slug), useCaseSlugPattern, 'Geht nur mit 2 bis 60 Kleinbuchstaben, Ziffern oder Bindestrichen.') },
        { id: 'adresse-domain', label: 'Fachgebiet', problem: matching(lower(basics.domain), SEGMENT, 'Geht nur mit 2 bis 40 Kleinbuchstaben oder Ziffern.') },
    ]
}

export function problemsOf(checks: FieldCheck[]): FieldProblem[] {
    return checks.flatMap(({ id, label, problem }) => (problem ? [{ id, label, ...problem }] : []))
}

const FIELDS = METADATA_GROUPS.flatMap((group) => group.fields)

/** The voluntary fields: only what is filled in can be wrong. `leadLinked`: the lead organisation has to come from the list; `leadAsked`: it is not „wie Herausgeber“, so it has to be named. */
export function metadataProblems(draft: MetadataDraft, leadLinked: boolean, leadAsked = false): FieldProblem[] {
    const text = (id: string) => draft.fields[id]?.trim() ?? ''
    const found: Record<string, string> = {}
    for (const { path, kind } of FIELDS) {
        if (kind === 'url' && text(path) && !isLink(text(path))) found[path] = LINK_PROBLEM
        if (kind === 'email' && text(path) && !z.email().safeParse(text(path)).success) found[path] = EMAIL_PROBLEM
    }
    if ((text('contact.name') || text('contact.role')) && !text('contact.email') && !text('contact.url')) {
        found['contact.url'] = 'Ein Kontakt braucht eine E-Mail oder eine Kontaktseite.'
    }
    if (leadLinked && text('implementation.operator') && !text('implementation.operatorOrg')) {
        found['implementation.operator'] = 'Noch nicht im Katalog. Bitte aus der Liste wählen oder neu vorschlagen.'
    }
    const leadMissing = leadAsked && !text('implementation.operator')
    if (leadMissing) found['implementation.operator'] = 'Bitte eine Organisation wählen oder „Wie Herausgeber“ ankreuzen.'
    // Whatever else the catalogue would refuse, so nothing fails without a field that says so.
    for (const { path } of exportMetadataSchema.safeParse(draftMetadata(draft)).error?.issues ?? []) {
        const field = FIELDS.find((candidate) => candidate.path === path.join('.'))
        if (field) found[field.path] ??= 'Diese Angabe passt so nicht in den Katalog.'
    }
    return FIELDS.filter(({ path }) => found[path]).map(({ path, label }) => ({ id: path, label, text: found[path], ...(leadMissing && path === 'implementation.operator' ? { missing: true } : {}) }))
}
