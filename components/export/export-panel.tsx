'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { Eye } from 'lucide-react'
import { exportAction, inspectExportSource, type ExportActionResult, type ExportIntent } from '@/lib/export-actions'
import { FILL_REQUEST_FAILED, requestNewVersionFill } from '@/lib/export/fill-request'
import type { NewVersionFill } from '@/lib/export/new-version-fill'
import type { ExportReadiness, ExportTarget } from '@/lib/export/config'
import type { ExportSource } from '@/lib/export/sources'
import { draftStart, draftStartedOn, draftStepAt, draftTime, resumableDatasets, type ShareDraft } from '@/lib/export/share-drafts'
import { alongsideOptions, busyOptions, sourceOptions, type ListingState } from '@/lib/export/source-options'
import { reasonWords, removalDeclineShown } from '@/lib/export/declines'
import {
    asksWhatChanged,
    BUSY_BLOCKER,
    busyBeside,
    CHANGE_NOTE_MAX,
    declineIsNews,
    changeNoteProblem,
    filledNotice,
    followedDecline,
    followsRefOf,
    nameTakenIn,
    offerNotice,
    packageRows,
    restoredBasics,
    sharedPackageOf,
    stageNotice,
    startingBasics,
    suggestedVersion,
    unfilledNotice,
    whatChangedLead,
    whatChangedRefusal,
    wizardStart,
    type FollowedDecline,
    type ListingFacts,
    type SteckbriefBasics,
    type SteckbriefDefaults,
} from '@/lib/export/new-version'
import { reviewChangeNotice, shareProgress, takenOutNotice } from '@/lib/export/share-stages'
import { mergeRequestRef, rememberShareResult, reviewChangeBelow, shareKey, takenOutOf, type ShareStates } from '@/lib/export/share-state'
import { draftMetadata, metadataDraft, METADATA_GROUPS, type MetadataDraft } from '@/lib/export/metadata'
import { reachableStep, type SubmittedVersion, type WizardStep } from '@/lib/export/wizard-address'
import { chosenDemo } from '@/lib/export/demo-choice'
import { requiredMarks, voluntaryParts, type SteckbriefPart } from '@/lib/export/steckbrief-progress'
import { useCaseSlugPattern } from '@/lib/catalog/use-case-id'
import { THEME_LABELS, type Theme } from '@/lib/catalog/vocabulary'
import { useCatalogProposal } from '@/components/export/catalog-proposal'
import { PartPanel, SteckbriefLayout } from '@/components/export/steckbrief-layout'
import { ListedShare, SubmittedShare, submittedRow } from '@/components/export/submitted-share'
import { useRereadOnReturn, useRereadWhileWaiting } from '@/components/export/listing-refresh'
import { DiscardDraftDialog } from '@/components/export/delete-share-dialog'
import { MetadataForm } from '@/components/export/metadata-form'
import { OrganisationField } from '@/components/export/organisation-field'
import type { Organisation } from '@/lib/catalog/types'
import { withLeadDefault } from '@/lib/export/organisations'
import { MoreDatasetDemo, PackageContents } from '@/components/export/package-contents'
import { ShareSteps } from '@/components/export/share-steps'
import { BusySentence, InProgressLink, ListingLine, StageNoticeView } from '@/components/export/source-picker'
import { useShareListingReload, useShareView } from '@/components/export/share-listing-provider'
import { useShareDraftActions, useShareDrafts } from '@/components/export/use-share-drafts'
import { useWizardAddress } from '@/components/export/use-wizard-address'
import { Button, ExternalAnchor } from '@/components/ui/button'
import { Disclosure } from '@/components/ui/disclosure'
import { EmptyState, Section } from '@/components/ui/layout'
import { InlineNotice, Notice, NoticeList, Pending } from '@/components/ui/notice'
import { rowProgress } from '@/lib/export/share-tabs'
import { resultTone } from '@/lib/export/result-tone'
import { Select } from '@/components/ui/select'

const inputClass = 'w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40'
const STEPS = ['Auswählen', 'Steckbrief ergänzen', 'Vorschau & Teilen']
/** Must match `parseForm`'s rule for the address fields. */
const SEGMENT = /^[a-z0-9]{2,40}$/
interface PanelProps {
    sources: ExportSource[]
    sourceNotice?: string
    targets: ExportTarget[]
    readiness: ExportReadiness
    mayShare: boolean
    catalogUrl?: string
    defaults: SteckbriefDefaults
    /** The catalogue's organisations, for „Herausgeber“ and „Federführende Organisation“. */
    organisations: Organisation[]
    /** As `draftOwnerTag` gives it; undefined: no drafts at all. */
    draftOwner?: string
}
function Steps({ current }: { current: number }) {
    return <ol aria-label="Fortschritt" className="grid gap-2 sm:grid-cols-3">
        {STEPS.map((label, index) => <li key={label} aria-current={current === index + 1 ? 'step' : undefined}
            className={`rounded-lg border px-3 py-3 text-sm ${current === index + 1 ? 'border-primary bg-primary/5 font-semibold text-primary' : 'text-muted-foreground'}`}>
            <span className="mr-2">{index + 1}.</span>{label}
        </li>)}
    </ol>
}
/** Without the right to submit nothing is read, so nothing is greyed out. */
const NOTHING_READ: ListingState = { state: 'read', rows: [], busy: new Map() }

function listingStateOf(enabled: boolean, view: ReturnType<typeof useShareView>): ListingState {
    if (!enabled) return NOTHING_READ
    // The tab's last reading lists at once, but choices wait for this visit's.
    if (view.rows === null || view.loaded === 0) return { state: 'loading' }
    if (view.error) return { state: 'failed' }
    return { state: 'read', rows: view.rows, busy: view.tabs.busy, open: view.tabs.openByPackage, ...(view.instance ? { instance: view.instance } : {}) }
}

interface FillState {
    from: string
    answer?: NewVersionFill
    /** Its texts wait for „Angaben übernehmen“. */
    offer?: boolean
}

