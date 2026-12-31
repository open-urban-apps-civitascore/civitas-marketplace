'use client'

import { Fragment, useState } from 'react'
import { CircleCheck, CirclePlay, Database, Layers, LayoutDashboard, MapIcon, Radio, SlidersHorizontal, Sparkles } from 'lucide-react'

import { SupersetMark } from '@/components/icons/superset-mark'
import { Button, ExternalAnchor } from '@/components/ui/button'
import { Flow, FlowGroup, FlowHeading, FlowItem, FlowNote } from '@/components/ui/flow'
import { InlineNotice } from '@/components/ui/notice'
import { StatusPill } from '@/components/ui/status-pill'
import { adjustDemoInSimulator, type DemoInventory, type InventoryArtifact } from '@/lib/export-actions'
import type { DashboardChoice } from '@/lib/export/dashboards'
import { chosenDemo, offeredDemo } from '@/lib/export/demo-choice'
import type { DemoSource } from '@/lib/export/simulations'
import type { ExportSource } from '@/lib/export/sources'
import { newSimulationUiHref, simulationEditUiHref } from '@/lib/simulator/ui-links'
import { ARTIFACT_KINDS, byKind, partsCount } from '@/lib/ui/artifact-kinds'
import { datasetStatusLabel } from '@/lib/ui/dataset-status'

const UNNAMED_NOTE = 'Im Portal ohne eigenen Namen - so steht der Name auch im Paket. Vor dem Teilen im Portal umbenennen.'

/**
 * What goes into the package, shown the way the installed view shows what an
 * installation made (Ewa, 2026-10-13): one card per system, joined in the
 * order the data flows. Demo data comes first, because that is where the data
 * starts.
 *
 * The tiles stay neutral until the flow cards' colours are aligned with the
 * design system; a green "Plattform" tile next to a green "Freigegeben" would
 * make one green read as the other.
 */
