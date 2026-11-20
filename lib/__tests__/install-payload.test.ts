import { describe, expect, it } from 'vitest'

import { assembleCatalogEntry } from '@/lib/catalog/assemble'
import { isDataStructureEntry, type CatalogEntry, type UseCaseEntry } from '@/lib/catalog/types'
import { isCoreUrn, logicalUrn } from '@/lib/export/urn'
import { mockPackages } from '@/lib/mock-catalog'
import {
    DESCRIPTION_MAX_LENGTH,
    buildInstallationRequest,
    clampDescription,
    describeInstallFailure,
    describeUninstallFailure,
    readFailure,
    resolveBrokerOverride,
    summarizeInstallation,
    versionProvenance,
    type InstallationRequest,
    type PackageMemberKind,
    type PackageMemberRequest,
} from '@/lib/install-payload'

/** Every description the install path sends to the portal, across all shipped packages. */
function shippedDescriptions(): { where: string; text: unknown }[] {
    return mockPackages.flatMap((pkg) => [
        { where: `${pkg.manifest.id} (manifest)`, text: pkg.manifest.description },
        ...pkg.manifest.members.map((member) => ({
            where: `${pkg.manifest.id} → ${member.kind} '${member.key}'`,
            text: 'description' in member ? member.description : undefined,
        })),
    ])
}

describe('clampDescription', () => {
    it('passes a description that already fits through unchanged', () => {
        expect(clampDescription('Zählstellen und ihre Zählungen.')).toBe(
            'Zählstellen und ihre Zählungen.',
        )
    })

    it('keeps every shipped description within the portal limit', () => {
        // The portal applies this limit in the form, not in the API: an over-long text imports
        // without complaint and only blocks the first edit someone tries to save. A fixture that
        // grows past the limit therefore fails here rather than in a user's face.
        // Not every member kind carries a description (simulations do not), so an absent one is
        // not a finding — an over-long one is.
        for (const { where, text } of shippedDescriptions()) {
            const clamped = clampDescription(text)
            if (clamped === undefined) continue
            expect(clamped.length, where).toBeLessThanOrEqual(DESCRIPTION_MAX_LENGTH)
        }
    })

    it('cuts an over-long description at a word boundary and marks the cut', () => {
        const clamped = clampDescription(`${'wort '.repeat(40)}ende`)!
        expect(clamped.length).toBeLessThanOrEqual(DESCRIPTION_MAX_LENGTH)
        expect(clamped.endsWith('wort…')).toBe(true)
    })

    it('does not leave dangling punctuation in front of the ellipsis', () => {
        const clamped = clampDescription(`${'a'.repeat(140)} — Zusatz, der nicht mehr passt`)!
        expect(clamped.endsWith('a…')).toBe(true)
    })

    it('cuts hard when the text has no word boundary to honour', () => {
        const clamped = clampDescription('x'.repeat(400))!
        expect(clamped.length).toBe(DESCRIPTION_MAX_LENGTH)
    })

    it('drops a description that is not a string', () => {
        // Connector documents are untyped JSON; a number in that slot is an authoring error, and
        // coercing it would put "42" in front of a user as if someone had written it.
        expect(clampDescription(42)).toBeUndefined()
        expect(clampDescription(undefined)).toBeUndefined()
    })
})

describe('versionProvenance', () => {
    it('names the package and version it came from', () => {
        expect(versionProvenance('Verkehrszählung', '1.5.0')).toBe('Aus Paket Verkehrszählung 1.5.0')
    })

    it('stays within the portal limit for every shipped package', () => {
        for (const pkg of mockPackages) {
            const line = versionProvenance(pkg.manifest.displayName, pkg.manifest.version)
            expect(line.length, pkg.manifest.id).toBeLessThanOrEqual(DESCRIPTION_MAX_LENGTH)
        }
    })

    it('truncates a pathologically long package name rather than exceeding the limit', () => {
        const line = versionProvenance('X'.repeat(500), '2.0.0')
        expect(line.length).toBeLessThanOrEqual(DESCRIPTION_MAX_LENGTH)
        // The version survives the truncation — it is the part that identifies which release the
        // structure came from.
        expect(line.endsWith('2.0.0')).toBe(true)
    })
})

