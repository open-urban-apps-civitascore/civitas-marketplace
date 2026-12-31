'use client'

import { TextField } from '@/components/export/form-field'
import { LeadOrganisationField, type OrganisationChoice, type OrganisationOptions } from '@/components/export/organisation-field'
import { PartPanel } from '@/components/export/steckbrief-layout'
import { isAsked, METADATA_GROUPS, type MetadataDraft } from '@/lib/export/metadata'
import type { SteckbriefPart } from '@/lib/export/steckbrief-progress'
import { THEME_LABELS, THEME_ORDER } from '@/lib/catalog/vocabulary'
import { Select } from '@/components/ui/select'

export function MetadataForm({
    value,
    onChange,
    keywords,
    onKeywordsChange,
    parts,
    later = false,
    titleAs,
    organisations,
}: {
    value: MetadataDraft
    onChange: (value: MetadataDraft) => void
    /** Comma-separated. */
    keywords: string
    onKeywordsChange: (keywords: string) => void
    /** As `voluntaryParts` gives them, shared with the list beside the form. */
    parts: SteckbriefPart[]
    /** In a share: what is left out now can follow once the entry is listed. */
    later?: boolean
    titleAs?: 'h2' | 'h3'
    /** The lead organisation as a picker; `follows`: empty means „wie Herausgeber“, unless the box was `unticked`. */
    organisations?: OrganisationOptions & { publisher: OrganisationChoice; follows: boolean; unticked?: boolean; onUntick?: (unticked: boolean) => void }
}) {
    const changeField = (path: string, text: string) => onChange({ ...value, fields: {
        ...value.fields, [path]: text,
        // The name belongs to the link it was written for.
        ...(path === 'implementation.reference.url' ? { 'implementation.reference.source': '' } : {}),
    } })
    const partOf = (id: string) => parts.find((part) => part.id === id)!
    return <>
        <p className="mt-2 text-sm text-muted-foreground">Die nächsten Angaben sind freiwillig und helfen anderen beim Entscheiden.{later && ' Du kannst sie auch später ergänzen: Steht der Eintrag im Katalog, geht das unter „Veröffentlicht“ mit „Texte ändern“.'}</p>
        <PartPanel part={partOf('themen')} titleAs={titleAs}>
            <fieldset className="grid gap-3 sm:grid-cols-2 md:col-span-2">
                <legend className="mb-2 text-sm">Themengebiete</legend>
                {THEME_ORDER.map((theme) => <label key={theme} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={value.themes.includes(theme)} onChange={(event) => onChange({ ...value, themes: event.target.checked ? [...value.themes, theme] : value.themes.filter((item) => item !== theme) })} />
                    {THEME_LABELS[theme]}
                </label>)}
            </fieldset>
            <TextField id="schlagworte" label="Schlagworte" value={keywords} onChange={onKeywordsChange} hint="Mit Komma trennen, zum Beispiel: regen, starkregen, klima" wide />
        </PartPanel>
        {METADATA_GROUPS.map((group) => <PartPanel key={group.id} part={partOf(group.id)} titleAs={titleAs}>
            {group.lead && <p className="text-sm text-muted-foreground md:col-span-2">{group.lead}</p>}
            {group.fields.filter(isAsked).map((field) => field.path === 'implementation.operator' && organisations ? (
                <LeadOrganisationField key={field.path} operator={value.fields[field.path] ?? ''} operatorOrg={value.fields['implementation.operatorOrg'] ?? ''}
                    publisher={organisations.publisher} follows={organisations.follows} unticked={organisations.unticked} onUntick={organisations.onUntick} options={organisations}
                    onChange={(next) => onChange({ ...value, fields: { ...value.fields, 'implementation.operator': next.operator, 'implementation.operatorOrg': next.operatorOrg } })} />
            ) : field.options ? <label key={field.path} className="flex flex-col gap-1 text-sm">
                <span>{field.label}</span>
                <Select value={value.fields[field.path] ?? ''} onValueChange={(next) => changeField(field.path, next)} noneLabel="Keine Angabe"
                    options={Object.entries(field.options).map(([key, label]) => ({ value: key, label }))} />
                {field.hint && <span className="text-xs text-muted-foreground">{field.hint}</span>}
            </label> : <TextField key={field.path} id={field.path} label={field.label} value={value.fields[field.path] ?? ''} onChange={(text) => changeField(field.path, text)}
                type={field.kind === 'email' || field.kind === 'url' ? field.kind : 'text'} rows={field.kind === 'multiline' || field.kind === 'list' ? 3 : undefined}
                hint={field.hint ?? (field.kind === 'list' ? 'Ein Eintrag pro Zeile.' : undefined)} wide={field.kind === 'multiline'} />)}
        </PartPanel>)}
    </>
}
