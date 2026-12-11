import type { DemoSource } from '@/lib/export/simulations'

/** Streams go along unless unticked; a draft only once the person asked for it. */
export function chosenDemo(sources: readonly DemoSource[], excluded: ReadonlySet<string>, wanted: ReadonlySet<string>): string[] {
    return offeredDemo(sources, wanted).filter((id) => !excluded.has(id))
}

export function offeredDemo(sources: readonly DemoSource[], wanted: ReadonlySet<string>): string[] {
    return sources
        .filter((source) => !source.problem)
        .flatMap((source) => [...source.streams.map((stream) => stream.id), ...(source.generated && wanted.has(source.generated.id) ? [source.generated.id] : [])])
}
