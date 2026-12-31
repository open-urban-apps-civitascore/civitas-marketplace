import type { ReactNode } from 'react'
import { ArrowDown, ArrowRight, type LucideIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

/**
 * Steps that lead to each other, as icons joined by arrows. No boxes, so
 * nothing looks like a button. `row` lies side by side from `sm` up.
 */
export function Chain({
    direction = 'column',
    steps,
}: {
    direction?: 'row' | 'column'
    steps: { key: string; icon: LucideIcon; content: ReactNode }[]
}) {
    const row = direction === 'row'
    return (
        <ol className={cn('flex flex-col', row && 'sm:grid sm:auto-cols-fr sm:grid-flow-col')}>
            {steps.map(({ key, icon: Icon, content }, index) => {
                const last = index === steps.length - 1
                return (
                    <li key={key} className={cn('flex gap-4', row && 'sm:flex-col sm:gap-3')}>
                        <div aria-hidden className={cn('flex flex-col items-center', row && 'sm:flex-row')}>
                            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                                <Icon className="size-5" />
                            </span>
                            {last ? null : (
                                <span className={cn('flex min-h-6 flex-1 flex-col items-center py-1 text-muted-foreground/60', row && 'sm:min-h-0 sm:flex-row sm:px-2 sm:py-0')}>
                                    <span className={cn('w-px flex-1 bg-border', row && 'sm:h-px sm:w-auto')} />
                                    <ArrowDown className={cn('size-4 shrink-0', row && 'sm:hidden')} />
                                    {row ? <ArrowRight className="hidden size-4 shrink-0 sm:block" /> : null}
                                </span>
                            )}
                        </div>
                        <div className={cn('min-w-0 flex-1', !last && 'pb-6', row && 'sm:pb-0 sm:pr-4')}>{content}</div>
                    </li>
                )
            })}
        </ol>
    )
}
