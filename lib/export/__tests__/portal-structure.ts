/**
 * A data structure as the portal returns it, for the tests of the export; not a test file of its
 * own. `structure-fold.test.ts` holds it against real answers of the portal.
 */

type Schema = Record<string, unknown>

const LOCAL = '#/$defs/'

let made = 0
const nextId = (type: 'datastructure' | 'element') =>
    `urn:core:platform:civitas:${type}:common:00000000-0000-4000-8000-${String(++made).padStart(12, '0')}`

/**
 * Written as a package writes it, classes with local references, and returned as the portal does:
 * every class has an element `$id`, a nested class is a full copy with that `$id`, and the root
 * class stands at the top level a second time.
 */
export function portalModel(title: string, classes: Record<string, Schema>, root = Object.keys(classes)[0]): Schema {
    const ids = Object.fromEntries(Object.keys(classes).map((name) => [name, nextId('element')]))
    const written = (node: unknown): unknown => {
        if (Array.isArray(node)) return node.map(written)
        if (typeof node !== 'object' || node === null) return node
        const { $ref, ...rest } = node as Schema
        const here = Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, written(value)]))
        if (typeof $ref !== 'string') return here
        return $ref.startsWith(LOCAL) ? { ...classOf($ref.slice(LOCAL.length)), ...here } : { $ref, ...here }
    }
    const classOf = (name: string): Schema => ({ $id: ids[name], title: name, ...(written(classes[name]) as Schema) })
    return {
        ...classOf(root),
        $id: nextId('datastructure'),
        title,
        $defs: Object.fromEntries(Object.keys(classes).map((name) => [name, classOf(name)])),
        $schema: 'https://json-schema.org/draft/2020-12/schema',
    }
}
