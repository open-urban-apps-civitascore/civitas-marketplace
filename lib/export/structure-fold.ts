/**
 * Folds a data structure as the portal returns it back into the form a package carries.
 *
 * The portal writes a structure out in full: the root class stands at the top level a second
 * time, and every class nested in another stands there as a copy, with the `$id` of its entry
 * in `$defs`. A package carries a `$defs` library instead: at the top only `$schema`, `$id`,
 * `title` and `$ref: "#/$defs/<root>"`, and below it every class once, nested classes as local
 * references. That is the form that installs and releases.
 *
 * The rules:
 *   - a nested class is known by its `$id`, which its entry in `$defs` carries too; what the
 *     copy states besides its class stays next to the reference
 *   - the root class is known only by its content, since the top-level `$id` is the structure's
 *   - the classes lose their `$id`: an element identity belongs to the instance
 *   - written out again, the result must equal what the portal returned, and every class must
 *     be reachable from the root (the platform's rule at release)
 *   - a class or a reference of another structure cannot travel in a package
 *
 * Anything else is a problem, not a guess: the caller refuses the package with its text.
 */

export type FoldResult = { folded: Record<string, unknown> } | { problem: string }

const LOCAL = '#/$defs/'
/** What the top level says about the structure, not about its root class. */
const STRUCTURE_FIELDS = new Set(['$schema', '$id', 'title', '$defs'])
/** Identities and references of the platform; a published schema (`https://…`) is not one. */
const CORE = 'urn:core:'

class FoldProblem extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

function withoutIds(node: unknown): unknown {
    if (Array.isArray(node)) return node.map(withoutIds)
    if (!isRecord(node)) return node
    return Object.fromEntries(Object.entries(node).filter(([key]) => key !== '$id').map(([key, value]) => [key, withoutIds(value)]))
}

/** JSON equality: the order of an object's keys does not count, the order of a list does. */
function same(a: unknown, b: unknown): boolean {
    if (Array.isArray(a) || Array.isArray(b)) {
        return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]))
    }
    if (isRecord(a) && isRecord(b)) {
        const keys = Object.keys(a)
        return keys.length === Object.keys(b).length && keys.every((key) => key in b && same(a[key], b[key]))
    }
    return a === b
}

function without(node: Record<string, unknown>, fields: Set<string>): Record<string, unknown> {
    return Object.fromEntries(Object.entries(node).filter(([key]) => !fields.has(key)))
}

/** The first `$id` or `$ref` that names a structure or a class this structure does not hold. */
function foreignReference(node: unknown, own: Set<string>): string | undefined {
    if (Array.isArray(node)) {
        for (const item of node) {
            const found = foreignReference(item, own)
            if (found) return found
        }
        return undefined
    }
    if (!isRecord(node)) return undefined
    for (const field of ['$id', '$ref'] as const) {
        const value = node[field]
        if (typeof value === 'string' && value.startsWith(CORE) && !own.has(value)) return value
    }
    for (const value of Object.values(node)) {
        const found = foreignReference(value, own)
        if (found) return found
    }
    return undefined
}

/** Every local reference written out, as the portal would return it (without identities). */
function inline(node: unknown, defs: Record<string, unknown>, path: string[] = []): unknown {
    if (Array.isArray(node)) return node.map((item) => inline(item, defs, path))
    if (!isRecord(node)) return node
    const ref = node.$ref
    if (typeof ref === 'string' && ref.startsWith(LOCAL)) {
        const name = ref.slice(LOCAL.length)
        if (!(name in defs)) throw new FoldProblem(`der Verweis ${ref} zeigt auf keine Klasse`)
        if (path.includes(name)) throw new FoldProblem(`die Klasse ${name} enthält sich selbst, das lässt sich nicht prüfen`)
        const rest = Object.fromEntries(
            Object.entries(node).filter(([key]) => key !== '$ref').map(([key, value]) => [key, inline(value, defs, path)]),
        )
        return { ...(inline(defs[name], defs, [...path, name]) as Record<string, unknown>), ...rest }
    }
    return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, inline(value, defs, path)]))
}

function localRefs(node: unknown): string[] {
    if (Array.isArray(node)) return node.flatMap(localRefs)
    if (!isRecord(node)) return []
    const own = typeof node.$ref === 'string' && node.$ref.startsWith(LOCAL) ? [node.$ref.slice(LOCAL.length)] : []
    return [...own, ...Object.values(node).flatMap(localRefs)]
}

