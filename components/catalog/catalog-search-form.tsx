import Form from 'next/form'

import { SearchInput } from '@/components/catalog/search-input'
import { Button } from '@/components/ui/button'
import { CATALOG_PATH, SEARCH_PARAM } from '@/lib/catalog/filter-address'

/** The front page's search: opens the catalogue with the word. */
export function CatalogSearchForm() {
    return (
        <Form action={CATALOG_PATH} role="search" className="flex max-w-2xl flex-col gap-2">
            <label htmlFor="katalog-suche" className="text-sm font-medium text-foreground">
                Was möchten Sie lösen?
            </label>
            <div className="flex gap-2">
                <SearchInput id="katalog-suche" name={SEARCH_PARAM} placeholder="Anwendungsfall suchen …" className="flex-1" />
                <Button type="submit" variant="primary" className="h-10 shrink-0 px-4">
                    Suchen
                </Button>
            </div>
        </Form>
    )
}
