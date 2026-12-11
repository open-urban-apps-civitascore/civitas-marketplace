'use client'

import { Trash2 } from 'lucide-react'

import { LeadOrganisationField, type OrganisationChoice, type OrganisationOptions } from '@/components/export/organisation-field'
import { PartPanel } from '@/components/export/steckbrief-layout'
import { METADATA_GROUPS, type MetadataDraft } from '@/lib/export/metadata'
import type { SteckbriefPart } from '@/lib/export/steckbrief-progress'
import { THEME_LABELS, THEME_ORDER } from '@/lib/catalog/vocabulary'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'

export const inputClass = 'w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40'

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
    /** The lead organisation as a picker; `follows`: empty means „wie Herausgeber“. */
    organisations?: OrganisationOptions & { publisher: OrganisationChoice; follows: boolean }
}) {
    const changeField = (path: string, text: string) => onChange({ ...value, fields: { ...value.fields, [path]: text } })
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
            <label className="flex flex-col gap-1 text-sm md:col-span-2">
                <span>Schlagworte</span>
                <input className={inputClass} value={keywords} onChange={(event) => onKeywordsChange(event.target.value)} />
                <span className="text-xs text-muted-foreground">Mit Komma trennen.</span>
            </label>
        </PartPanel>
        {METADATA_GROUPS.map((group) => <PartPanel key={group.id} part={partOf(group.id)} titleAs={titleAs}>
            {group.fields.map((field) => field.kind === 'organisation' ? null : field.path === 'implementation.operator' && organisations ? (
                <LeadOrganisationField key={field.path} operator={value.fields[field.path] ?? ''} operatorOrg={value.fields['implementation.operatorOrg'] ?? ''}
                    publisher={organisations.publisher} follows={organisations.follows} options={organisations}
                    onChange={(next) => onChange({ ...value, fields: { ...value.fields, 'implementation.operator': next.operator, 'implementation.operatorOrg': next.operatorOrg } })} />
            ) : <label key={field.path} className={`flex flex-col gap-1 text-sm ${field.kind === 'multiline' ? 'md:col-span-2' : ''}`}>
                <span>{field.label}</span>
                {field.options ? <Select value={value.fields[field.path] ?? ''} onValueChange={(next) => changeField(field.path, next)} noneLabel="Keine Angabe"
                    options={Object.entries(field.options).map(([key, label]) => ({ value: key, label }))} /> : field.kind === 'multiline' || field.kind === 'list' ? <textarea className={inputClass} rows={3} value={value.fields[field.path] ?? ''} onChange={(event) => changeField(field.path, event.target.value)} />
                    : <input className={inputClass} type={field.kind ?? 'text'} value={value.fields[field.path] ?? ''} onChange={(event) => changeField(field.path, event.target.value)} />}
                {(field.hint || field.kind === 'list') && <span className="text-xs text-muted-foreground">{field.hint ?? 'Ein Eintrag pro Zeile.'}</span>}
            </label>)}
        </PartPanel>)}
        <PartPanel part={partOf('bilder')} titleAs={titleAs}>
            <div className="flex flex-col gap-4 md:col-span-2">
            <p className="text-sm text-muted-foreground">HTTPS-Adresse oder Bildpfad im Paketordner. Bilder werden hier verlinkt, nicht hochgeladen - und derzeit noch nicht auf der Detailseite angezeigt, solange sie nicht über den Marktplatz ausgeliefert werden.</p>
            {value.media.map((item, index) => <div key={index} className="grid gap-3 rounded-lg border p-4">
                <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium">Bild {index + 1}</span>
                    <Button variant="ghost" icon={Trash2} aria-label={`Bild ${index + 1} entfernen`} title={`Bild ${index + 1} entfernen`}
                        onClick={() => onChange({ ...value, media: value.media.filter((_, i) => i !== index) })} />
                </div>
                {/* Required only once the row says something. An untouched row is
                    dropped on submit anyway (see draftMetadata), so marking its
                    fields required would deadlock the step for anyone who added a
                    row and changed their mind. */}
                {(['src', 'alt', 'caption'] as const).map((key) => <label key={key} className="flex flex-col gap-1 text-sm">
                    <span>{key === 'src' ? 'Bildadresse / Pfad *' : key === 'alt' ? 'Alternativtext *' : 'Bildunterschrift'}</span>
                    <input className={inputClass} value={item[key]} required={key !== 'caption' && Object.values(item).some((text) => text.trim())} onChange={(event) => onChange({ ...value, media: value.media.map((row, i) => i === index ? { ...row, [key]: event.target.value } : row) })} />
                </label>)}
            </div>)}
            <Button className="self-start" onClick={() => onChange({ ...value, media: [...value.media, { src: '', alt: '', caption: '' }] })}>Bild hinzufügen</Button>
            </div>
        </PartPanel>
    </>
}
