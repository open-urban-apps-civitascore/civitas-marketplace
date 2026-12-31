/** What people type as a link, made into one: „https://“ is added for them. */
export function asLink(text: string): string {
    const typed = text.trim()
    if (!typed || /^https:\/\//i.test(typed)) return typed
    if (/^http:\/\//i.test(typed)) return `https${typed.slice(4)}`
    // „mailto:“ and the like stay as typed, so the check can refuse them.
    return /^[a-z][a-z0-9+-]*:/i.test(typed) ? typed : `https://${typed}`
}

/** Whether `asLink` makes a web address of it. */
export function isLink(text: string): boolean {
    const link = asLink(text)
    if (!/^https:\/\//i.test(link) || /\s/.test(link) || !URL.canParse(link)) return false
    const { hostname, username } = new URL(link)
    return !username && /\.[a-z][a-z0-9-]+$/i.test(hostname)
}

export const LINK_PROBLEM = 'Das ist kein Link. Zum Beispiel: www.musterhausen.de/baeder'