describe('resolveBrokerOverride', () => {
    it('demo mode applies the platform-side demo broker to the datasource', () => {
        expect(resolveBrokerOverride('demo', '', 'tcp://mosquitto.demo.svc:1883')).toBe(
            'tcp://mosquitto.demo.svc:1883',
        )
    })

    it('demo mode without DEMO_DATASOURCE_BROKER_URL leaves the package default standing', () => {
        expect(resolveBrokerOverride('demo', '', undefined)).toBe('')
        expect(resolveBrokerOverride('demo', '', '   ')).toBe('')
    })

    it('custom mode uses the user address and ignores the demo broker', () => {
        expect(resolveBrokerOverride('custom', ' tcp://city-broker:1883 ', 'tcp://demo:1883')).toBe(
            'tcp://city-broker:1883',
        )
    })

    it('later mode never overrides, whatever is configured', () => {
        expect(resolveBrokerOverride('later', 'tcp://typed-anyway:1883', 'tcp://demo:1883')).toBe('')
    })
})

const TRAFFIC = 'urn:openurbanapps:usecase:verkehrszaehlung'
/** Read from the fixture, so copying a newer package in does not break these tests. */
const TRAFFIC_VERSION = mockPackages.find((candidate) => candidate.manifest.id === TRAFFIC)!.manifest.version
const POOL = '3f1c2a9e-6d0b-4c57-9a41-0e5b7d2c8f10'

function entryOf(id: string): CatalogEntry {
    const pkg = mockPackages.find((candidate) => candidate.manifest.id === id)!
    return assembleCatalogEntry(pkg.manifest, (file) => pkg.files[file])
}

/** A deep copy, so a test that bends a package does not bend the fixtures the other tests read. */
function bundleOf(id: string): UseCaseEntry {
    const entry = entryOf(id)
    if (isDataStructureEntry(entry)) throw new Error(`${id} is not a use case`)
    return structuredClone(entry)
}

function shippedUseCases(): UseCaseEntry[] {
    return mockPackages
        .filter((pkg) => pkg.manifest.type === 'usecase')
        .map((pkg) => bundleOf(pkg.manifest.id))
}

function membersOf(request: InstallationRequest, kind: PackageMemberKind): PackageMemberRequest[] {
    return request.package.members.filter((member) => member.kind === kind)
}

function nodesOf(member: PackageMemberRequest): Record<string, unknown>[] {
    return member.content.nodes as Record<string, unknown>[]
}

/** The tables of a storage; a FROST storage has none. */
function tablesOf(member: PackageMemberRequest): Record<string, unknown>[] {
    return (member.content.tables ?? []) as Record<string, unknown>[]
}

/** Every URN a member uses to point at another artifact. */
function referencesOf(member: PackageMemberRequest): string[] {
    const fields: unknown[] =
        member.kind === 'pipeline'
            ? nodesOf(member).flatMap((node) => [
                  node.sourceRef,
                  node.lookupSourceRef,
                  node.mappingRef,
                  node.sinkRef,
                  node.element,
              ])
            : member.kind === 'mapping'
              ? [member.content.source, member.content.target]
              : member.kind === 'datasource'
                ? [member.content.element]
                : member.kind === 'datasink'
                  ? tablesOf(member).map((table) => table.element)
                  : []
    return fields.filter((value): value is string => typeof value === 'string')
}