export function foldStructure(model: Record<string, unknown>): FoldResult {
    try {
        return { folded: fold(model) }
    } catch (error) {
        if (error instanceof FoldProblem) return { problem: error.message }
        throw error
    }
}

function fold(model: Record<string, unknown>): Record<string, unknown> {
    const defs = model.$defs
    if (!isRecord(defs) || Object.keys(defs).length === 0) throw new FoldProblem('sie hat keine Klassen')

    const byId = new Map<string, string>() // a class's $id → its name in $defs
    for (const [name, definition] of Object.entries(defs)) {
        if (!isRecord(definition) || typeof definition.$id !== 'string') throw new FoldProblem(`die Klasse ${name} hat keine Kennung`)
        const twin = byId.get(definition.$id)
        if (twin) throw new FoldProblem(`die Klassen ${twin} und ${name} haben dieselbe Kennung`)
        byId.set(definition.$id, name)
    }

    const foreign = foreignReference(model, new Set([...byId.keys(), String(model.$id)]))
    if (foreign) throw new FoldProblem(`sie verweist auf eine andere Struktur (${foreign}), und Verweise zwischen Strukturen lassen sich nicht teilen`)

    const walk = (node: unknown, own?: string): unknown => {
        if (Array.isArray(node)) return node.map((item) => walk(item))
        if (!isRecord(node)) return node
        const name = typeof node.$id === 'string' ? byId.get(node.$id) : undefined
        if (name !== undefined && name !== own) {
            const target = withoutIds(defs[name]) as Record<string, unknown>
            const here = withoutIds(node) as Record<string, unknown>
            if (Object.keys(target).some((key) => !(key in here))) {
                throw new FoldProblem(`eine Kopie von ${name} hat weniger Angaben als die Klasse selbst`)
            }
            const extra = Object.fromEntries(Object.entries(here).filter(([key, value]) => !same(target[key], value)))
            return { $ref: LOCAL + name, ...extra }
        }
        return Object.fromEntries(Object.entries(node).filter(([key]) => key !== '$id').map(([key, value]) => [key, walk(value)]))
    }

    const shape = withoutIds(without(model, STRUCTURE_FIELDS))
    const roots = Object.entries(defs)
        .filter(([, definition]) => same(withoutIds(without(definition as Record<string, unknown>, new Set(['title']))), shape))
        .map(([name]) => name)
    if (roots.length !== 1) {
        throw new FoldProblem(
            roots.length ? `die Wurzelklasse ist nicht eindeutig (${roots.join(', ')})` : 'keine Klasse gleicht der Wurzelklasse oben in der Struktur',
        )
    }

    const folded: Record<string, unknown> = {
        ...(model.$schema !== undefined ? { $schema: model.$schema } : {}),
        $id: model.$id,
        title: model.title,
        $ref: LOCAL + roots[0],
        $defs: Object.fromEntries(Object.entries(defs).map(([name, definition]) => [name, walk(definition, name)])),
    }
    check(folded, model)
    return folded
}

/** Written out again, the result equals what the portal returned, and the root reaches every class. */
function check(folded: Record<string, unknown>, model: Record<string, unknown>): void {
    const defs = folded.$defs as Record<string, unknown>
    const original = model.$defs as Record<string, unknown>
    for (const name of Object.keys(defs)) {
        if (!same(inline(defs[name], defs, [name]), withoutIds(original[name]))) {
            throw new FoldProblem(`die Klasse ${name} sieht zurückgefaltet anders aus als im Portal`)
        }
    }
    const root = inline({ $ref: folded.$ref }, defs) as Record<string, unknown>
    if (!same(without(root, new Set(['title'])), withoutIds(without(model, STRUCTURE_FIELDS)))) {
        throw new FoldProblem('die Wurzelklasse sieht zurückgefaltet anders aus als im Portal')
    }
    const reached = new Set<string>()
    const queue = [String(folded.$ref).slice(LOCAL.length)]
    while (queue.length) {
        const name = queue.pop() as string
        if (reached.has(name)) continue
        reached.add(name)
        queue.push(...localRefs(defs[name]))
    }
    const unreached = Object.keys(defs).filter((name) => !reached.has(name))
    if (unreached.length) {
        throw new FoldProblem(`von der Wurzelklasse aus nicht erreichbar: ${unreached.join(', ')} (die Plattform lehnt das bei der Freigabe ab)`)
    }
}