interface Opened {
    id: string
    /** Part of the editor's key: a new run makes a fresh form. */
    run: number
    draft?: ShareDraft
    /** A started share offered first; no form meanwhile. */
    offer?: ShareDraft
    /** Furthest step reached by the buttons; once the preview was made here, it opens again. */
    reached: WizardStep
    /** Discarded at a later step: the form starts afresh once the address is back at „Auswählen“. */
    restarting?: boolean
}
// The address is the only record of the step (`wizard-address.ts`); the buttons move the address.
// The editor is made anew per dataset, so a new choice drops the old form and its pending answer.
export function ExportPanel(props: PanelProps) {
    const { address, forward, replace, back } = useWizardAddress()
    const { drafts, ready, discard } = useShareDrafts(props.draftOwner)
    const reloadListing = useShareListingReload()
    const [opened, setOpened] = useState<Opened | null>(null)
    const [restarting, setRestarting] = useState<ShareDraft>()
    const pickerHeading = useRef<HTMLHeadingElement>(null)
    const source = address.datasetId ? props.sources.find((row) => row.id === address.datasetId) : undefined
    // Carried to every step, so a reload fills the Steckbrief the same way.
    const from = address.from
    const carry = from ? { from } : {}
    const forgeReady = props.readiness === 'ready' && props.targets.length > 0 && props.mayShare
    const view = useShareView(forgeReady)
    const listing = listingStateOf(forgeReady, view)
    const facts: ListingFacts | undefined = listing.state === 'read' ? listing : undefined

    // Waits for this browser's started shares: before, a reload would start a fresh form over the saved one.
    const wanted = ready ? source?.id : undefined
    if (ready && opened?.id !== wanted) {
        const run = (opened?.run ?? 0) + 1
        const draft = wanted ? drafts.find((entry) => entry.datasetId === wanted) : undefined
        setOpened(!wanted ? null : draft && address.step === 1 && !address.resume ? { id: wanted, run, offer: draft, reached: 1 }
            : { id: wanted, run, draft, reached: 1 })
    }
    if (opened?.restarting && address.step === 1) setOpened({ ...opened, restarting: false })

    const hasDraft = drafts.some((entry) => entry.datasetId === source?.id)
    // A later step stays open for a busy dataset (link or race): the server refuses on submit.
    const start = source ? wizardStart(source, facts, { started: hasDraft, ...(from ? { from } : {}) }, props.targets.map((target) => target.key)) : {}
    const stage = start.stage
    const blocked = stage?.kind === 'busy'
    const notice = source && stage ? stageNotice(stage, source.name) : undefined
    // Submitted before a reload: GitLab knows where it stands, the form is gone. Not while it is still open here.
    const submitted = source && address.step === 3 && !hasDraft && (opened?.reached ?? 1) < 3 ? address.submitted : undefined
    const current: WizardStep = !source ? 1 : submitted ? 3 : opened?.restarting ? 1
        : reachableStep(address.step, { datasetKnown: true, steckbrief: hasDraft || (opened?.reached ?? 1) >= 3 })
    const editing = opened && !submitted && !opened.offer && opened.id === source?.id && !opened.restarting ? opened : undefined
    // The fill waits for the content, so the content comes first; a continued share fills in its own.
    const [contentRead, setContentRead] = useState<string>()
    const continued = opened?.id === source?.id && opened?.draft !== undefined
    const fillWanted = start.fill && forgeReady && !continued && (contentRead === source?.id || current > 1) ? start.fill : undefined
    const { targetKey: fillTarget, slug: fillSlug, version: fillVersion } = fillWanted ?? {}
    const fillKey = fillTarget && fillSlug && fillVersion ? `${fillTarget}|${fillSlug}|${fillVersion}` : undefined
    const [fills, setFills] = useState<Readonly<Record<string, NewVersionFill>>>({})
    const answered = fillKey ? fills[fillKey] : undefined
    useEffect(() => {
        if (!fillKey || answered || !fillTarget || !fillSlug || !fillVersion) return
        // A route, not a server action: it holds up no other action, and a new choice cancels it.
        const request = new AbortController()
        requestNewVersionFill({ targetKey: fillTarget, slug: fillSlug, version: fillVersion }, request.signal)
            .then((answer) => {
                if (!request.signal.aborted) setFills((known) => ({ ...known, [fillKey]: answer }))
            })
            .catch(() => {
                if (!request.signal.aborted) setFills((known) => ({ ...known, [fillKey]: { status: 'error', detail: FILL_REQUEST_FAILED } }))
            })
        return () => request.abort()
    }, [fillKey, answered, fillTarget, fillSlug, fillVersion])
    const fill: FillState | undefined = fillVersion && fillKey ? { from: fillVersion, ...(answered ? { answer: answered } : {}), ...(start.offer ? { offer: true } : {}) } : undefined

    useEffect(() => {
        if (!ready || opened?.restarting) return
        if (!source) {
            // A link whose dataset is gone keeps its version: the person chooses another dataset for it.
            if (address.datasetId || address.step > 1) replace({ step: 1, ...(address.from ? { from: address.from } : {}) })
        } else if (current < address.step) replace({ datasetId: source.id, step: current, resume: true, ...(address.from ? { from: address.from } : {}) })
    }, [ready, opened?.restarting, address, source, current, replace])

    // Only when coming back to „Auswählen“: on arrival or after a choice, focus stays in the dropdown.
    const previousStep = useRef(current)
    useEffect(() => {
        if (current === 1 && previousStep.current > 1) {
            pickerHeading.current?.focus()
            pickerHeading.current?.scrollIntoView({ block: 'start' })
        }
        previousStep.current = current
    }, [current])
    // A late listing may make the dataset busy and remove the focused button: focus the heading then.
    useEffect(() => {
        if (blocked && current === 1 && (!document.activeElement || document.activeElement === document.body)) pickerHeading.current?.focus()
    }, [blocked, current])

    /** Forward by a new history entry, back through history: the browser's buttons then go the same way. */
    const go = (step: WizardStep) => {
        if (!source) return
        // Also when already shown: a preview remade for an address must stay open once submitting drops the draft.
        setOpened((previous) => (previous && step > previous.reached ? { ...previous, reached: step } : previous))
        if (step === current) return
        if (step < current) {
            back({ datasetId: source.id, step, resume: true, ...carry })
            return
        }
        // Coming back to „Auswählen“ later continues what is started from here on, rather than asking.
        if (current === 1) replace({ datasetId: source.id, step: 1, resume: true, ...carry })
        forward({ datasetId: source.id, step, ...carry })
    }
    const fallBack = (step: WizardStep) => {
        if (source && step < current) replace({ datasetId: source.id, step, resume: true, ...carry })
    }
    // A link's version goes only with the first choice; failed fills are asked again on the next one.
    const choose = (id: string) => {
        setFills((known) => Object.fromEntries(Object.entries(known).filter(([, answer]) => answer.status !== 'error')))
        replace({ datasetId: id, step: 1, ...(address.datasetId ? {} : carry) })
    }
    const continueDraft = (draft: ShareDraft) => {
        setOpened((previous) => ({ id: draft.datasetId, run: (previous?.run ?? 0) + 1, draft, reached: 1 }))
        replace({ datasetId: draft.datasetId, step: 1, resume: true, ...carry })
        if (draft.step === 2) forward({ datasetId: draft.datasetId, step: 2, ...carry })
        else pickerHeading.current?.focus()
    }
    const startAfresh = (id: string) => {
        setOpened((previous) => ({ id, run: (previous?.run ?? 0) + 1, reached: 1, ...(current > 1 ? { restarting: true } : {}) }))
        if (current > 1) back({ datasetId: id, step: 1, ...carry })
        else pickerHeading.current?.focus()
    }
    const showSubmitted = (version: SubmittedVersion) => {
        if (!source || address.step !== 3) return
        if (address.submitted?.slug !== version.slug || address.submitted.version !== version.version) replace({ datasetId: source.id, step: 3, ...carry, submitted: version })
    }
    const options = sourceOptions(props.sources, drafts, listing, { datasetId: address.datasetId, ...(from ? { from } : {}) })

    if (!props.sources.length) return <EmptyState>Diese Instanz hat noch keinen Datensatz, den du lesen darfst.</EmptyState>
    if (address.datasetId && !ready) {
        return <div className="flex flex-col gap-6">
            <Steps current={source ? address.step : 1} />
            <Pending>Wird geladen …</Pending>
        </div>
    }
    const started = opened?.offer && !blocked ? drafts.find((draft) => draft.datasetId === opened.id) ?? opened.offer : undefined
    const startedLine = started ? `Für diesen Datensatz hast du am ${draftStartedOn(started)} angefangen.` : undefined
    return <div className="flex flex-col gap-6">
        <Steps current={current} />
        {current === 1 && <section className="flex flex-col gap-4 rounded-xl border bg-card p-6">
            <div className="flex flex-col gap-1">
                <h2 ref={pickerHeading} tabIndex={-1} className="scroll-mt-20 text-xl font-semibold focus:outline-none">Welchen Datensatz möchtest du teilen?</h2>
                {from && !source && <p className="text-sm text-muted-foreground">Wähle den Datensatz, aus dem die neue Version entstehen soll.</p>}
            </div>
            {props.sourceNotice && <Notice tone="neutral">{props.sourceNotice}</Notice>}
            <div className="flex flex-col gap-2">
                <label className="flex flex-col gap-2 text-sm">
                    <span>Datensatz</span>
                    <Select value={source?.id ?? ''} onValueChange={choose} placeholder="Bitte auswählen …" options={options} />
                </label>
                <ListingLine listing={listing} />
            </div>
            <BusySentence options={busyOptions(options)} />
            {notice && <StageNoticeView notice={notice} />}
            {started && (
                <Notice tone="neutral" title={`Für diesen Datensatz hast du am ${draftStartedOn(started)} angefangen.`}
                    action={<div className="flex flex-wrap gap-2">
                        <Button variant="primary" onClick={() => continueDraft(started)}>Weitermachen</Button>
                        <Button onClick={() => setRestarting(started)}>Neu beginnen</Button>
                    </div>}>
                    Gespeichert in diesem Browser. „Neu beginnen“ verwirft deine bisherigen Angaben.
                </Notice>
            )}
            {/* Focus stays in the dropdown, so what appears below it is announced. */}
            <p role="status" className="sr-only">{[notice?.text, startedLine].filter(Boolean).join(' ')}</p>
            {restarting && <DiscardDraftDialog title={draftTitle(restarting)} draft={restarting} onCancel={() => setRestarting(undefined)}
                onConfirm={() => { setRestarting(undefined); discard(restarting.datasetId); startAfresh(restarting.datasetId) }} />}
        </section>}
        {submitted && source && <SubmittedStep shared={submitted} datasetId={source.id} view={view} catalogUrl={props.catalogUrl} />}
        {editing && source && <ExportEditor key={`${source.id}:${editing.run}`} {...props} person={view.person} source={source} draft={editing.draft}
            step={current} blocked={blocked} listing={facts}
            start={{ ...(start.version ? { version: start.version } : {}), ...(fill ? { fill } : {}) }}
            onNavigate={go} onFallBack={fallBack} onProposed={reloadListing} onSubmitted={showSubmitted} onContentRead={() => setContentRead(source.id)} onDiscarded={() => startAfresh(source.id)} />}
    </div>
}

