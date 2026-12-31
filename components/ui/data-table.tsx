import type { ReactNode } from 'react'

/** A small table for data itself: field names and example rows. Scrolls sideways instead of squeezing. */
export function DataTable({ caption, columns, rows }: { caption: string; columns: string[]; rows: ReactNode[][] }) {
    return (
        <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-left text-sm">
                <caption className="sr-only">{caption}</caption>
                <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                    <tr>
                        {columns.map((column) => (
                            <th key={column} scope="col" className="whitespace-nowrap px-3 py-2 font-medium">
                                {column}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody className="divide-y">
                    {rows.map((row, index) => (
                        <tr key={index}>
                            {row.map((cell, column) => (
                                <td key={columns[column]} className="px-3 py-2 tabular-nums text-foreground">
                                    {cell}
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    )
}
