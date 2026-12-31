import type { SelectOption } from '@/components/ui/select'

/** The licences offered for a package, the usual one for administrations first. Values are SPDX ids. */
export const LICENSES: SelectOption[] = [
    { value: 'EUPL-1.2', label: 'EUPL-1.2', detail: 'European Union Public Licence', hint: 'Die Lizenz der EU, in allen Amtssprachen gültig. Wer Änderungen weitergibt, legt sie offen.' },
    { value: 'Apache-2.0', label: 'Apache-2.0', detail: 'Apache License', hint: 'Freizügig: Änderungen dürfen auch geschlossen weitergegeben werden.' },
    { value: 'MIT', label: 'MIT', detail: 'MIT License', hint: 'Sehr kurz und freizügig.' },
    { value: 'GPL-3.0-or-later', label: 'GPL-3.0', detail: 'GNU General Public License', hint: 'Wer Änderungen weitergibt, legt sie offen.' },
    { value: 'AGPL-3.0-or-later', label: 'AGPL-3.0', detail: 'GNU Affero General Public License', hint: 'Wie die GPL, auch wenn die Lösung nur übers Netz genutzt wird.' },
]

/** The list, plus a licence an earlier version had that is not in it, so choosing nothing keeps it. */
export function licenseOptions(current: string): SelectOption[] {
    if (!current || LICENSES.some(({ value }) => value === current)) return LICENSES
    return [{ value: current, label: current, hint: 'Aus der bisherigen Version' }, ...LICENSES]
}