function SubmittedStep({ shared, datasetId, view, catalogUrl }: { shared: SubmittedVersion; datasetId: string; view: ReturnType<typeof useShareView>; catalogUrl?: string }) {
    const { proposing, propose, outcomeFor } = useCatalogProposal(view.reload)
    const row = submittedRow(view.rows ?? [], shared, datasetId)
    const pkg = row && sharedPackageOf(view.rows ?? [], { slug: row.slug, targetKey: row.targetKey, anyInstance: true }, view.instance)
    useRereadOnReturn(true, view.readAt, view.pending, view.reread)
    useRereadWhileWaiting(row !== undefined && rowProgress(row).turn === 'reviewers', view.reread)
    return <SubmittedShare shared={shared} row={row} person={view.person}
        reading={view.error ? 'failed' : view.rows === null || view.loaded === 0 ? 'loading' : 'read'}
        suggested={suggestedVersion(pkg, [shared.version])}
        catalogBlocker={catalogUrl ? undefined : NO_CATALOGUE}
        checking={view.pending} proposing={row !== undefined && proposing === row.key} outcome={row && outcomeFor(row.key)}
        onCheck={view.reload} onPropose={propose} />
}

const NO_CATALOGUE = 'Der Katalog ist auf dieser Instanz noch nicht eingerichtet - das richtet der Betrieb ein.'

const ADDRESS_FIELDS: { key: 'publisher' | 'slug' | 'domain'; label: string; hint: string }[] = [
    { key: 'publisher', label: 'Herausgeber-Kürzel *', hint: 'Steht vorn in der Adresse, zum Beispiel openurbanapps. 2 bis 40 Kleinbuchstaben oder Ziffern.' },
    { key: 'slug', label: 'Kurzname *', hint: 'Steht hinten in der Adresse, zum Beispiel baumkataster-mitte. 2 bis 60 Kleinbuchstaben, Ziffern oder Bindestriche, nicht am Anfang oder Ende.' },
    { key: 'domain', label: 'Fachgebiet *', hint: 'Auf Englisch, zum Beispiel environment, mobility oder general - es steht in den Kennungen der Bausteine. 2 bis 40 Kleinbuchstaben oder Ziffern.' },
]

function draftTitle(draft: ShareDraft): string {
    return draft.basics.displayName?.trim() || draft.datasetName
}