export function PackageContents({
    source,
    artifacts,
    demo,
    demoExcluded,
    demoWanted,
    onToggleDemo,
    onWantDemo,
    onReloadDemo,
    dashboards = [],
    dashboardExcluded,
    onToggleDashboard,
}: {
    source: ExportSource
    artifacts: InventoryArtifact[]
    demo?: DemoInventory
    demoExcluded: ReadonlySet<string>
    /** Drafts the person asked for. */
    demoWanted: ReadonlySet<string>
    onToggleDemo: (streamId: string) => void
    onWantDemo: (id: string) => void
    onReloadDemo: () => void
    /** The dataset's dashboards; the platform exports the ticked ones when the package is built. */
    dashboards?: DashboardChoice[]
    dashboardExcluded?: ReadonlySet<string>
    onToggleDashboard?: (dashboardId: string) => void
}) {
    const adjust = useAdjustInSimulator(source.id, onReloadDemo)
    const platform = artifacts.filter((item) => item.group !== 'map')
    const map = artifacts.filter((item) => item.group === 'map')
    // The API standards say what kind of map service comes along ("OWS"); the rows name them again.
    const standards = [...new Set(map.flatMap((item) => (item.standard ? [item.standard] : [])))]

    return (
        <Flow>
            {demo && <DemoGroup key="demo" demo={demo} excluded={demoExcluded} wanted={demoWanted} onToggle={onToggleDemo} onWant={onWantDemo} onReload={onReloadDemo} adjust={adjust} />}
            <FlowGroup
                key="platform"
                icon={Layers}
                tone="neutral"
                title="Plattform"
                subtitle="CIVITAS/CORE"
                meta={platform.length ? partsCount(platform.length) : undefined}
            >
                <FlowItem
                    icon={<Database className="size-4" />}
                    kind="Datensatz"
                    name={source.name}
                    badge={
                        source.status ? (
                            source.status === 'AVAILABLE' ? (
                                <StatusPill tone="success" icon={CircleCheck}>
                                    {datasetStatusLabel(source.status)}
                                </StatusPill>
                            ) : (
                                <StatusPill tone="muted">{datasetStatusLabel(source.status)}</StatusPill>
                            )
                        ) : undefined
                    }
                />
                {/* Grouped by kind, so "which ones, and how many" reads at a glance. */}
                {byKind(platform).map(({ type, items }) => (
                    <Fragment key={type}>
                        <FlowHeading>{items.length === 1 ? ARTIFACT_KINDS[type].one : `${ARTIFACT_KINDS[type].many} (${items.length})`}</FlowHeading>
                        {items.map((item, index) => (
                            <ArtifactRow key={`${type}:${item.name}:${index}`} item={item} kindShown={false} />
                        ))}
                    </Fragment>
                ))}
            </FlowGroup>
            {map.length > 0 && (
                <FlowGroup key="map" icon={MapIcon} tone="neutral" title="Karte" subtitle={standards.length ? `API: ${standards.join(', ')}` : undefined}>
                    {/* Not grouped: a layer sits under its API, which a grouping by kind would tear apart. */}
                    {map.map((item, index) => (
                        <ArtifactRow key={`map:${item.type}:${item.name}:${index}`} item={item} kindShown />
                    ))}
                </FlowGroup>
            )}
            {dashboards.length > 0 && (
                <FlowGroup
                    key="dashboards"
                    icon={LayoutDashboard}
                    tone="neutral"
                    title="Dashboards"
                    subtitle="Superset, die Plattform exportiert sie"
                >
                    {dashboards.map((dashboard) => (
                        <FlowItem
                            key={dashboard.id}
                            control={
                                <input
                                    type="checkbox"
                                    className="size-4 shrink-0 accent-primary"
                                    checked={dashboard.inSuperset && !dashboardExcluded?.has(dashboard.id)}
                                    disabled={!dashboard.inSuperset || !onToggleDashboard}
                                    onChange={() => onToggleDashboard?.(dashboard.id)}
                                />
                            }
                            icon={<SupersetMark className="w-5" />}
                            name={dashboard.title}
                            note={
                                dashboard.inSuperset
                                    ? 'Charts und Layout, ohne Verbindungsdaten der Instanz.'
                                    : 'Noch nicht in Superset angelegt. Teilbar, sobald der Datensatz freigegeben ist.'
                            }
                        />
                    ))}
                </FlowGroup>
            )}
        </Flow>
    )
}

/**
 * One artifact, named as the package will name it. A name the platform did
 * not have is shown as it ships, with a note, rather than hidden: the other
 * municipality will see exactly this name. `kindShown` is off under a heading
 * that already names the kind.
 */
function ArtifactRow({ item, kindShown }: { item: InventoryArtifact; kindShown: boolean }) {
    const { one, icon: Icon } = ARTIFACT_KINDS[item.type]
    const note = [item.detail, item.unnamed ? UNNAMED_NOTE : undefined].filter(Boolean).join(' · ')
    return (
        <FlowItem
            icon={<Icon className="size-4" />}
            // An API's kind carries its standard, e.g. "API (OWS)".
            kind={kindShown ? (item.type === 'api' ? item.kind : one) : undefined}
            name={item.name}
            note={note || undefined}
            depth={item.depth}
        />
    )
}

/** „Im Simulator anpassen“ on a drafted source: which one is being put there, and what came of it. */
export interface DemoAdjust {
    onAdjust: (sourceId: string) => void
    pending?: string
    notice?: { sourceId: string; message: string; href?: string }
}