describe('buildInstallationRequest', () => {
    it('sends the package header and the chosen datapool', () => {
        const entry = bundleOf(TRAFFIC)
        const request = buildInstallationRequest(entry, POOL)
        expect(request.datapoolId).toBe(POOL)
        expect(request.package).toMatchObject({
            id: TRAFFIC,
            // From the fixture, which moves with every release of the package.
            version: entry.manifest.version,
            title: 'Verkehrszählung',
        })
    })

    it('lists every member once, plus the dataset the use case becomes', () => {
        const request = buildInstallationRequest(bundleOf(TRAFFIC), POOL)
        expect(request.package.members.map((member) => member.kind)).toEqual([
            'datastructure',
            'datastructure',
            'datasource',
            'dataset',
            'mapping',
            'datasink',
            'pipeline',
        ])
    })

    it('derives the dataset from the manifest, in the namespace of the package', () => {
        const [dataset] = membersOf(buildInstallationRequest(bundleOf(TRAFFIC), POOL), 'dataset')
        expect(dataset.name).toBe('Verkehrszählung')
        expect(dataset.urn).toMatch(
            /^urn:core:standard:openurbanapps:dataset:mobility:verkehrszaehlung:[0-9a-z]{10}$/,
        )
        // Open data is the operator's call; a package must not publish on their behalf.
        expect(dataset.content).toEqual({ openDataAccess: false })
    })

    it('names the siblings of a pipeline by the identities they are sent with', () => {
        const request = buildInstallationRequest(bundleOf(TRAFFIC), POOL)
        const [pipeline] = membersOf(request, 'pipeline')
        const byId = Object.fromEntries(
            nodesOf(pipeline).map((node) => [String(node.id), node] as const),
        )

        expect(byId['n-source'].sourceRef).toBe(membersOf(request, 'datasource')[0].urn)
        expect(byId['n-sink'].sinkRef).toBe(membersOf(request, 'datasink')[0].urn)
        expect(byId['n-mapping'].mappingRef).toBe(membersOf(request, 'mapping')[0].urn)
    })

    it('gives a table the id the platform knows it by: at the storage, the node and the layer', () => {
        const request = buildInstallationRequest(bundleOf('urn:openurbanapps:usecase:kiez-baumkataster'), POOL)
        const [sink] = membersOf(request, 'datasink')
        const [, tree] = membersOf(request, 'datastructure')
        const [pipeline] = membersOf(request, 'pipeline')
        const [layer] = membersOf(request, 'layer')
        // The whole content: the platform refuses a storage with a field it does not know.
        expect(sink.content).toEqual({
            connectionType: 'postgis',
            tables: [{ id: 'kiez-baeume', name: 'kiez_baeume', element: tree.urn }],
        })
        for (const user of [nodesOf(pipeline).find((node) => node.kind === 'sink')!, layer.content]) {
            expect(user).toMatchObject({ sinkRef: sink.urn, tableId: 'kiez-baeume' })
            expect(user).not.toHaveProperty('tableRef')
        }
    })

    it('gives an API call the id the platform knows it by: at the source and at the node that reads it', () => {
        const entry = bundleOf(TRAFFIC)
        const { dataSources, dataStructures, pipelines } = entry.bundle
        const [counting, measurement] = dataStructures
        const connector = { connectionType: 'http', element: counting.urn, baseUrl: 'https://verkehr.example' }
        dataSources[0].document = {
            ...connector,
            apiCalls: [
                { key: 'zaehlungen', name: 'Zählungen', path: '/zaehlungen' },
                { key: 'messungen', name: 'Messungen', path: '/messungen', element: measurement.urn },
            ],
        }
        const authored = pipelines[0].model.nodes as Record<string, unknown>[]
        authored.find((node) => node.kind === 'source')!.apiCallRef = 'messungen'

        const request = buildInstallationRequest(entry, POOL)
        const [source] = membersOf(request, 'datasource')
        // The whole content: the platform refuses an API call with a field it does not know.
        expect(source.content).toEqual({
            ...connector,
            apiCalls: [
                { id: 'zaehlungen', name: 'Zählungen', path: '/zaehlungen' },
                { id: 'messungen', name: 'Messungen', path: '/messungen', element: measurement.urn },
            ],
        })
        const node = nodesOf(membersOf(request, 'pipeline')[0]).find((candidate) => candidate.kind === 'source')
        expect(node).toMatchObject({ sourceRef: source.urn, apiCallId: 'messungen' })
        expect(node).not.toHaveProperty('apiCallRef')
    })

    it('leaves port and structure at the node that writes to FROST, and its storage without either', () => {
        const request = buildInstallationRequest(bundleOf('urn:openurbanapps:usecase:luftqualitaet-sta'), POOL)
        const [sink] = membersOf(request, 'datasink')
        const [, station] = membersOf(request, 'datastructure')
        const node = nodesOf(membersOf(request, 'pipeline')[0]).find((candidate) => candidate.kind === 'sink')
        expect(sink.content).toEqual({ connectionType: 'frost' })
        expect(node).toMatchObject({ sinkRef: sink.urn, port: 'ThingTree', element: station.urn })
        expect(node).not.toHaveProperty('tableId')
    })

    it('lets every node and layer of every shipped package name a table of the storage next to it', () => {
        for (const entry of shippedUseCases()) {
            const request = buildInstallationRequest(entry, POOL)
            const sinks = membersOf(request, 'datasink')
            const users = [
                ...membersOf(request, 'pipeline').flatMap(nodesOf).filter((node) => node.kind === 'sink'),
                ...membersOf(request, 'layer').map((layer) => layer.content),
            ]
            for (const { sinkRef, tableId } of users) {
                const sink = sinks.find((candidate) => candidate.urn === sinkRef)!
                const where = `${entry.manifest.id}: ${sink.name}`
                expect(typeof tableId, where).toBe(sink.content.connectionType === 'postgis' ? 'string' : 'undefined')
                if (tableId !== undefined) expect(tablesOf(sink).map((table) => table.id), where).toContain(tableId)
            }
        }
    })

    it('leaves the package it was given untouched', () => {
        for (const entry of shippedUseCases()) {
            const before = structuredClone(entry)
            buildInstallationRequest(entry, POOL)
            expect(entry).toEqual(before)
        }
    })

    it('carries the rest of the graph as authored', () => {
        const entry = bundleOf(TRAFFIC)
        const [pipeline] = membersOf(buildInstallationRequest(entry, POOL), 'pipeline')
        const authored = entry.bundle.pipelines[0].model
        expect(pipeline.content.edges).toEqual(authored.edges)
        expect(nodesOf(pipeline).map((node) => node['x-ui-position'])).toEqual(
            (authored.nodes as Record<string, unknown>[]).map((node) => node['x-ui-position']),
        )
    })

    it('keeps every reference of every shipped package inside the package', () => {
        for (const entry of shippedUseCases()) {
            const { members } = buildInstallationRequest(entry, POOL).package
            const identities = new Set(members.map((member) => logicalUrn(member.urn)))
            for (const member of members) {
                for (const reference of referencesOf(member)) {
                    expect(
                        identities.has(logicalUrn(reference)),
                        `${entry.manifest.id}: ${member.name} → ${reference}`,
                    ).toBe(true)
                }
            }
        }
    })

    it('gives every member of every shipped package an identity of its own', () => {
        for (const entry of shippedUseCases()) {
            const { members } = buildInstallationRequest(entry, POOL).package
            for (const member of members) {
                expect(isCoreUrn(member.urn), `${entry.manifest.id}: ${member.name}`).toBe(true)
            }
            const identities = members.map((member) => logicalUrn(member.urn))
            expect(new Set(identities).size, entry.manifest.id).toBe(identities.length)
        }
    })

    it('tells apart two pipelines of the same name in two packages', () => {
        const importOf = (id: string) =>
            membersOf(buildInstallationRequest(bundleOf(id), POOL), 'pipeline').find(
                (member) => member.name === 'Kataster-Import',
            )!.urn

        expect(importOf('urn:openurbanapps:usecase:kiez-baumkataster')).not.toBe(
            importOf('urn:openurbanapps:usecase:jungbaum-bewaesserung'),
        )
    })

    it('keeps every description it sends within the portal limit', () => {
        for (const entry of shippedUseCases()) {
            for (const member of buildInstallationRequest(entry, POOL).package.members) {
                if (member.description === undefined) continue
                expect(
                    member.description.length,
                    `${entry.manifest.id}: ${member.name}`,
                ).toBeLessThanOrEqual(DESCRIPTION_MAX_LENGTH)
            }
        }
    })

    it('describes structures, sources and the dataset even when the package does not', () => {
        const entry = bundleOf(TRAFFIC)
        delete entry.bundle.dataStructures[0].description
        delete entry.bundle.dataSources[0].description

        const request = buildInstallationRequest(entry, POOL)
        // The platform refuses these three kinds without a description, and one missing sentence
        // is no reason to fail a whole install.
        const provenance = `Aus Paket Verkehrszählung ${entry.manifest.version}`
        expect(membersOf(request, 'datastructure')[0].description).toBe(provenance)
        expect(membersOf(request, 'datasource')[0].description).toBe(provenance)
    })

    it('says the description of a structure once: with the member, not in its model', () => {
        for (const entry of shippedUseCases()) {
            for (const member of membersOf(buildInstallationRequest(entry, POOL), 'datastructure')) {
                expect(member.content, `${entry.manifest.id}: ${member.name}`).not.toHaveProperty('description')
            }
        }
        const entry = bundleOf(TRAFFIC)
        entry.bundle.dataStructures[0].description = 'Eine Zählung je Zählstelle.'
        expect(membersOf(buildInstallationRequest(entry, POOL), 'datastructure')[0].description).toBe('Eine Zählung je Zählstelle.')
    })

    it('sends the same request for the same package, every time', () => {
        expect(buildInstallationRequest(bundleOf(TRAFFIC), POOL)).toEqual(
            buildInstallationRequest(bundleOf(TRAFFIC), POOL),
        )
    })

    it('installs a structure entry as a package of one, without a datapool', () => {
        const pkg = mockPackages.find((candidate) => candidate.manifest.type === 'datastructure')!
        const request = buildInstallationRequest(entryOf(pkg.manifest.id), POOL)

        // A structure belongs to no datapool; sending one would ask the platform for a permission
        // the install does not need.
        expect(request.datapoolId).toBeUndefined()
        expect(request.package.members).toHaveLength(1)
        expect(request.package.members[0]).toMatchObject({
            kind: 'datastructure',
            urn: pkg.manifest.id,
            name: pkg.manifest.displayName,
        })
    })

    it('describes a structure entry by its own description, and by the one of the package without it', () => {
        const pkg = mockPackages.find((candidate) => candidate.manifest.type === 'datastructure')!
        const entry = entryOf(pkg.manifest.id)
        if (!isDataStructureEntry(entry)) throw new Error('expected a structure')
        const descriptionOf = (description?: string) =>
            buildInstallationRequest({ ...entry, description }).package.members[0].description
        expect(descriptionOf('Messstationen und ihre Werte.')).toBe('Messstationen und ihre Werte.')
        expect(descriptionOf()).toBe(clampDescription(pkg.manifest.description))
    })
})

