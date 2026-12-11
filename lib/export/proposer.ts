// No imports: the browser shows the line too.

const UNKNOWN_PROPOSER = 'unbekannt'

/** Never the e-mail address: it would be published in a public merge request. */
export function proposerName(user: { name?: string | null } | undefined): string {
    return user?.name?.trim() || UNKNOWN_PROPOSER
}

/** Which name the public proposal carries: the login's display name. */
export function proposerLine(person: string | undefined): string {
    const name = person?.trim()
    return name && name !== UNKNOWN_PROPOSER
        ? `Im öffentlichen Vorschlag bei GitLab steht dein Name aus der Anmeldung: „${name}“.`
        : `Im öffentlichen Vorschlag bei GitLab steht „${UNKNOWN_PROPOSER}“ - in deiner Anmeldung ist kein Name hinterlegt.`
}
