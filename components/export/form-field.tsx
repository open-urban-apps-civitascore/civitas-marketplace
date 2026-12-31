'use client'

import { createContext, Fragment, useContext, useState, type ReactNode } from 'react'

import { InlineNotice } from '@/components/ui/notice'
import { Select, type SelectOption } from '@/components/ui/select'
import type { FieldProblem } from '@/lib/export/field-checks'
import { asLink, isLink } from '@/lib/export/links'
import { cn } from '@/lib/utils'

export const inputClass =
    'w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 aria-invalid:border-amber-600 dark:aria-invalid:border-warn'

export interface FieldChecks {
    /** The message at each field that was left wrong; every one once the person wanted to go on. */
    shown: ReadonlyMap<string, string>
    /** What keeps the person from going on, as far as they can know of it. */
    open: FieldProblem[]
    /** The person wanted to go on and could not. */
    refused: boolean
    leave: (id: string) => void
    /** Whether nothing is wrong; otherwise shows every message and goes to the first field. */
    passes: () => boolean
}

const Checks = createContext<FieldChecks>({ shown: new Map(), open: [], refused: false, leave: () => {}, passes: () => true })
export const FieldChecksProvider = Checks.Provider
export const useChecks = () => useContext(Checks)

export function checksOf(problems: FieldProblem[], left: ReadonlySet<string>, refused: boolean): Pick<FieldChecks, 'shown' | 'open'> {
    const told = problems.filter(({ id }) => refused || left.has(id))
    return { shown: new Map(told.map(({ id, text }) => [id, text])), open: problems.filter((problem) => problem.missing || told.includes(problem)) }
}

export function useFieldChecks(problems: FieldProblem[]): FieldChecks {
    const [left, setLeft] = useState<ReadonlySet<string>>(() => new Set())
    const [refused, setRefused] = useState(false)
    return {
        ...checksOf(problems, left, refused),
        refused: refused && problems.length > 0,
        // Late enough for the click that left the field: a message appearing under the pointer would make it miss.
        leave: (id) => window.setTimeout(() => setLeft((before) => new Set([...before, id])), 200),
        passes: () => {
            if (!problems.length) return true
            setRefused(true)
            window.setTimeout(() => goTo(problems[0].id))
            return false
        },
    }
}

/** To a field, or to a card's first field. */
export function goTo(id: string) {
    const target = document.getElementById(id)
    const field = target?.matches('input, textarea, button') ? target : target?.querySelector<HTMLElement>('input, textarea, button')
    field?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: target === field ? 'center' : 'start' })
}

/** „2 Angaben fehlen noch“, each one a way to its field. */
export function OpenFields({ open }: { open: FieldProblem[] }) {
    return (
        <>
            {open.length === 1 ? 'Eine Angabe fehlt noch' : `${open.length} Angaben fehlen noch`}:{' '}
            {open.map(({ id, label }, index) => (
                <Fragment key={id}>
                    {index > 0 && ', '}
                    <button type="button" onClick={() => goTo(id)} className="font-medium text-primary underline-offset-2 hover:underline">
                        {label}
                    </button>
                </Fragment>
            ))}
        </>
    )
}

/** The message under a field; the field names it in `aria-describedby`. */
export function ProblemText({ id }: { id: string }) {
    const problem = useChecks().shown.get(id)
    return problem ? <InlineNotice tone="warn" id={`${id}-fehler`}>{problem}</InlineNotice> : null
}

/** One text field: its name, what it needs, and what is wrong with it once the person has left it. */
export function TextField({
    id,
    label,
    value,
    onChange,
    hint,
    describedBy,
    type = 'text',
    rows,
    required,
    maxLength,
    wide,
}: {
    id: string
    label: string
    value: string
    onChange: (value: string) => void
    hint?: ReactNode
    /** Ids of texts above the field. */
    describedBy?: string
    type?: 'text' | 'email' | 'url'
    /** Several lines instead of one. */
    rows?: number
    required?: boolean
    maxLength?: number
    wide?: boolean
}) {
    const { shown, leave } = useChecks()
    const wrong = shown.has(id)
    const field = {
        id,
        value,
        required,
        maxLength,
        className: inputClass,
        'aria-invalid': wrong || undefined,
        'aria-describedby': [describedBy, wrong && `${id}-fehler`, hint && `${id}-hinweis`].filter(Boolean).join(' ') || undefined,
        onChange: (event: { target: { value: string } }) => onChange(event.target.value),
        onBlur: () => {
            // The person sees the whole link, as the catalogue will have it.
            if (type === 'url' && isLink(value) && asLink(value) !== value) onChange(asLink(value))
            leave(id)
        },
    }
    return (
        <div className={cn('flex flex-col gap-1 text-sm', wide && 'md:col-span-2')}>
            <label htmlFor={id}>
                {label}
                {required && ' *'}
            </label>
            {rows ? <textarea rows={rows} {...field} /> : <input type={type} {...field} />}
            <ProblemText id={id} />
            {hint && <span id={`${id}-hinweis`} className="text-xs text-muted-foreground">{hint}</span>}
        </div>
    )
}

/** A choice from a fixed list, with the same name, hint and message as a text field. */
export function SelectField({
    id,
    label,
    value,
    onChange,
    options,
    hint,
    required,
}: {
    id: string
    label: string
    value: string
    onChange: (value: string) => void
    options: SelectOption[]
    hint?: ReactNode
    required?: boolean
}) {
    const wrong = useChecks().shown.has(id)
    return (
        <div className="flex flex-col gap-1 text-sm">
            <label htmlFor={id}>
                {label}
                {required && ' *'}
            </label>
            <Select id={id} value={value} onValueChange={onChange} options={options} placeholder="Bitte wählen"
                aria-invalid={wrong || undefined}
                aria-describedby={[wrong && `${id}-fehler`, hint && `${id}-hinweis`].filter(Boolean).join(' ') || undefined} />
            <ProblemText id={id} />
            {hint && <span id={`${id}-hinweis`} className="text-xs text-muted-foreground">{hint}</span>}
        </div>
    )
}
