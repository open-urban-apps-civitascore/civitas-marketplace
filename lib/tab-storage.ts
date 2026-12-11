/** The tab's own storage; absent where the browser blocks it. */
export function tabStorage(): Storage | undefined {
    try {
        return window.sessionStorage
    } catch {
        return undefined
    }
}
