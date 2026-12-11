'use client'

import { Fragment, useState, type ReactNode } from 'react'
import { Circle, CircleCheck, CircleDot, TriangleAlert, type LucideIcon } from 'lucide-react'

import { Eyebrow, Panel } from '@/components/ui/layout'
import { missingOf, partState, partWords, type PartState, type SteckbriefPart } from '@/lib/export/steckbrief-progress'
import { cn } from '@/lib/utils'

// Green means "filled in", as in a success notice: icon, border and tint, always with a word. Empty is never a problem.

const FADE = 'transition-colors duration-300 motion-reduce:transition-none'

const MARKS: Record<PartState, { icon: LucideIcon; colour: string }> = {
    wrong: { icon: TriangleAlert, colour: 'text-amber-600 dark:text-warn' },
    full: { icon: CircleCheck, colour: 'text-success' },
    some: { icon: CircleDot, colour: 'text-success' },
    empty: { icon: Circle, colour: 'text-muted-foreground/50' },
}

const GROUPS: { group: SteckbriefPart['group']; title: string }[] = [
    { group: 'required', title: 'Pflicht' },
    { group: 'voluntary', title: 'Freiwillig' },
    { group: 'prefilled', title: 'Schon ausgefüllt' },
]

/** To a field, or to a card's first field. */
function goTo(id: string) {
    const target = document.getElementById(id)
    const field = target?.matches('input, textarea') ? target : target?.querySelector<HTMLElement>('input, textarea, button')
    field?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: target === field ? 'center' : 'start' })
}

/** The form with the list of its parts beside it, which stays in view and fills up. */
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
    const missing = missingOf(parts)
    const status = (
        <div className="flex flex-col items-start gap-2">
            <p role="status">
                {missing.length === 0 ? (
                    <span className="flex items-center gap-1.5">
                        <CircleCheck aria-hidden className="size-3.5 shrink-0 text-success" />
                        Alle Pflichtangaben sind da.
                    </span>
                ) : (
                    <>
                        Es fehlen noch:{' '}
                        {missing.map(({ id, label }, index) => (
                            <Fragment key={id}>
                                {index > 0 && ', '}
                                <button type="button" onClick={() => goTo(id)} className="font-medium text-primary underline-offset-2 hover:underline">
                                    {label}
                                </button>
                            </Fragment>
                        ))}
                    </>
                )}
            </p>
            {missing.length === 0 && action && <div className="hidden lg:block">{action}</div>}
        </div>
    )
    return (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
            <nav aria-label="Teile des Steckbriefs" className="sticky top-2 z-10">
                <Panel className="gap-2 p-4 lg:gap-3 lg:p-5" footer={status}>
                    {/* On a narrow screen only a thin bar, so the form keeps its room. */}
                    <div aria-hidden className="flex gap-1 lg:hidden">
                        {parts.map((part) => {
                            const state = partState(part)
                            return <span key={part.id} className={cn('h-1.5 flex-1 rounded-full', FADE, state === 'full' ? 'bg-success' : state === 'some' ? 'bg-success/40' : 'bg-muted')} />
                        })}
                    </div>
                    <div className="hidden flex-col gap-3 lg:flex">
                        {GROUPS.filter(({ group }) => parts.some((part) => part.group === group)).map(({ group, title }) => (
                            <div key={group} className="flex flex-col gap-1">
                                <Eyebrow>{title}</Eyebrow>
                                <ul>
                                    {parts.filter((part) => part.group === group).map((part) => <PartLine key={part.id} part={part} current={part.id === current} />)}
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

function PartLine({ part, current }: { part: SteckbriefPart; current: boolean }) {
    const state = partState(part)
    return (
        <li>
            <button
                type="button"
                aria-current={current || undefined}
                onClick={() => goTo(part.id)}
                className={cn('-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-muted', current ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground')}
            >
                <PartMark state={state} />
                <span className="min-w-0 flex-1">{part.title}</span>
                {state === 'some' && <span aria-hidden className="text-xs tabular-nums">{`${part.marks.filter((mark) => mark.filled).length}/${part.marks.length}`}</span>}
                <span className="sr-only">{`, ${partWords(part)}`}</span>
            </button>
        </li>
    )
}

/** One part of the form, headed like its line in the list; its frame turns green once it is complete. */
export function PartPanel({ part, titleAs, children }: { part: SteckbriefPart; titleAs?: 'h2' | 'h3'; children: ReactNode }) {
    const state = partState(part)
    return (
        <Panel
            id={part.id}
            title={part.title}
            titleAs={titleAs}
            icon={<PartMark state={state} />}
            className={cn('scroll-mt-24 lg:scroll-mt-2', FADE, state === 'full' && 'border-success/40 bg-success/5 dark:bg-success/10')}
        >
            <div className="grid gap-x-4 gap-y-3 md:grid-cols-2">{children}</div>
        </Panel>
    )
}

function PartMark({ state }: { state: PartState }) {
    const { icon: Icon, colour } = MARKS[state]
    return <Icon aria-hidden className={cn('size-4 shrink-0', FADE, colour)} />
}
