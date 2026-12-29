/** "Tabelle kiez_baeume", "Tabellen jungbaeume, bodenfeuchte", or nothing for a storage without tables. */
export function tableNames(tables: { name: string }[]): string | undefined {
    if (tables.length === 0) return undefined
    return `${tables.length === 1 ? 'Tabelle' : 'Tabellen'} ${tables.map(({ name }) => name).join(', ')}`
}