describe('summarizeInstallation', () => {
    const line = (artifactType: string, name = artifactType) => ({ artifactType, name })

    it('counts what the platform recorded, kind by kind', () => {
        const summary = summarizeInstallation(
            {
                artifacts: [
                    line('DATA_STRUCTURE'),
                    line('DATA_STRUCTURE'),
                    line('DATA_SOURCE'),
                    line('DATA_SET', 'Verkehrszählung'),
                    line('MAPPING'),
                    line('DATA_SINK'),
                    line('DATA_SINK_TABLE'),
                    line('DATA_SINK_TABLE'),
                    line('PIPELINE'),
                ],
            },
            'Paketname',
        )
        expect(summary).toBe(
            'Dataset „Verkehrszählung“ als Entwurf angelegt · 2 Struktur(en) · 1 Quelle(n) · 1 Mapping(s) · 1 Senke(n) · 2 Tabelle(n) · 1 Pipeline(s)',
        )
    })

    it('names a kind that came out as zero instead of leaving it out', () => {
        const summary = summarizeInstallation(
            // A dataset line without a name: the summary falls back to the package's.
            { artifacts: [line('DATA_STRUCTURE'), { artifactType: 'DATA_SET' }] },
            'Paketname',
        )
        expect(summary).toContain('Dataset „Paketname“')
        expect(summary).toContain('0 Senke(n)')
        expect(summary).toContain('0 Pipeline(s)')
        // Only PostGIS has tables, so none is nothing to report.
        expect(summary).not.toContain('Tabelle')
    })

    it('reports a structure on its own by name and URN', () => {
        const urn = 'urn:core:platform:civitas:datastructure:common:luftmessstation:4f2k9d0a1b'
        expect(
            summarizeInstallation(
                { artifacts: [{ artifactType: 'DATA_STRUCTURE', name: 'Luftmessstation', urn }] },
                'Paketname',
            ),
        ).toBe(`Datenstruktur „Luftmessstation“ angelegt · ${urn}`)
    })
})

