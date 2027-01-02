/**
 * The mark in front of the name of every built-in package: nobody shared it, it only comes with the
 * marketplace. It belongs to the package alone. What is made from one, a structure on the platform
 * or a package shared from its dataset, goes by the name without it.
 */
const MOCK_MARK = '[M] '

export function withMockMark(name: string): string {
    return `${MOCK_MARK}${name}`
}

export function withoutMockMark(name: string): string {
    return name.startsWith(MOCK_MARK) ? name.slice(MOCK_MARK.length) : name
}
