import { createHash } from 'node:crypto'

import { compactName } from '@/lib/export/names'

const DISAMBIGUATOR_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'
const DISAMBIGUATOR_LENGTH = 10

/** Must stay identical to Model Forge's `UrnParser.deriveDisambiguator`. */
export function deriveDisambiguator(key: string): string {
    const hash = createHash('sha256').update(key, 'utf8').digest()
    let out = ''
    for (let i = 0; i < DISAMBIGUATOR_LENGTH; i++) {
        out += DISAMBIGUATOR_ALPHABET[hash[i] % DISAMBIGUATOR_ALPHABET.length]
    }
    return out
}

export interface CoreUrn {
    scope: string
    owner: string
    type: string
    domain: string
    name: string
    disambiguator: string
    version?: string
}

/** Undefined for anything else, which is no error: connector documents may carry non-URN references. */
export function parseCoreUrn(value: unknown): CoreUrn | undefined {
    if (typeof value !== 'string') return undefined
    const parts = value.split(':')
    if (parts.length < 8 || parts.length > 9 || parts[0] !== 'urn' || parts[1] !== 'core') {
        return undefined
    }
    const [, , scope, owner, type, domain, name, disambiguator, version] = parts
    if (!scope || !owner || !type || !domain || !name || !disambiguator) return undefined
    return { scope, owner, type, domain, name, disambiguator, version }
}

export function isCoreUrn(value: unknown): value is string {
    return parseCoreUrn(value) !== undefined
}

/**
 * The URN without its version. A platform-minted URN carries no disambiguator,
 * `urn:core:platform:<owner>:<type>:<domain>:<id>:<version>`, so its last
 * segment is the version even where the parser reads it as a disambiguator.
 * A reference may name the newest version as `:latest`: a pipeline names its
 * data sources so, its mappings and sinks by a fixed version
 * (InstallationService, DataSetSagaPublisher).
 */
export function logicalUrn(urn: string): string {
    const parsed = parseCoreUrn(urn)
    if (!parsed) return urn
    if (parsed.version || parsed.scope === 'platform') return urn.slice(0, urn.lastIndexOf(':'))
    return urn
}

/** The version a CORE URN pins. Undefined when it names none, or only the newest one as `latest`. */
export function versionOf(urn: string): string | undefined {
    const version = urn.slice(logicalUrn(urn).length + 1)
    return version && version !== 'latest' ? version : undefined
}

/**
 * What `urns` names in more than one version: the logical URN, and its versions in the order they
 * first appear, each once. A URN that pins no version (see versionOf) does not count.
 */
export function severalVersions(urns: string[]): Map<string, string[]> {
    const temp = new Map<string, string[]>()
    for (const urn of urns) {
        const logical = logicalUrn(urn)
        const version = versionOf(urn)
        if (!version ) continue
        const versions = temp.get(logical)
        if (!versions) temp.set(logical, [version])
        else if (!versions.includes(version)) versions.push(version)
    }
    // filter out keys with only one version
    for (const [key, value] of temp.entries()) {
        if (value.length < 2) temp.delete(key)
    }

    return temp
}

/** Scope `standard` marks a catalogue-authored identity that must travel unchanged. */
export function isCatalogAuthored(urn: string): boolean {
    return parseCoreUrn(urn)?.scope === 'standard'
}

export { compactName, slugify } from '@/lib/export/names'

/** Publisher and domain come from a form: no separator or whitespace may reach the URN. */
export function urnSegment(value: string, fallback: string): string {
    const segment = compactName(value)
    return segment === 'unnamed' ? fallback : segment
}

/** The identity a share gives a data structure, the one kind of member that states its own (`$id`). */
export function catalogUrn(
    publisher: string,
    type: 'datastructure',
    domain: string,
    title: string,
): string {
    const name = compactName(title)
    const disambiguator = deriveDisambiguator(`${publisher}#${name}`)
    return `urn:core:standard:${publisher}:${type}:${domain}:${name}:${disambiguator}`
}

/**
 * The identity of every other member of a package, and of its datasets: derived from the package
 * id, the kind and the key, which is unique per kind in the package. So the same package always
 * sends the same URNs, and two packages may use the same key. Publisher and subject area are only
 * there to be read; the disambiguator alone tells the identities apart.
 */
export function memberUrn(manifest: { id: string; domain: string }, kind: string, key: string): string {
    const publisher = manifest.id.split(':')[1]
    const name = compactName(key)
    const disambiguator = deriveDisambiguator(`${manifest.id}#${kind}#${name}`)
    return `urn:core:standard:${publisher}:${kind}:${manifest.domain}:${name}:${disambiguator}`
}