/** Puts the draft into the simulator and opens it there; on success the box reads its streams anew. */
function useAdjustInSimulator(datasetId: string, onReload: () => void): DemoAdjust {
    const [pending, setPending] = useState<string>()
    const [notice, setNotice] = useState<DemoAdjust['notice']>()
    const onAdjust = (sourceId: string) => {
        // Opened in the click: a window opened after the answer would be blocked.
        const tab = window.open('', '_blank')
        if (tab) {
            tab.opener = null
            if (tab.document.body) tab.document.body.textContent = 'Demo-Daten werden im Simulator angelegt …'
        }
        setPending(sourceId)
        setNotice(undefined)
        adjustDemoInSimulator(datasetId, sourceId)
            .then((answer) => {
                if ('error' in answer) {
                    tab?.close()
                    setNotice({ sourceId, message: answer.error })
                } else if (tab) {
                    tab.location.href = answer.href
                    onReload()
                } else {
                    setNotice({ sourceId, message: 'Im Simulator angelegt - dein Browser hat das neue Fenster blockiert.', href: answer.href })
                }
            })
            .catch(() => {
                tab?.close()
                setNotice({ sourceId, message: 'Die Anfrage an den Server ist fehlgeschlagen.' })
            })
            .finally(() => setPending(undefined))
    }
    return { onAdjust, pending, notice }
}

/** The demo data of a further dataset in the package, chosen the same way as the first dataset's. */
export function MoreDatasetDemo({
    source,
    demo,
    excluded,
    wanted,
    onToggle,
    onWant,
    onReload,
}: {
    source: ExportSource
    demo: DemoInventory
    excluded: ReadonlySet<string>
    wanted: ReadonlySet<string>
    onToggle: (streamId: string) => void
    onWant: (id: string) => void
    onReload: () => void
}) {
    const adjust = useAdjustInSimulator(source.id, onReload)
    return (
        <Flow>
            <DemoGroup demo={demo} excluded={excluded} wanted={wanted} onToggle={onToggle} onWant={onWant} onReload={onReload} adjust={adjust} />
        </Flow>
    )
}

/** Optional demo data: the simulator's streams that feed the dataset's sources, or drafts made on request. */
export function DemoGroup({
    demo,
    excluded,
    wanted,
    onToggle,
    onWant,
    onReload,
    adjust,
}: {
    demo: DemoInventory
    excluded: ReadonlySet<string>
    wanted: ReadonlySet<string>
    onToggle: (streamId: string) => void
    onWant?: (id: string) => void
    onReload: () => void
    adjust: DemoAdjust
}) {
    const ids = offeredDemo(demo.sources, wanted)
    const chosen = chosenDemo(demo.sources, excluded, wanted).length
    const usable = demo.sources.filter((source) => !source.problem)
    const drafted = usable.some((source) => source.generated && wanted.has(source.generated.id))
    const suggestible = usable.some((source) => source.generated && !wanted.has(source.generated.id))

    return (
        <FlowGroup
            icon={CirclePlay}
            tone="neutral"
            title="Demo-Daten"
            subtitle="Simulator - freiwillig"
            meta={ids.length > 0 ? `${chosen} von ${ids.length} ausgewählt` : undefined}
            footer={
                // Reading again helps only where the simulator or the portal may have changed.
                (demo.sources.length > 0 || demo.problem) && (
                    <div className="flex flex-col items-start gap-1 pb-1 text-xs leading-relaxed text-muted-foreground">
                        {ids.length > 0 && <p>Angehakte Demo-Daten kommen ins Paket. Eine Installation startet sie für ihre eigenen Datenquellen.</p>}
                        <p className="flex flex-wrap items-center gap-x-2">
                            Im Simulator oder im Portal etwas geändert?
                            <Button variant="ghost" className="text-xs" onClick={onReload}>
                                Neu laden
                            </Button>
                        </p>
                    </div>
                )
            }
        >
            {demo.problem && (
                <FlowNote>
                    <InlineNotice tone="neutral">
                        {demo.problem}
                        {drafted && ' Die erzeugten Demo-Daten kommen trotzdem ins Paket, nur ohne Vorschau.'}
                    </InlineNotice>
                </FlowNote>
            )}
            {suggestible && <FlowNote>Mit Demo-Daten können andere dein Paket sofort ausprobieren, ohne eigene Datenquelle.</FlowNote>}
            {demo.sources.length === 0 ? (
                !demo.problem && <FlowNote>Für diesen Datensatz kann der Simulator keine Demo-Daten erzeugen. Teilen geht trotzdem.</FlowNote>
            ) : (
                demo.sources.map((source) => (
                    <DemoSourceRows
                        key={source.id}
                        source={source}
                        simulatorUi={demo.problem ? undefined : demo.simulatorUi}
                        excluded={excluded}
                        wanted={wanted}
                        onToggle={onToggle}
                        onWant={onWant}
                        adjust={adjust}
                    />
                ))
            )}
        </FlowGroup>
    )
}

