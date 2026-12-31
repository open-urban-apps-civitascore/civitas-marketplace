'use client'

import { useState, type ReactNode } from 'react'
import { CircleCheck, TriangleAlert } from 'lucide-react'

import { goTo, OpenFields, useChecks } from '@/components/export/form-field'
import { Panel } from '@/components/ui/layout'
import { partState, partWords, type PartState, type SteckbriefPart } from '@/lib/export/steckbrief-progress'
import { cn } from '@/lib/utils'

// Green means "filled in", as in a success notice. An empty part has no mark: a circle reads as something to tick.

const FADE = 'transition-colors duration-300 motion-reduce:transition-none'

const GROUPS: { group: SteckbriefPart['group']; title: string }[] = [
    { group: 'required', title: 'Pflicht' },
    { group: 'voluntary', title: 'Freiwillig' },
    { group: 'prefilled', title: 'Schon ausgefüllt' },
]

/** The form with the list of its parts beside it, which stays in view and fills up. Two text sizes only: the parts, and everything quiet. */
export function SteckbriefLayout({
    parts,
    action,
    children,
}: {
    parts: SteckbriefPart[]
    /** The way on, shown once nothing required is missing: the form is long. */
    action?: ReactNode
    children: ReactNode
}) {
    const [current, setCurrent] = useState<string>()
    const { open, shown } = useChecks()
    const wrong = new Set(shown.keys())
    const status = (
        <div className="flex flex-col items-start gap-2">
            <p role="status">
                {open.length === 0 ? (
                    <span className="flex items-center gap-1.5">
                        <CircleCheck aria-hidden className="size-3.5 shrink-0 text-success" />
                        Alle Pflichtangaben sind da.
                    </span>
                ) : (
                    <OpenFields open={open} />
                )}
            </p>
            {open.length === 0 && action && <div className="hidden lg:block">{action}</div>}
        </div>
    )
    return (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
            <nav aria-label="Teile des Steckbriefs" className="sticky top-2 z-10">
                <Panel className="gap-2 p-4 lg:gap-3 lg:p-5" footer={status}>
                    {/* On a narrow screen only a thin bar, so the form keeps its room. */}
                    <div aria-hidden className="flex gap-1 lg:hidden">
                        {parts.map((part) => {
                            const state = partState(part, wrong)
                            return <span key={part.id} className={cn('h-1.5 flex-1 rounded-full', FADE, state === 'wrong' ? 'bg-amber-600 dark:bg-warn' : state === 'full' ? 'bg-success' : state === 'some' ? 'bg-success/40' : 'bg-muted')} />
                        })}
                    </div>
                    <div className="hidden flex-col gap-3 lg:flex">
                        {GROUPS.filter(({ group }) => parts.some((part) => part.group === group)).map(({ group, title }) => (
                            <div key={group} className="flex flex-col gap-1">
                                <p className="text-xs text-muted-foreground">{title}</p>
                                <ul>
                                    {parts.filter((part) => part.group === group).map((part) => <PartLine key={part.id} part={part} state={partState(part, wrong)} current={part.id === current} />)}
                                </ul>
                            </div>
                        ))}
                    </div>
                </Panel>
            </nav>
            <div className="flex min-w-0 flex-col gap-4" onFocus={(event) => setCurrent(event.target.closest('section[id]')?.id)}>
                {children}
            </div>
        </div>
    )
}

function PartLine({ part, state, current }: { part: SteckbriefPart; state: PartState; current: boolean }) {
    return (
        <li>
            <button
                type="button"
                aria-current={current || undefined}
                onClick={() => goTo(part.id)}
                className={cn('-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-muted', current ? 'bg-muted text-foreground' : 'text-muted-foreground')}
            >
                <span className="min-w-0 flex-1">{part.title}</span>
                {state === 'some' && <span aria-hidden className="text-xs tabular-nums">{`${part.marks.filter((mark) => mark.filled).length}/${part.marks.length}`}</span>}
                <PartMark part={part} state={state} />
                <span className="sr-only">{`, ${partWords(part, state)}`}</span>
            </button>
        </li>
    )
}

/** One part of the form, headed like its line in the list; its frame turns green once it is complete. */
export function PartPanel({ part, titleAs, children }: { part: SteckbriefPart; titleAs?: 'h2' | 'h3'; children: ReactNode }) {
    const { shown } = useChecks()
    const state = partState(part, new Set(shown.keys()))
    return (
        <Panel
            id={part.id}
            title={part.title}
            titleAs={titleAs}
            aside={
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    {partWords(part, state)}
                    <PartMark part={part} state={state} />
                </span>
            }
            className={cn('scroll-mt-24 lg:scroll-mt-2', FADE, state === 'full' && 'border-success/40 bg-success/5 dark:bg-success/10')}
        >
            <div className="grid gap-x-4 gap-y-3 md:grid-cols-2">{children}</div>
        </Panel>
    )
}

/** In a voluntary part anything filled in is a gain; a required one earns its tick when complete. */
function PartMark({ part, state }: { part: SteckbriefPart; state: PartState }) {
    if (state === 'wrong') return <TriangleAlert aria-hidden className="size-4 shrink-0 text-amber-600 dark:text-warn" />
    if (state === 'full' || (state === 'some' && part.group === 'voluntary')) return <CircleCheck aria-hidden className="size-4 shrink-0 text-success" />
    return null
}
