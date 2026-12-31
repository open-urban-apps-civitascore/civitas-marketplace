const NUMBER = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 6 })

/** One level of nesting as `a.b`; deeper values stay as text. */
function flat(record: Record<string, unknown>): [string, unknown][] {
    return Object.entries(record).flatMap(([key, value]): [string, unknown][] =>
        value && typeof value === 'object' && !Array.isArray(value)
            ? Object.entries(value as Record<string, unknown>).map(([inner, innerValue]): [string, unknown] => [`${key}.${inner}`, innerValue])
            : [[key, value]],
    )
}

const cell = (value: unknown): string =>
    value === undefined || value === null ? '' : typeof value === 'number' ? NUMBER.format(value) : typeof value === 'object' ? JSON.stringify(value) : String(value)

/** Sample messages as a table: one row each, a column per field in the order they first appear. */
export function sampleTable(records: Record<string, unknown>[]): { columns: string[]; rows: string[][] } {
    const rows = records.map((record) => new Map(flat(record)))
    const columns = [...new Set(rows.flatMap((row) => [...row.keys()]))]
    return { columns, rows: rows.map((row) => columns.map((column) => cell(row.get(column)))) }
}