function DemoSourceRows({
    source,
    simulatorUi,
    excluded,
    wanted,
    onToggle,
    onWant,
    adjust,
}: {
    source: DemoSource
    simulatorUi?: string
    excluded: ReadonlySet<string>
    wanted: ReadonlySet<string>
    onToggle: (streamId: string) => void
    onWant?: (id: string) => void
    adjust: DemoAdjust
}) {
    const transport = source.transport === 'mqtt' ? 'MQTT' : 'SQL'
    // Without a Topic the package cannot say where its streams publish: shown, but not offered.
    const blocked = source.problem === 'no-topic'
    const draft = source.generated
    const generated = draft && wanted.has(draft.id) ? draft : undefined
    // The button gives way to the draft, so focus goes on to its tick box.
    const [justAsked, setJustAsked] = useState(false)
    const notice = adjust.notice?.sourceId === source.id ? adjust.notice : undefined
    const newStreamLink = simulatorUi && source.structureUrn && (
        <>
            {' '}
            <ExternalAnchor href={newSimulationUiHref(simulatorUi, source.structureUrn, source.id)}>Im Simulator anlegen</ExternalAnchor>
        </>
    )

    return (
        <>
            {blocked && (
                <FlowNote>
                    <InlineNotice tone="warn">
                        Keine Demo-Daten für „{source.name}“ möglich - diese Datenquelle hat im Portal noch kein Topic.
                        {source.portalHref && (
                            <>
                                {' '}
                                <ExternalAnchor href={source.portalHref}>Topic im Portal eintragen</ExternalAnchor>
                            </>
                        )}
                    </InlineNotice>
                </FlowNote>
            )}
            {source.streams.map((stream) => (
                <FlowItem
                    key={stream.id}
                    control={
                        <input
                            type="checkbox"
                            className="size-4 shrink-0 accent-primary"
                            checked={!blocked && !excluded.has(stream.id)}
                            disabled={blocked}
                            onChange={() => onToggle(stream.id)}
                        />
                    }
                    icon={<Radio className="size-4" />}
                    name={stream.label}
                    note={`für Datenquelle „${source.name}“ · ${transport}${stream.matchedBy === 'address' ? ' · über Topic oder Tabelle zugeordnet' : ''}`}
                />
            ))}
            {!blocked && source.streams.length > 0 && (!!source.sample?.length || simulatorUi) && (
                <FlowNote>
                    {!!source.sample?.length && (
                        <>
                            <p>So sehen die ersten Nachrichten von „{source.streams[0].label}“ aus:</p>
                            <SampleTable records={source.sample} />
                        </>
                    )}
                    {simulatorUi && (
                        <p className="mt-2">
                            Im Simulator bearbeiten:{' '}
                            {source.streams.map((stream, index) => (
                                <Fragment key={stream.id}>
                                    {index > 0 && ' · '}
                                    <ExternalAnchor href={simulationEditUiHref(simulatorUi, stream.id)}>{stream.label}</ExternalAnchor>
                                </Fragment>
                            ))}
                        </p>
                    )}
                </FlowNote>
            )}
            {draft && !generated && (
                <FlowNote>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <Button
                            icon={Sparkles}
                            onClick={() => {
                                setJustAsked(true)
                                onWant?.(draft.id)
                            }}
                        >
                            Demo-Daten vorschlagen
                        </Button>
                        <span>
                            Für „{source.name}“, aus der Datenstruktur.{simulatorUi && ' Danach kannst du sie im Simulator anpassen.'}
                        </span>
                    </div>
                </FlowNote>
            )}
            {generated && (
                <>
                    <FlowItem
                        control={
                            <input
                                type="checkbox"
                                className="size-4 shrink-0 accent-primary"
                                autoFocus={justAsked}
                                checked={!excluded.has(generated.id)}
                                onChange={() => onToggle(generated.id)}
                            />
                        }
                        icon={<Sparkles className="size-4" />}
                        name="Erzeugte Demo-Daten"
                        note={`für Datenquelle „${source.name}“ · ${transport} · ${generated.summary}`}
                    />
                    <FlowNote>
                        <p>Aus der Datenstruktur vorgeschlagen{source.sample?.length ? ' - so sehen die ersten Nachrichten aus:' : '.'}</p>
                        {!!source.sample?.length && <SampleTable records={source.sample} />}
                        {simulatorUi && !excluded.has(generated.id) && (
                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                                <Button
                                    icon={SlidersHorizontal}
                                    className="text-xs"
                                    pending={adjust.pending === source.id}
                                    disabled={adjust.pending !== undefined}
                                    onClick={() => adjust.onAdjust(source.id)}
                                >
                                    Im Simulator anpassen
                                </Button>
                                <span>Legt sie dort ausgeschaltet an. Was du dort änderst, kommt beim Einreichen ins Paket.</span>
                            </div>
                        )}
                        {notice && (
                            <div className="mt-2">
                                <InlineNotice tone={notice.href ? 'neutral' : 'warn'}>
                                    {notice.message}
                                    {notice.href && (
                                        <>
                                            {' '}
                                            <ExternalAnchor href={notice.href}>Im Simulator öffnen</ExternalAnchor>
                                        </>
                                    )}
                                </InlineNotice>
                            </div>
                        )}
                    </FlowNote>
                </>
            )}
            {source.notGenerated && (
                <FlowNote>
                    Für „{source.name}“ gibt es noch keine Demo-Daten, und erzeugen lassen sie sich nicht: {source.notGenerated}.{newStreamLink}
                </FlowNote>
            )}
            {!blocked && source.streams.length === 0 && !draft && !source.notGenerated && (
                <FlowNote>
                    Für „{source.name}“ gibt es noch keine Demo-Daten.{newStreamLink}
                </FlowNote>
            )}
        </>
    )
}

