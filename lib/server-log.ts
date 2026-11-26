/**
 * One line per failed call to another service, so a failure shows in the server's log and not only
 * in the sentence the person reads. Method, address and outcome only: never a token or a body.
 */
export function logFailedCall(service: string, method: string, target: string, outcome: string, startedAt: number): void {
    console.warn(`[${service}] ${method} ${target} → ${outcome} (${Date.now() - startedAt} ms)`)
}

/** The status of a refusal; HTTP/2 answers carry no status text. */
export function statusOf(response: Response): string {
    return response.statusText ? `${response.status} ${response.statusText}` : String(response.status)
}

/** A thrown fetch error with its cause, which names what actually failed (`connect ECONNREFUSED …`). */
export function messageOf(error: unknown): string {
    if (!(error instanceof Error)) return String(error)
    return error.cause instanceof Error ? `${error.message} (${error.cause.message})` : error.message
}
