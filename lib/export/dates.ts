/** An ISO time as milliseconds; undefined where there is none or it does not parse. */
export function timeOf(iso: string | null | undefined): number | undefined {
    const time = iso ? Date.parse(iso) : NaN
    return Number.isNaN(time) ? undefined : time
}

/** Day and month in Berlin, as the share pages write a date. */
export const DAY = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Berlin' })