/** Nested fields as dotted columns, as the structure names them. */
function flatten(record: Record<string, unknown>, prefix = ''): [string, unknown][] {
    return Object.entries(record).flatMap(([key, value]): [string, unknown][] =>
        value && typeof value === 'object' && !Array.isArray(value) ? flatten(value as Record<string, unknown>, `${prefix}${key}.`) : [[`${prefix}${key}`, value]],
    )
}

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/

function cellText(value: unknown): string {
    if (typeof value === 'number') return value.toLocaleString('de-DE', { maximumFractionDigits: 2, useGrouping: false })
    if (typeof value === 'string' && ISO_TIME.test(value)) {
        const time = new Date(value)
        if (!Number.isNaN(time.getTime())) return time.toLocaleTimeString('de-DE')
    }
    if (typeof value === 'boolean') return value ? 'ja' : 'nein'
    return typeof value === 'string' ? value : JSON.stringify(value)
}

function SampleTable({ records }: { records: Record<string, unknown>[] }) {
    const rows = records.map((record) => new Map(flatten(record)))
    const columns = [...new Set(rows.flatMap((row) => [...row.keys()]))]
    return (
        <div className="mt-1.5 overflow-x-auto rounded-md border">
            <table className="w-full text-left text-xs">
                <thead className="border-b text-muted-foreground">
                    <tr>
                        {columns.map((column) => (
                            <th key={column} scope="col" className="whitespace-nowrap px-2 py-1 font-medium">
                                {column}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((row, index) => (
                        <tr key={index}>
                            {columns.map((column) => (
                                <td key={column} className="whitespace-nowrap px-2 py-1 tabular-nums text-foreground">
                                    {row.has(column) ? cellText(row.get(column)) : ''}
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    )
}
