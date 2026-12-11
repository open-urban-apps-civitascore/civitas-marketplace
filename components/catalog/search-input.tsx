import type { InputHTMLAttributes } from 'react'
import { Search } from 'lucide-react'

import { cn } from '@/lib/utils'

/** The search field of the catalogue and the front page. `className` sizes the field's frame. */
export function SearchInput({ className, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
    return (
        <span className={cn('relative block min-w-0', className)}>
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
                {...props}
                type="search"
                className="h-10 w-full rounded-lg border bg-card pl-9 pr-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
        </span>
    )
}
