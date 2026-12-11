import { existsSync } from 'node:fs'
import path from 'node:path'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({ usePathname: () => '/' }))
vi.mock('next/link', () => ({
    default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement('a', { href, ...rest }, children),
}))

import { AppSidebar } from '@/components/layout/app-sidebar'

const PAGES = path.resolve(import.meta.dirname, '../../app/(authenticated)')
// „Teilen“ keeps its lists in a route group, which the address does not show.
const hasPage = (href: string) => [href, `${href}/(lists)`].some((folder) => existsSync(path.join(PAGES, folder, 'page.tsx')))

it('has no menu item that leads to a missing page', () => {
    const html = renderToStaticMarkup(createElement(AppSidebar, { assistant: true }))
    const targets = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1])
    expect(targets.length).toBeGreaterThan(5)
    expect(targets.filter((href) => !hasPage(href))).toEqual([])
})