/** Over the defaults, so fields added since the draft was saved start empty, not undefined. */
function restoreMetadata(saved: MetadataDraft, defaults: MetadataDraft): MetadataDraft {
    return { fields: { ...defaults.fields, ...saved.fields }, themes: saved.themes, media: saved.media }
}
function stamped(payload: ShareDraft, startedAt: { current: string | undefined }): ShareDraft {
    const at = new Date().toISOString()
    startedAt.current ??= at
    return { ...payload, savedAt: at, startedAt: startedAt.current }
}
function ExportEditor({ source, sources, targets, readiness, mayShare, catalogUrl, defaults, organisations, draftOwner, person, draft, step, blocked, listing, start, onNavigate, onFallBack, onProposed, onSubmitted, onContentRead, onDiscarded }: PanelProps & {
    person?: string
    source: ExportSource
    draft?: ShareDraft
    step: WizardStep
    blocked: boolean
    listing?: ListingFacts
    start: { version?: string; fill?: FillState }
    onNavigate: (step: WizardStep) => void
    onFallBack: (step: WizardStep) => void
    onProposed: () => void
    /** Keeps the submitted version in the address, for a reload. */
    onSubmitted: (version: SubmittedVersion) => void
    onContentRead: () => void
    onDiscarded: () => void
}) {
    const stepHeading = useRef<HTMLHeadingElement>(null)
    useEffect(() => {
        if (step === 1) return
        stepHeading.current?.focus()
        stepHeading.current?.scrollIntoView({ block: 'start' })
    }, [step])
    const [inventory, setInventory] = useState<Awaited<ReturnType<typeof inspectExportSource>> | null>(null)
    const [inventoryAttempt, setInventoryAttempt] = useState(0)
    // Demo streams are taken along unless unticked, so a stream made in the meantime arrives ticked; drafts only on request.
    const [demoExcluded, setDemoExcluded] = useState<ReadonlySet<string>>(() => new Set(draft?.demoExcluded ?? []))
    const [demoWanted, setDemoWanted] = useState<ReadonlySet<string>>(() => new Set(draft?.demoWanted ?? []))
    // Dashboards too: every one Superset has goes along unless unticked.
    const [dashboardExcluded, setDashboardExcluded] = useState<ReadonlySet<string>>(() => new Set(draft?.dashboardExcluded ?? []))
    // Further datasets that travel in the same package, each as a dataset of its own.
    const furtherDatasets = alongsideOptions(source, sources)
    const [moreDatasetIds, setMoreDatasetIds] = useState<ReadonlySet<string>>(() =>
        new Set(resumableDatasets(draft, furtherDatasets.map((further) => further.source.id))))
    const toggleMoreDataset = (id: string) => {
        setDirty(true)
        setMoreDatasetIds((chosen) => {
            const next = new Set(chosen)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }
    // The contents of a further dataset, read once it is ticked: its demo data are chosen like the first one's.
    const [moreInventories, setMoreInventories] = useState<Readonly<Record<string, Awaited<ReturnType<typeof inspectExportSource>>>>>({})
    const unreadMore = [...moreDatasetIds].filter((id) => !(id in moreInventories)).join(',')
    useEffect(() => {
        if (!unreadMore) return
        let cancelled = false
        for (const id of unreadMore.split(',')) {
            inspectExportSource(id)
                .then((value) => { if (!cancelled) setMoreInventories((read) => ({ ...read, [id]: value })) })
                .catch(() => { if (!cancelled) setMoreInventories((read) => ({ ...read, [id]: { artifacts: [], warnings: [], error: 'Die Anfrage an den Server ist fehlgeschlagen.' } })) })
        }
        return () => { cancelled = true }
    }, [unreadMore])
    const reloadMore = (id: string) => setMoreInventories((read) => Object.fromEntries(Object.entries(read).filter(([key]) => key !== id)))
    const [pending, startTransition] = useTransition()
    const [result, setResult] = useState<ExportActionResult | null>(null)
    const [preview, setPreview] = useState<ExportActionResult['preview']>()
    // Going back drops the preview and answer, which describe a form about to change; forward keeps them.
    // `keepAnswer`: once, when a preview opened by an address failed, so the Steckbrief can say why.
    const [shownStep, setShownStep] = useState(step)
    const [keepAnswer, setKeepAnswer] = useState(false)
    if (shownStep !== step) {
        setShownStep(step)
        if (step < shownStep) {
            setPreview(undefined)
            if (keepAnswer) setKeepAnswer(false)
            else setResult(null)
        }
    }
    const catalog = source.catalog
    const filled = start.fill?.answer?.status === 'ok' ? start.fill.answer.steckbrief : undefined
    // Offered texts wait for the click; the address applies at once, so it stays the same package.
    const texts = start.fill?.offer ? undefined : filled
    const startingWith = { ...(texts ? { fill: texts } : filled ? { address: filled } : {}), ...(start.version ? { version: start.version } : {}) }
    const startingMetadata = () => metadataDraft(texts?.metadata ?? catalog?.metadata)
    const [basics, setBasics] = useState<SteckbriefBasics>(() => restoredBasics(startingBasics(source, defaults, startingWith), draft?.basics, organisations))
    // New organisations proposed in this share: its catalogue entry adds them to the list.
    const [proposals, setProposals] = useState<Organisation[]>(() => draft?.organisations ?? [])
    const organisationOptions = {
        listed: organisations,
        proposals,
        allowNew: true,
        onPropose: (organisation: Organisation) => {
            setProposals((before) => [...before.filter((known) => known.id !== organisation.id), organisation])
            setDirty(true)
        },
    }
    const [metadata, setMetadata] = useState(() =>
        draft ? restoreMetadata(draft.metadata, startingMetadata()) : startingMetadata())
    const [targetKey, setTargetKey] = useState(() =>
        draft && targets.some((target) => target.key === draft.targetKey) ? draft.targetKey
            : filled && targets.some((target) => target.key === filled.targetKey) ? filled.targetKey : targets[0]?.key ?? '')
    // The listing and fill apply only while untouched: a reading after a submit must not move the version.
    const [untouched, setUntouched] = useState(!draft)
    const startKey = `${filled ? `${filled.targetKey}|${filled.from}` : ''}|${start.version ?? ''}`
    const [startedWith, setStartedWith] = useState(startKey)
    const [filledFrom, setFilledFrom] = useState(draft ? undefined : texts)
    if (startKey !== startedWith) {
        setStartedWith(startKey)
        if (untouched) {
            setBasics(startingBasics(source, defaults, startingWith))
            setMetadata(startingMetadata())
            if (filled && targets.some((target) => target.key === filled.targetKey)) setTargetKey(filled.targetKey)
            setFilledFrom(texts)
        }
    }
    const offered = start.fill?.offer && filled && !filledFrom ? filled : undefined
    const takeOver = (earlier: NonNullable<typeof filled>) => {
        setBasics({ ...startingBasics(source, defaults, { fill: earlier, version: basics.version }), changeNote: basics.changeNote })
        setMetadata(metadataDraft(earlier.metadata))
        setFilledFrom(earlier)
        setDirty(true)
        setUntouched(false)
        // The button goes with its notice.
        stepHeading.current?.focus()
    }
    // Only real changes save, so a draft keeps the time of its last real change.
    const [dirty, setDirty] = useState(false)
    const [savedAt, setSavedAt] = useState<string | undefined>(draft?.savedAt)
    const stored = useRef(draft !== undefined)
    const startedAt = useRef(draft ? draftStart(draft) : undefined)
    const [pendingIntent, setPendingIntent] = useState<ExportIntent>()
    const [discarding, setDiscarding] = useState<Pick<ShareDraft, 'savedAt' | 'startedAt'>>()
    const { save: saveDraft, discard: discardDraft } = useShareDraftActions(draftOwner)
    const unsaved = useRef<ShareDraft | null>(null)
    const forgeReady = readiness === 'ready' && targets.length > 0 && mayShare
    // Per version, so previewing another version does not forget this one's proposal.
    const currentShareKey = shareKey({ ...basics, targetKey })
    const [shareStates, setShareStates] = useState<ShareStates>({})
    const known = shareStates[currentShareKey] ?? {}
    const progress = shareProgress({ version: basics.version, bundle: known.bundle, catalog: known.catalog })
    const takenOutVersion = takenOutOf(shareStates, currentShareKey)
    const takenOut = takenOutVersion ? <Notice tone="neutral">{takenOutNotice(takenOutVersion)}</Notice> : undefined
    // The review changed the version before this one: sharing from the dataset would write over it, so warn.
    const changed = reviewChangeBelow(listing?.rows ?? null, { targetKey, slug: basics.slug, version: basics.version })
    const reviewChange = changed ? (
        <Notice tone="warn" action={<ExternalAnchor href={changed.changeUrl}>Änderung ansehen</ExternalAnchor>}>
            {reviewChangeNotice(changed.version)}
        </Notice>
    ) : undefined
    // By the form's short name, not the one „Auswählen“ found: the person may have changed it.
    const formPackage = listing ? sharedPackageOf(listing.rows, { slug: basics.slug, targetKey, anyInstance: true }, listing.instance) : undefined
    const packageKey = `${targetKey}|${basics.slug.trim().toLowerCase()}`
    // A "no" learnt from a refusal, where the listing did not know it yet.
    const [heard, setHeard] = useState<{ key: string; followed: FollowedDecline }>()
    const followed = (heard?.key === packageKey ? heard.followed : undefined) ?? (listing ? followedDecline(formPackage, listing.instance) : undefined)
    const whatChanged = asksWhatChanged(followed, basics.version) ? followed : undefined
    const wayOn = suggestedVersion(formPackage, [basics.version])
    const beside = listing ? busyBeside(packageRows(listing, source.id, basics.slug), { targetKey, slug: basics.slug, version: basics.version }) : []
    const busyNotice = beside.length ? stageNotice({ kind: 'busy', rows: beside }, source.name) : undefined
    const nameTaken = listing && !catalog ? nameTakenIn(listing.rows, basics.slug, listing.instance, targetKey) : undefined
    const nameNotice = nameTaken ? stageNotice({ kind: 'name-taken', slug: nameTaken.slug, pkg: nameTaken }, source.name) : undefined
    const fillNotice = !start.fill || !untouched ? undefined
        : !start.fill.answer ? <Pending>Angaben aus Version {start.fill.from} werden geholt …</Pending>
            : start.fill.answer.status !== 'ok' ? <Notice tone="neutral">{unfilledNotice(start.fill.from, start.fill.answer.detail)}</Notice>
                : undefined
    // Not read for a busy dataset at „Auswählen“: a server action queued for nothing delays the next.
    const unread = blocked && step === 1
    const reportRead = useRef(onContentRead)
    useEffect(() => {
        reportRead.current = onContentRead
    })
    useEffect(() => {
        if (unread) return
        let cancelled = false
        inspectExportSource(source.id).then((value) => {
            if (cancelled) return
            setInventory(value)
            if (!value.error) reportRead.current()
        })
            .catch(() => { if (!cancelled) setInventory({ artifacts: [], warnings: [], error: 'Die Anfrage an den Server ist fehlgeschlagen.' }) })
        return () => { cancelled = true }
    }, [source.id, inventoryAttempt, unread])
    const toSteckbrief = () => {
        setKeepAnswer(true)
        onFallBack(2)
    }
    const run = (intent: ExportIntent) => {
        // A "no" the page learnt of after the Steckbrief is answered there, not on this step.
        if (intent === 'bundle' && whatChanged && changeNoteProblem(basics.changeNote)) {
            setResult({ intent, status: 'invalid', detail: whatChangedRefusal(whatChanged) })
            if (step === 3) toSteckbrief()
            return
        }
        propose(intent)
    }
    const propose = (intent: ExportIntent) => startTransition(async () => {
        setPendingIntent(intent)
        setUntouched(false)
        // The version this request is about, even if the form changes while it runs.
        const requestKey = currentShareKey
        const requestPackage = packageKey
        const data = new FormData()
        for (const [key, value] of Object.entries(basics)) data.set(key, value)
        data.set('datasetId', source.id)
        data.set('targetKey', targetKey)
        const sentMetadata = withLeadDefault(draftMetadata(metadata), basics)
        data.set('catalogMetadata', JSON.stringify(sentMetadata))
        const leadCode = (sentMetadata.implementation as { operatorOrg?: string } | undefined)?.operatorOrg
        data.set('organisations', JSON.stringify(proposals.filter((proposal) => proposal.id === basics.maintainerOrg || proposal.id === leadCode)))
        data.set('demoStreams', JSON.stringify(demoChosen))
        data.set('dashboards', JSON.stringify(dashboardChosen))
        data.set('datasetsAlongside', JSON.stringify([...moreDatasetIds]))
        if (whatChanged) data.set('follows', JSON.stringify(followsRefOf(whatChanged)))
        data.set('intent', intent)
        try {
            const next = await exportAction(null, data)
            setResult(next)
            setShareStates((previous) => rememberShareResult(previous, requestKey, next))
            const failedHere = intent === 'preview' && next.status !== 'ok' && step === 3
            if (next.preview && !failedHere) setPreview(next.preview)
            if (intent === 'preview' && next.status === 'ok') onNavigate(3)
            if (failedHere) toSteckbrief()
            if (next.follows) {
                setHeard({ key: requestPackage, followed: next.follows })
                if (step === 3) toSteckbrief()
            }
            const landed = next.status === 'ok' || next.status === 'already-open' || next.status === 'unchanged'
            if (intent === 'bundle' && landed) forgetDraft()
            const saidNo = declineIsNews(listing?.rows, next)
            if (((intent === 'bundle' || intent === 'catalog') && (landed || next.busy)) || saidNo) onProposed()
        } catch {
            setResult({ intent, status: 'error', detail: 'Die Anfrage ist fehlgeschlagen. Bitte erneut versuchen.' })
            if (intent === 'preview' && step === 3) toSteckbrief()
        } finally {
            setPendingIntent(undefined)
        }
    })
    const forgetDraft = () => {
        unsaved.current = null
        stored.current = false
        startedAt.current = undefined
        discardDraft(source.id)
        setSavedAt(undefined)
        setDirty(false)
    }
    const editBasics = (key: keyof SteckbriefBasics, value: string) => {
        setBasics({ ...basics, [key]: value })
        setDirty(true)
        setUntouched(false)
    }
    const addressInvalid = !SEGMENT.test(basics.publisher.trim().toLowerCase()) || !useCaseSlugPattern.test(basics.slug.trim().toLowerCase())
        || !SEGMENT.test(basics.domain.trim().toLowerCase())
    // Valid values as `catalogEntryHref` spells them; wrong ones not tidied, so they show as typed.
    const addressHref = `/use-cases/${basics.publisher.trim().toLowerCase()}/${basics.slug.trim().toLowerCase()}`
    const voluntary = voluntaryParts(metadata, basics.keywords, Boolean(basics.maintainer.trim()))
    const facts: SteckbriefPart = { id: 'pflichtangaben', title: 'Pflichtangaben', group: 'required', marks: requiredMarks(basics, false) }
    const change: SteckbriefPart | undefined = whatChanged && {
        id: 'geaendert', title: 'Änderung', group: 'required', marks: requiredMarks(basics, true).slice(0, 1),
    }
    const addressPart: SteckbriefPart = {
        id: 'adresse', title: 'Adresse und Ablageort', group: 'prefilled', wrong: addressInvalid,
        said: 'schon ausgefüllt',
        marks: ADDRESS_FIELDS.map(({ key, label }) => ({ id: `adresse-${key}`, label, filled: Boolean(basics[key].trim()) })),
    }
    const editMetadata = (next: MetadataDraft) => { setMetadata(next); setDirty(true); setUntouched(false) }
    const chooseTarget = (key: string) => { setTargetKey(key); setDirty(true); setUntouched(false) }
    useEffect(() => {
        // Not for a demo stream unticked in „Auswählen“ alone: looking at a dataset starts no share.
        const resumeAt = draftStepAt(step, stored.current)
        if (!dirty || !resumeAt) return
        const payload: ShareDraft = {
            datasetId: source.id, datasetName: source.name, savedAt: '', step: resumeAt,
            basics, metadata, targetKey, demoExcluded: [...demoExcluded], demoWanted: [...demoWanted],
            dashboardExcluded: [...dashboardExcluded], moreDatasetIds: [...moreDatasetIds],
            ...(proposals.length ? { organisations: proposals } : {}),
        }
        unsaved.current = payload
        const timer = window.setTimeout(() => {
            const saving = stamped(payload, startedAt)
            if (saveDraft(saving)) {
                stored.current = true
                setSavedAt(saving.savedAt)
            }
            unsaved.current = null
        }, 600)
        return () => window.clearTimeout(timer)
    }, [dirty, step, basics, metadata, targetKey, demoExcluded, demoWanted, dashboardExcluded, moreDatasetIds, proposals, source.id, source.name, saveDraft])
    // Leaving before the timer fires writes the last edits at once.
    useEffect(() => {
        const flush = () => {
            if (!unsaved.current) return
            saveDraft(stamped(unsaved.current, startedAt))
            unsaved.current = null
        }
        window.addEventListener('pagehide', flush)
        return () => {
            window.removeEventListener('pagehide', flush)
            flush()
        }
    }, [saveDraft])
    // Only a request in flight can still be lost by closing the tab; everything typed is saved.
    useEffect(() => {
        if (!pending) return
        const warn = (event: BeforeUnloadEvent) => {
            event.preventDefault()
            // Older Safari and some embedded browsers show the dialog only with a return value.
            event.returnValue = ''
        }
        window.addEventListener('beforeunload', warn)
        return () => window.removeEventListener('beforeunload', warn)
    }, [pending])
    const reloadInventory = () => { setInventory(null); setInventoryAttempt((n) => n + 1) }
    // The content of every dataset in the package: the preview waits for it, and is not made without it.
    const contentRead = inventory !== null && !unreadMore
    const unreadableMore = [...moreDatasetIds].filter((id) => moreInventories[id]?.error)
    const contentError = inventory?.error ?? unreadableMore.map((id) => moreInventories[id].error)[0]
    const reloadContent = () => {
        if (inventory?.error) reloadInventory()
        unreadableMore.forEach(reloadMore)
    }
    // The first dataset's demo data and those of every ticked further dataset.
    const demoInventories = [inventory, ...[...moreDatasetIds].map((id) => moreInventories[id])]
    const demoChosen = chosenDemo(demoInventories.flatMap((read) => read?.demo?.sources ?? []), demoExcluded, demoWanted)
    const wantDemo = (id: string) => {
        setDirty(true)
        setDemoWanted((wanted) => new Set([...wanted, id]))
    }
    const toggleDemo = (id: string) => {
        setDirty(true)
        setDemoExcluded((excluded) => {
            const next = new Set(excluded)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }
    const dashboardChosen = (inventory?.dashboards ?? [])
        .filter((dashboard) => dashboard.inSuperset && !dashboardExcluded.has(dashboard.id))
        .map((dashboard) => dashboard.id)
    const toggleDashboard = (id: string) => {
        setDirty(true)
        setDashboardExcluded((excluded) => {
            const next = new Set(excluded)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }
    // The package validator refuses a use case without a data structure of its own: say so before the form.
    const lacksStructure = !!inventory && !inventory.error && !inventory.artifacts.some((item) => item.type === 'structure')
    // A refused preview shows its warnings, which usually name the cause, in place of the general answer.
    const refused = step === 2 && result?.preview?.errors.length ? result.preview : undefined
    const previewBlocker = preview?.errors.length ? 'Die Paketprüfung meldet Fehler - Details in der Vorschau unten.' : undefined
    const setupBlocker = readiness !== 'ready' || targets.length === 0
        ? 'Teilen ist auf dieser Instanz noch nicht eingerichtet - das richtet der Betrieb ein. Die Vorschau geht trotzdem.'
        : mayShare ? undefined : 'Einreichen darf hier nur, wer Datenstrukturen anlegen und Datensätze bearbeiten darf, zum Beispiel Data Owner, Data Architect oder Data Steward.'
    const backToChoice = () => onNavigate(1)
    const answerAction = (answer: ExportActionResult) =>
        answer.busy ? <InProgressLink />
            : answer.mrUrl && answer.mrUrl !== known.bundle?.mrUrl && answer.mrUrl !== known.catalog?.mrUrl ? <ExternalAnchor href={answer.mrUrl}>In GitLab ansehen</ExternalAnchor>
                : undefined
    // The latest callbacks for the effects below; declared first, so it is current when they run.
    const latest = useRef({ run, onFallBack, onSubmitted })
    useEffect(() => {
        latest.current = { run, onFallBack, onSubmitted }
    })
    const proposed = known.bundle?.state === 'mr-open' || known.bundle?.state === 'on-base'
    const submittedSlug = basics.slug.trim().toLowerCase()
    const submittedVersion = basics.version.trim()
    useEffect(() => {
        if (step === 3 && proposed) latest.current.onSubmitted({ slug: submittedSlug, version: submittedVersion })
    }, [step, proposed, submittedSlug, submittedVersion])
    useEffect(() => {
        if (lacksStructure && step > 1) latest.current.onFallBack(1)
    }, [lacksStructure, step])
    // No preview on arrival (reload, link): remade once the content of every dataset is read, as it needs the demo streams.
    // Once per arrival: a failed answer and the address after it land in two renders.
    const remade = useRef(false)
    useEffect(() => {
        if (step !== 3) {
            remade.current = false
            return
        }
        if (preview || pending || !contentRead || remade.current) return
        remade.current = true
        if (contentError) latest.current.onFallBack(2)
        else latest.current.run('preview')
    }, [step, preview, pending, contentRead, contentError])
    return <div className="flex flex-col gap-6">
        {/* First thing on the step: nothing can be submitted beside another proposal. */}
        {step >= 2 && busyNotice && <StageNoticeView notice={busyNotice} />}
        {step >= 2 && <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm"><span className="text-muted-foreground">Datensatz: </span><strong>{source.name}</strong></p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {savedAt && <span className="text-xs text-muted-foreground">Zwischenstand gespeichert, {draftTime(savedAt)} ·{' '}
                    <Button variant="ghost" className="text-xs" disabled={pending} onClick={() => setDiscarding({ savedAt, startedAt: startedAt.current })}>Verwerfen</Button></span>}
                {step === 3 && <Button variant="ghost" disabled={pending} onClick={backToChoice}>Zurück zur Auswahl</Button>}
            </div>
        </div>}
        {discarding && <DiscardDraftDialog title={basics.displayName.trim() || source.name} draft={discarding}
            onCancel={() => setDiscarding(undefined)} onConfirm={() => { setDiscarding(undefined); forgetDraft(); onDiscarded() }} />}
        {step === 1 && !blocked && <Section title="Was kommt ins Paket?"
            lead={<>Das gehört zum Datensatz „{source.name}“ - in der Reihenfolge, in der die Daten fließen.</>}>
            {!inventory ? <Pending>Inhalt wird gelesen …</Pending>
                : inventory.error ? <Notice tone="error" title="Der Inhalt ließ sich nicht lesen" live action={<Button onClick={reloadInventory}>Erneut laden</Button>}>{inventory.error}</Notice>
                : <>
                    <PackageContents source={source} artifacts={inventory.artifacts} demo={inventory.demo}
                        demoExcluded={demoExcluded} demoWanted={demoWanted} onToggleDemo={toggleDemo} onWantDemo={wantDemo} onReloadDemo={reloadInventory}
                        dashboards={inventory.dashboards} dashboardExcluded={dashboardExcluded} onToggleDashboard={toggleDashboard} />
                    {lacksStructure && <Notice tone="warn" title="Es fehlt eine eigene Datenstruktur">Ohne eigene Datenstruktur lässt sich das Paket nicht teilen - die Paketprüfung verlangt mindestens eine.</Notice>}
                    {!!inventory.warnings.length && <Notice tone="warn" title="Hinweise zum Inhalt"><NoticeList items={inventory.warnings} /></Notice>}
                    {furtherDatasets.length > 0 && <fieldset className="flex flex-col gap-2 border-t pt-4">
                        <legend className="text-sm font-medium">Weitere Datensätze ins Paket</legend>
                        <p className="text-xs text-muted-foreground">Jeder kommt als eigener Datensatz ins Paket, gemeinsame Datenstrukturen und Datenquellen nur einmal. Seine Demo-Daten wählst du darunter aus. Dashboards kommen nur aus „{source.name}“.</p>
                        {furtherDatasets.map(({ source: other, detail }) => {
                            const ticked = moreDatasetIds.has(other.id)
                            const read = ticked ? moreInventories[other.id] : undefined
                            return <div key={other.id} className="flex flex-col gap-2">
                                <label className="flex items-center gap-2 text-sm">
                                    <input type="checkbox" checked={ticked} disabled={pending} onChange={() => toggleMoreDataset(other.id)} />
                                    <span>{other.name} {detail && <span className="text-xs text-muted-foreground">{detail}</span>}</span>
                                </label>
                                {ticked && (!read ? <Pending>Demo-Daten von „{other.name}“ werden gelesen …</Pending>
                                    : read.error ? <Notice tone="error" title={`„${other.name}“ ließ sich nicht lesen`} action={<Button onClick={() => reloadMore(other.id)}>Erneut laden</Button>}>{read.error}</Notice>
                                    : read.demo && <MoreDatasetDemo source={other} demo={read.demo} excluded={demoExcluded} wanted={demoWanted} onToggle={toggleDemo} onWant={wantDemo} onReload={() => reloadMore(other.id)} />)}
                            </div>
                        })}
                    </fieldset>}
                    <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-xs text-muted-foreground">Nicht im Paket: gespeicherte Daten, der Datenpool und Zugangsdaten.</p>
                        <div className="flex flex-wrap items-center gap-3">
                            {lacksStructure && <InlineNotice tone="warn" id="steckbrief-gesperrt">Geht erst mit einer eigenen Datenstruktur.</InlineNotice>}
                            <Button variant="primary" disabled={lacksStructure} aria-describedby={lacksStructure ? 'steckbrief-gesperrt' : undefined} onClick={() => onNavigate(2)}>Weiter zum Steckbrief</Button>
                        </div>
                    </div>
                </>}
        </Section>}
        {/* Announced, as focus stays in the dropdown. */}
        {step === 1 && !blocked && <p role="status" className="sr-only">{inventory && !inventory.error ? `Inhalt von „${source.name}“ gelesen` : ''}</p>}
        {step === 2 && <form className="flex flex-col gap-6" onSubmit={(event) => { event.preventDefault(); run('preview') }}>
            <div><h2 ref={stepHeading} tabIndex={-1} className="scroll-mt-20 text-xl font-semibold focus:outline-none">Steckbrief ergänzen</h2><p className="mt-1 text-sm text-muted-foreground">Für die Vorschau reichen die Pflichtangaben. Alles andere kannst du ergänzen, soweit du es weißt.</p>
                <div className="mt-3 flex flex-col gap-2 empty:hidden">
                    {nameNotice && <StageNoticeView notice={nameNotice} />}
                    {source.notice && !filledFrom && <Notice tone="neutral">{source.notice}</Notice>}
                    {filledFrom && <Notice tone="neutral">{filledNotice(filledFrom)}</Notice>}
                    {offered && <Notice tone="neutral" title={offerNotice(offered.from, !untouched).title} action={<Button onClick={() => takeOver(offered)}>Angaben übernehmen</Button>}>
                        {offerNotice(offered.from, !untouched).text}
                    </Notice>}
                    {fillNotice}
                    {known.bundle?.state === 'mr-open' && <Notice tone="neutral">Für Version {basics.version} ist schon ein Vorschlag in Prüfung{mergeRequestRef(known.bundle.mrUrl) ? ` (${mergeRequestRef(known.bundle.mrUrl)})` : ''}. Er enthält den vorherigen Stand - Änderungen gehen erst, wenn er angenommen oder zurückgezogen ist, dann mit einer neuen Version.</Notice>}
                    {known.bundle?.state === 'on-base' && <Notice tone="neutral">Version {basics.version} ist schon angenommen. Änderungen am Steckbrief gehen jetzt nur noch mit einer neuen Version.</Notice>}
                    {takenOut}
                    {reviewChange}
                </div></div>
            <fieldset disabled={pending} className="flex flex-col gap-6 disabled:opacity-60">
                <SteckbriefLayout parts={[...(change ? [change] : []), facts, ...voluntary, addressPart]}
                    action={!contentError && <Button type="submit" icon={Eye} pending={pending || !contentRead}>Vorschau erstellen</Button>}>
                    {whatChanged && change && <PartPanel part={change}>
                        <div className="flex flex-col gap-2 md:col-span-2">
                            <label htmlFor="was-geaendert" className="text-sm">Was hast du geändert? *</label>
                            <p id="was-geaendert-warum" className="text-sm text-muted-foreground">{whatChangedLead(whatChanged)}</p>
                            <p id="was-geaendert-grund" className="break-words text-sm text-foreground">{reasonWords(whatChanged.decline)}{' '}
                                <ExternalAnchor href={whatChanged.decline.mrUrl}>Vorschlag ansehen</ExternalAnchor></p>
                            <textarea id="was-geaendert" rows={3} maxLength={CHANGE_NOTE_MAX} required className={inputClass} value={basics.changeNote}
                                aria-describedby="was-geaendert-warum was-geaendert-grund was-geaendert-hinweis" onChange={(event) => editBasics('changeNote', event.target.value)} />
                            <span id="was-geaendert-hinweis" className="text-xs text-muted-foreground">1 bis {CHANGE_NOTE_MAX} Zeichen. Das Katalog-Team liest den Text im öffentlichen Vorschlag bei GitLab.</span>
                        </div>
                    </PartPanel>}
                    <PartPanel part={facts}>
                        <label className="flex flex-col gap-1 text-sm"><span>Name im Katalog *</span><input id="name-im-katalog" className={inputClass} value={basics.displayName} required onChange={(event) => editBasics('displayName', event.target.value)} /></label>
                        <OrganisationField id="herausgeber" label="Herausgeber *" required value={{ name: basics.maintainer, code: basics.maintainerOrg }} options={organisationOptions}
                            onChange={(choice) => { setBasics({ ...basics, maintainer: choice.name, maintainerOrg: choice.code }); setDirty(true); setUntouched(false) }} />
                        <label className="flex flex-col gap-1 text-sm"><span>Lizenz *</span><input id="lizenz" className={inputClass} value={basics.license} required onChange={(event) => editBasics('license', event.target.value)} /></label>
                        <label className="flex flex-col gap-1 text-sm"><span>Version *</span><input id="version" className={inputClass} value={basics.version} required onChange={(event) => editBasics('version', event.target.value)} />
                            <span className="text-xs text-muted-foreground">Drei Zahlen mit Punkt, zum Beispiel 1.0.0. Eine neue Version muss höher sein als die letzte.</span></label>
                        <label className="flex flex-col gap-1 text-sm md:col-span-2"><span>Kurzbeschreibung *</span><textarea id="kurzbeschreibung" rows={4} className={inputClass} value={basics.description} required onChange={(event) => editBasics('description', event.target.value)} /></label>
                    </PartPanel>
                    <MetadataForm value={metadata} onChange={editMetadata} keywords={basics.keywords} onKeywordsChange={(keywords) => editBasics('keywords', keywords)} parts={voluntary} later
                        organisations={{ ...organisationOptions, publisher: { name: basics.maintainer, code: basics.maintainerOrg }, follows: true }} />
                    <PartPanel part={addressPart}>
                        <p className="text-sm text-muted-foreground md:col-span-2">{catalog || filled ? 'Die Adresse ist die der bisherigen Version. Für eine eigenständige Variante kannst du sie ändern.' : 'Die Adresse ist aus dem Namen des Datensatzes gebildet. Ändern musst du sie nur, wenn sie anders lauten soll.'}</p>
                        <p className="text-sm md:col-span-2"><span className="text-muted-foreground">Adresse im Katalog: </span><span className="break-all">{addressHref}</span></p>
                        {ADDRESS_FIELDS.map(({ key, label, hint }) =>
                            <label key={key} className="flex flex-col gap-1 text-sm"><span>{label}</span><input id={`adresse-${key}`} className={inputClass} value={basics[key]} required onChange={(event) => editBasics(key, event.target.value)} /><span className="text-xs text-muted-foreground">{hint}</span></label>)}
                        <label className="flex flex-col gap-1 text-sm md:col-span-2"><span>Ablageort</span><Select value={targetKey} onValueChange={chooseTarget} disabled={!targets.length} placeholder="Nicht eingerichtet - die Vorschau geht trotzdem"
                            options={targets.map((target) => ({ value: target.key, label: target.label }))} />
                            <span className="text-xs text-muted-foreground">Wo das Paket bei GitLab abgelegt wird.</span></label>
                    </PartPanel>
                </SteckbriefLayout>
                {/* The preview needs the demo streams, so it waits for the content rather than going without. */}
                {contentError && <InlineNotice tone="warn" id="inhalt-fehlt">Der Inhalt ließ sich nicht lesen ({contentError}). Ohne ihn fehlen dem Paket die Demo-Daten - bitte erst neu laden.</InlineNotice>}
                <div className="flex flex-wrap gap-2"><Button onClick={backToChoice}>Zurück zur Auswahl</Button>
                    {contentError && <Button onClick={reloadContent}>Inhalt neu laden</Button>}
                    <Button type="submit" variant="primary" icon={Eye} pending={pending || !contentRead} disabled={Boolean(contentError)}
                        aria-describedby={contentError ? 'inhalt-fehlt' : undefined}>Vorschau erstellen</Button></div>
            </fieldset>
        </form>}
        {step === 3 && <>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h2 ref={stepHeading} tabIndex={-1} className="scroll-mt-20 text-xl font-semibold focus:outline-none">Vorschau & Teilen</h2><p className="mt-1 text-sm text-muted-foreground">Prüfe Steckbrief und Paket. Nach dem Einreichen prüft das Katalog-Team.</p></div>
                <Button variant="ghost" disabled={pending} onClick={() => onNavigate(2)}>Steckbrief bearbeiten</Button>
            </div>
            {/* The same heading while the preview is made again, so focus stays on it when the preview arrives. */}
            {!preview ? <Pending>Vorschau wird erstellt …</Pending> : <>
                {takenOut}
                {reviewChange}
                {progress.states.listing === 'done' ? (
                    <ListedShare name={basics.displayName} version={basics.version} packageId={known.bundle?.packageId} />
                ) : <ShareSteps
                    person={person}
                    progress={progress}
                    pendingIntent={pending && (pendingIntent === 'bundle' || pendingIntent === 'status' || pendingIntent === 'catalog') ? pendingIntent : undefined}
                    busy={pending}
                    proposeBlocker={previewBlocker ?? setupBlocker ?? (beside.length ? BUSY_BLOCKER : undefined)}
                    proposeWaits={!previewBlocker && !setupBlocker && beside.length > 0}
                    catalogBlocker={previewBlocker ?? setupBlocker ?? (catalogUrl ? undefined : NO_CATALOGUE)}
                    canCheck={forgeReady}
                    bundleMrUrl={known.bundle?.mrUrl}
                    catalogMrUrl={known.catalog?.mrUrl}
                    removalMrUrl={known.bundle?.removal?.mrUrl}
                    version={basics.version}
                    suggested={wayOn}
                    declines={{ review: known.bundle?.declined, listing: known.catalog?.state === 'declined' ? known.catalog.declined : undefined }}
                    removalDeclined={removalDeclineShown(known.bundle, known.catalog)}
                    onPropose={() => run('bundle')}
                    onCheck={() => run('status')}
                    onCatalog={() => run('catalog')}
                />}
                {result && <Notice tone={resultTone(result.status)} live action={answerAction(result)}>
                    <p className="whitespace-pre-wrap">{result.detail}</p>
                </Notice>}
                <section className="rounded-xl border bg-card p-5">
                    <h3 className="text-lg font-semibold">{basics.displayName}</h3><p className="mt-2 whitespace-pre-wrap text-sm">{basics.description}</p>
                    <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">{([['Herausgeber', basics.maintainer], ['Lizenz', basics.license], ['Schlagworte', basics.keywords], ['Version', basics.version],
                        ['Adresse im Katalog', addressHref], ['Fachgebiet', basics.domain]] as const).map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="break-words">{value || 'Keine Angabe'}</dd></div>)}
                        {whatChanged && <div className="sm:col-span-2"><dt className="text-muted-foreground">Was hast du geändert?</dt><dd className="whitespace-pre-wrap break-words">{basics.changeNote}</dd></div>}</dl>
                    <div className="mt-5"><MetadataReview metadata={metadata} /></div>
                </section>
                <Preview preview={preview} />
            </>}
        </>}
        {pending && step !== 3 && <Pending>Anfrage wird verarbeitet …</Pending>}
        {result && !refused && step !== 3 && <Notice tone={resultTone(result.status)} live action={answerAction(result)}>
            <p className="whitespace-pre-wrap">{result.detail}</p>
        </Notice>}
        {refused && <div className="flex flex-col gap-3">
            <Notice tone="error" live title={`Das Paket würde die Paketprüfung nicht bestehen (${refused.errors.length} Fehler)`}><NoticeList items={refused.errors} /></Notice>
            {!!refused.warnings.length && <Notice tone="warn" title="Hinweise zum Paket"><NoticeList items={refused.warnings} /></Notice>}
        </div>}
    </div>
}

function Preview({ preview }: { preview: NonNullable<ExportActionResult['preview']> }) {
    return (
        <div className="flex flex-col gap-4 rounded-xl border bg-card p-4 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-medium text-foreground">{preview.manifest.displayName}</span>
                <span className="rounded bg-status-label px-1.5 py-0.5 text-xs">v{preview.manifest.version}</span>
            </div>
            <Disclosure summary="Technische Angaben">
                <dl className="grid gap-1 text-xs text-muted-foreground">
                    <div><dt className="inline">Kennung im Katalog: </dt><dd className="inline break-all font-mono">{preview.manifest.id}</dd></div>
                    <div><dt className="inline">Ordner im Ablageort: </dt><dd className="inline break-all font-mono">{preview.packageDir}/</dd></div>
                    <div><dt className="inline">Zweig bei GitLab: </dt><dd className="inline break-all font-mono">{preview.branch}</dd></div>
                </dl>
            </Disclosure>

            <p className="text-sm">
                {preview.demo.streams
                    ? `Demo-Daten: ${preview.demo.streams === 1 ? 'ein Datenstrom' : `${preview.demo.streams} Datenströme`}. Eine Installation startet sie im Simulator für ihre eigenen Datenquellen.`
                    : 'Das Paket bringt keine Demo-Daten mit. Nach der Installation fließen erst Daten, wenn eine echte Quelle angebunden ist.'}
            </p>

            {preview.errors.length > 0 && (
                <Notice tone="error" title="Das Paket würde die Paketprüfung nicht bestehen"><NoticeList items={preview.errors} /></Notice>
            )}
            {preview.warnings.length > 0 && <Notice tone="warn" title="Hinweise zum Paket"><NoticeList items={preview.warnings} /></Notice>}

            <div className="overflow-x-auto">
                <table className="w-full min-w-[32rem] text-xs">
                    <thead className="border-b text-left uppercase tracking-wide text-muted-foreground">
                        <tr>
                            <th className="px-2 py-1 font-medium">Datei</th>
                            <th className="px-2 py-1 text-right font-medium">Bytes</th>
                        </tr>
                    </thead>
                    <tbody>
                        {preview.files.map((file) => (
                            <tr key={file.path} className="border-b last:border-0">
                                <td className="break-all px-2 py-1 font-mono text-foreground">{file.path}</td>
                                <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">{file.bytes}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <div className="overflow-x-auto">
                <table className="w-full min-w-[40rem] text-xs">
                    <thead className="border-b text-left uppercase tracking-wide text-muted-foreground">
                        <tr>
                            <th className="px-2 py-1 font-medium">Datenstruktur</th>
                            <th className="px-2 py-1 font-medium">Kennung im Paket</th>
                            <th className="px-2 py-1 font-medium">Herkunft</th>
                        </tr>
                    </thead>
                    <tbody>
                        {preview.identities.map((identity) => (
                            <tr key={identity.from} className="border-b last:border-0">
                                <td className="px-2 py-1 text-foreground">{identity.title}</td>
                                <td className="break-all px-2 py-1 font-mono text-muted-foreground">{identity.to}</td>
                                <td className="px-2 py-1 text-muted-foreground">
                                    {identity.kept ? 'aus dem Katalog, unverändert' : 'neu vergeben'}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <List
                title="Entfernte Zugangsdaten"
                items={
                    preview.stripped.length
                        ? [...new Set(preview.stripped.map((s) => `${s.file}: ${s.field} (${s.reason})`))]
                        : ['keine - das Paket enthielt keine Zugangsdaten']
                }
            />
            <List
                title="Wird bei der Installation abgefragt"
                items={
                    preview.parameters.length
                        ? preview.parameters.map((p) => `${p.file}: ${p.fields.join(', ')}`)
                        : ['keine']
                }
            />
        </div>
    )
}

function List({ title, items }: { title: string; items: string[] }) {
    return (
        <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
            <ul className="mt-1 list-disc pl-5 text-xs text-muted-foreground">
                {items.map((item) => (
                    <li key={item} className="break-all">
                        {item}
                    </li>
                ))}
            </ul>
        </div>
    )
}

function MetadataReview({ metadata }: { metadata: MetadataDraft }) {
    return <dl className="grid gap-4 text-sm sm:grid-cols-2">
        {!!metadata.themes.length && <div className="sm:col-span-2"><dt className="text-muted-foreground">Themengebiete</dt><dd>{metadata.themes.map((theme) => THEME_LABELS[theme as Theme]).join(', ')}</dd></div>}
        {METADATA_GROUPS.flatMap((group) => group.fields).filter((field) => metadata.fields[field.path]?.trim()).map((field) =>
            <div key={field.path}><dt className="text-muted-foreground">{field.label}</dt><dd className="whitespace-pre-wrap break-words">{field.options?.[metadata.fields[field.path]] ?? metadata.fields[field.path]}</dd></div>)}
        {metadata.media.map((item, index) => <div key={index} className="sm:col-span-2"><dt className="text-muted-foreground">Bild {index + 1}</dt><dd className="break-all">{item.src}</dd><dd>{item.alt}</dd>{item.caption && <dd className="text-muted-foreground">{item.caption}</dd>}</div>)}
    </dl>
}
