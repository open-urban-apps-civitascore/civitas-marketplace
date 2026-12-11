/**
 * Demo data, one rule for every place that speaks of it: the package decides
 * whether there is any, the instance whether it can run. A package without it
 * is never offered it; one whose demo data cannot run here says why.
 */
export type DemoDataState = 'none' | 'no-simulator' | 'ready'

export function demoDataState(packageHasDemoData: boolean, simulatorConfigured: boolean): DemoDataState {
    if (!packageHasDemoData) return 'none'
    return simulatorConfigured ? 'ready' : 'no-simulator'
}

/** „1 Datenstrom“, „3 Datenströme“. */
export function streamCount(count: number): string {
    return `${count} ${count === 1 ? 'Datenstrom' : 'Datenströme'}`
}
