'use server'

import { revalidatePath } from 'next/cache'

import { BundleError } from '@/lib/catalog/bundle'
import { resolveCatalogEntry } from '@/lib/catalog/source'
import { isDataStructureEntry } from '@/lib/catalog/types'
import { applyDeclaredDsnOverride, resolveDsnOverride } from '@/lib/install-payload'
import { fetchInstallation } from '@/lib/installations'
import {
    isSimulatorConfigured,
    listSimulations,
    registerSimulation,
    switchSimulation,
    SimulatorError,
    type SimulationStatus,
} from '@/lib/simulator/client'
import {
    planSimulations,
    registerPlanned,
    streamsOfInstallation,
    type InstallationStream,
} from '@/lib/simulator/registration'
import { requireSession } from '@/lib/session'

/**
 * Server actions behind the installed-page simulator panel. The panel polls
 * {@link fetchInstallationSimulations} while it is open — the simulator's
 * registry carries the last actually-published payload per stream, so polling
 * the registry IS the live view, no broker subscription needed.
 */

export interface SimulatorPanelResult {
    status: 'ok' | 'error'
    streams?: InstallationStream[]
    detail?: string
}

/** The installation's registered streams with their live publish state. */
export async function fetchInstallationSimulations(
    installationId: string,
): Promise<SimulatorPanelResult> {
    await requireSession()
    try {
        return { status: 'ok', streams: streamsOfInstallation(await listSimulations(), installationId) }
    } catch (error) {
        return {
            status: 'error',
            detail: error instanceof SimulatorError ? error.message : String(error),
        }
    }
}

export interface ToggleSimulationResult {
    status: 'ok' | 'error'
    stream?: SimulationStatus
    detail?: string
}

/** Pauses or resumes one stream; returns its refreshed state for an immediate UI update. */
export async function toggleSimulation(id: string, on: boolean): Promise<ToggleSimulationResult> {
    await requireSession()
    try {
        return { status: 'ok', stream: await switchSimulation(id, on) }
    } catch (error) {
        return {
            status: 'error',
            detail: error instanceof SimulatorError ? error.message : String(error),
        }
    }
}

const NO_DEMO_DATA = 'Dieses Paket bringt keine Demo-Daten mit.'

export interface StartDemoDataResult {
    status: 'ok' | 'partial' | 'error'
    /** Streams now registered (idempotent PUTs — re-running converges). */
    registered?: number
    failed?: { streamName: string; detail: string }[]
    detail?: string
}

/**
 * Starts an installation's demo streams from its catalogue entry, whether they
 * never ran (the install went without them) or stopped (the simulator's
 * registry is in-memory, so a restart forgets every stream). The streams are
 * recomputed from the SOURCE (package scenarios + datasource subscription +
 * broker override) instead of replaying any snapshot. Registration failures
 * are collected per stream, not fatal: the PUTs are idempotent, so clicking
 * again converges.
 */
export async function startDemoData(
    _prev: StartDemoDataResult | null,
    formData: FormData,
): Promise<StartDemoDataResult> {
    await requireSession()

    const installationId = formData.get('installationId')
    const catalogEntryId = formData.get('catalogEntryId')
    if (
        typeof installationId !== 'string' ||
        installationId.length === 0 ||
        typeof catalogEntryId !== 'string' ||
        catalogEntryId.length === 0
    ) {
        return { status: 'error', detail: 'installationId oder catalogEntryId fehlt' }
    }
    if (!isSimulatorConfigured()) {
        return { status: 'error', detail: 'Auf dieser Instanz ist kein Demo-Daten-Simulator eingerichtet.' }
    }

    let entry
    try {
        entry = await resolveCatalogEntry(catalogEntryId, { retryFailed: true })
    } catch (error) {
        return {
            status: 'error',
            detail: `Paket-Quelle nicht verfügbar: ${
                error instanceof BundleError ? error.message : String(error)
            }`,
        }
    }
    if (!entry) {
        return { status: 'error', detail: `Unbekannter Katalog-Eintrag: ${catalogEntryId}` }
    }
    if (isDataStructureEntry(entry)) {
        return { status: 'error', detail: NO_DEMO_DATA }
    }

    // Demo data writes into the demo database, as at an install with demo
    // data. Without it the streams would be planned from the package's
    // placeholder address, and the generator would refuse the SQL registration.
    const demoDsn = resolveDsnOverride('demo', process.env.DEMO_DATASOURCE_DB_DSN)
    const effectiveEntry = demoDsn
        ? {
              ...entry,
              bundle: {
                  ...entry.bundle,
                  dataSources: applyDeclaredDsnOverride(entry.bundle.dataSources, demoDsn),
              },
          }
        : entry

    // The platform's record names the streams as the install did. Unreadable,
    // the names come from the package rather than the start failing.
    const installation = await fetchInstallation(installationId)

    let planned
    try {
        // Same broker resolution as the install path: the package's datasource
        // URL, overridden by SIMULATOR_BROKER_URL when the simulator lives
        // outside the docker network.
        planned = planSimulations(
            effectiveEntry,
            installationId,
            process.env.SIMULATOR_BROKER_URL,
            installation ?? undefined,
        )
    } catch (error) {
        return { status: 'error', detail: error instanceof Error ? error.message : String(error) }
    }
    if (planned.length === 0) {
        return { status: 'error', detail: NO_DEMO_DATA }
    }

    const outcome = await registerPlanned(planned, installationId, registerSimulation)
    // Both pages re-read the registry snapshot: once streams run, the start
    // button gives way to the live view.
    revalidatePath('/installed')
    revalidatePath('/(authenticated)/use-cases/[publisher]/[slug]', 'page')

    if (outcome.failed.length === 0) {
        return { status: 'ok', registered: outcome.registered.length }
    }
    return {
        status: outcome.registered.length > 0 ? 'partial' : 'error',
        registered: outcome.registered.length,
        failed: outcome.failed,
    }
}