describe('readFailure', () => {
    it('reads the sentence of a backend problem', () => {
        expect(readFailure(JSON.stringify({ status: 409, detail: 'Schon installiert.' }))).toEqual({
            detail: 'Schon installiert.',
        })
    })

    it('reads the bare reason the gateway policy answers with', () => {
        expect(readFailure('unknown_endpoint')).toEqual({ reason: 'unknown_endpoint' })
        expect(readFailure('"permission_denied"')).toEqual({ reason: 'permission_denied' })
    })

    it('takes an error page for nobody’s message', () => {
        expect(readFailure(`<html><body>${'Bad Gateway '.repeat(20)}</body></html>`)).toEqual({})
        expect(readFailure('')).toEqual({})
    })
})

describe('describeInstallFailure', () => {
    const problem = (detail: string) => JSON.stringify({ detail })

    it('passes the backend’s own sentence on for a conflict and for a rejected package', () => {
        expect(describeInstallFailure(409, 'Conflict', problem('Schon installiert.'))).toEqual({
            status: 'conflict',
            detail: 'Schon installiert.',
        })
        expect(describeInstallFailure(400, 'Bad Request', problem('Member needs a name.'))).toEqual({
            status: 'invalid',
            detail: 'Member needs a name.',
        })
    })

    it('names the permissions to check when the gateway denies the install', () => {
        const failure = describeInstallFailure(403, 'Forbidden', 'permission_denied')
        expect(failure.status).toBe('error')
        // The gateway does not say which one is missing, and the route may require both.
        expect(failure.detail).toContain('USECASE_CREATE')
        expect(failure.detail).toContain('DATASTRUCTURE_CREATE')
    })

    it('keeps the backend’s sentence when the backend itself refuses', () => {
        expect(
            describeInstallFailure(403, 'Forbidden', problem('No access to this datapool.')).detail,
        ).toBe('No access to this datapool.')
    })

    it('says so when the platform does not offer installations at all', () => {
        expect(describeInstallFailure(403, 'Forbidden', 'unknown_endpoint').detail).toContain(
            'POST /v1/use-cases',
        )
    })

    it('falls back to the status line when nothing else was said', () => {
        expect(describeInstallFailure(502, 'Bad Gateway', '').detail).toBe('502 Bad Gateway')
    })
})

describe('describeUninstallFailure', () => {
    it.each([
        [403, 'unknown_endpoint'],
        [405, ''],
        [404, ''],
    ])('says that uninstalling is not available yet (%i %s)', (httpStatus, body) => {
        const failure = describeUninstallFailure(httpStatus, 'status', body)
        expect(failure.status).toBe('error')
        expect(failure.detail).toContain('noch nicht deinstallieren')
    })

    it('does not mistake an unknown installation for a missing feature', () => {
        const body = JSON.stringify({ detail: 'Installation not found.' })
        expect(describeUninstallFailure(404, 'Not Found', body).detail).toBe(
            'Installation not found.',
        )
    })

    it('reports a refusal by the platform as a conflict, in its own words', () => {
        const body = JSON.stringify({ detail: 'The dataset is released.' })
        expect(describeUninstallFailure(409, 'Conflict', body)).toEqual({
            status: 'conflict',
            detail: 'The dataset is released.',
        })
    })
})
