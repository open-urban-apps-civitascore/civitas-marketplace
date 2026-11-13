import type { Organisation, PackageManifest } from '@/lib/catalog/types'

import airQualityManifest from './air-quality-station/manifest.json'
import airQualityArtifact from './air-quality-station/air-quality-station.datastructure.json'
import trafficManifest from './traffic-counting/manifest.json'
import trafficStructure from './traffic-counting/verkehrszaehlung.datastructure.json'
import trafficTargetStructure from './traffic-counting/verkehrsmessung.datastructure.json'
import trafficSourceFeed from './traffic-counting/zaehlstellen-feed.datasource.json'
import trafficSinkTable from './traffic-counting/verkehrsmessung-tabelle.datasink.json'
import trafficMapping from './traffic-counting/zaehlung-zu-messung.mapping.json'
import trafficPipeline from './traffic-counting/zaehlung-zu-messung.pipeline.json'
import trafficSimulation from './traffic-counting/zaehlstellen.simulation.json'
import trafficDashboard from './traffic-counting/verkehrsmessung.dashboard.json'
import airStaManifest from './luftqualitaet-sta/manifest.json'
import airStaStructure from './luftqualitaet-sta/luftmessung.datastructure.json'
import airStaTargetStructure from './luftqualitaet-sta/luftstation.datastructure.json'
import airStaSourceFeed from './luftqualitaet-sta/luftmessungs-feed.datasource.json'
import airStaSinkFrost from './luftqualitaet-sta/frost-observations.datasink.json'
import airStaMapping from './luftqualitaet-sta/luftmessung-zu-station.mapping.json'
import airStaPipeline from './luftqualitaet-sta/luftqualitaets-import.pipeline.json'
import airStaSimulation from './luftqualitaet-sta/luftmessung.simulation.json'
import airStaDashboard from './luftqualitaet-sta/luftmessung.dashboard.json'
import airStaSharedManifest from './luftqualitaet-sta-geteilt/manifest.json'
import airStaSharedDashboard from './luftqualitaet-sta-geteilt/testdashboard-1.dashboard.json'
import treesManifest from './kiez-baumkataster/manifest.json'
import treesSourceStructure from './kiez-baumkataster/baumkataster-zeile.datastructure.json'
import treesTargetStructure from './kiez-baumkataster/kiez-baum.datastructure.json'
import treesSourceDb from './kiez-baumkataster/baumkataster-db.datasource.json'
import treesMapping from './kiez-baumkataster/kataster-import.mapping.json'
import treesSinkTable from './kiez-baumkataster/kiez-baeume-tabelle.datasink.json'
import treesPipeline from './kiez-baumkataster/kataster-import.pipeline.json'
import treesMapApi from './kiez-baumkataster/kiez-karte.api.json'
import treesGreenStyle from './kiez-baumkataster/baeume-gruen.style.json'
import treesOrangeStyle from './kiez-baumkataster/baeume-orange.style.json'
import treesLayer from './kiez-baumkataster/baeume.layer.json'
import wateringManifest from './jungbaum-bewaesserung/manifest.json'
import wateringRowStructure from './jungbaum-bewaesserung/jungbaum-zeile.datastructure.json'
import wateringTreeStructure from './jungbaum-bewaesserung/jungbaum.datastructure.json'
import wateringReadingStructure from './jungbaum-bewaesserung/bodenfeuchte-messung.datastructure.json'
import wateringValueStructure from './jungbaum-bewaesserung/bodenfeuchte-wert.datastructure.json'
import wateringSourceDb from './jungbaum-bewaesserung/jungbaumkataster-db.datasource.json'
import wateringSourceFeed from './jungbaum-bewaesserung/bodenfeuchte-feed.datasource.json'
import wateringTreeMapping from './jungbaum-bewaesserung/kataster-zu-jungbaum.mapping.json'
import wateringValueMapping from './jungbaum-bewaesserung/messung-zu-feuchtewert.mapping.json'
import wateringStorage from './jungbaum-bewaesserung/geodaten-speicher.datasink.json'
import wateringTreePipeline from './jungbaum-bewaesserung/kataster-import.pipeline.json'
import wateringValuePipeline from './jungbaum-bewaesserung/bodenfeuchte-import.pipeline.json'
import wateringRegisterSimulation from './jungbaum-bewaesserung/jungbaumkataster.simulation.json'
import wateringReadingSimulation from './jungbaum-bewaesserung/bodenfeuchte.simulation.json'
import airAndTrafficManifest from './luft-und-verkehr/manifest.json'

/**
 * Local catalogue fixtures in the format of the artifact repos
 * (gitlab.com/civitascore-openurbanapps/commune-*): manifest.json plus one file
 * per member, under the same file names. They serve two purposes:
 * offline/demo catalogue when no REPO_LIST_URL is configured, and test
 * fixtures for the assembly path. Both sources run through
 * assembleCatalogEntry, so a fixture that equals its repo installs with the
 * same request. The packages marked below exist only here.
 */

export interface MockPackage {
    manifest: PackageManifest
    /** Member file contents, keyed by file name (`fileOf` in lib/catalog/package-manifest). */
    files: Record<string, Record<string, unknown>>
}

export const mockPackages: MockPackage[] = [
    {
        manifest: airQualityManifest as unknown as PackageManifest,
        files: {
            'air-quality-station.datastructure.json': airQualityArtifact,
        },
    },
    {
        manifest: trafficManifest as unknown as PackageManifest,
        files: {
            'verkehrszaehlung.datastructure.json': trafficStructure,
            'verkehrsmessung.datastructure.json': trafficTargetStructure,
            'zaehlstellen-feed.datasource.json': trafficSourceFeed,
            'zaehlung-zu-messung.mapping.json': trafficMapping,
            'verkehrsmessung-tabelle.datasink.json': trafficSinkTable,
            'zaehlung-zu-messung.pipeline.json': trafficPipeline,
            'zaehlstellen.simulation.json': trafficSimulation,
            'verkehrsmessung.dashboard.json': trafficDashboard,
        },
    },
    // The dashboard is a Superset export of 2026-11-08 (FROST observations
    // through Trino), not in the package repository: the platform's saga
    // imports it (spike/dashboards-via-saga).
    {
        manifest: airStaManifest as unknown as PackageManifest,
        files: {
            'luftmessung.datastructure.json': airStaStructure,
            'luftstation.datastructure.json': airStaTargetStructure,
            'luftmessungs-feed.datasource.json': airStaSourceFeed,
            'luftmessung-zu-station.mapping.json': airStaMapping,
            'frost-observations.datasink.json': airStaSinkFrost,
            'luftqualitaets-import.pipeline.json': airStaPipeline,
            'luftmessung.simulation.json': airStaSimulation,
            'luftmessung.dashboard.json': airStaDashboard,
        },
    },
    // Import test for a shared dashboard: the members of luftqualitaet-sta,
    // with the platform's export of Testdashboard-1 (2026-11-12) in place of
    // the hand-made dashboard. Not in a package repository.
    {
        manifest: airStaSharedManifest as unknown as PackageManifest,
        files: {
            'luftmessung.datastructure.json': airStaStructure,
            'luftstation.datastructure.json': airStaTargetStructure,
            'luftmessungs-feed.datasource.json': airStaSourceFeed,
            'luftmessung-zu-station.mapping.json': airStaMapping,
            'frost-observations.datasink.json': airStaSinkFrost,
            'luftqualitaets-import.pipeline.json': airStaPipeline,
            'luftmessung.simulation.json': airStaSimulation,
            'testdashboard-1.dashboard.json': airStaSharedDashboard,
        },
    },
    // SQL-sourced, simulation-less package: the seed SQL under
    // kiez-baumkataster/seed/ is deliberately NOT a member — the source table
    // belongs to the (demo) Fachverfahren, not to the platform install.
    // Since 1.1.0 it also ships its map: an OWS api, two styles and a layer.
    // Those four files are not in the package repository yet.
    {
        manifest: treesManifest as unknown as PackageManifest,
        files: {
            'baumkataster-zeile.datastructure.json': treesSourceStructure,
            'kiez-baum.datastructure.json': treesTargetStructure,
            'baumkataster-db.datasource.json': treesSourceDb,
            'kataster-import.mapping.json': treesMapping,
            'kiez-baeume-tabelle.datasink.json': treesSinkTable,
            'kataster-import.pipeline.json': treesPipeline,
            'kiez-karte.api.json': treesMapApi,
            'baeume-gruen.style.json': treesGreenStyle,
            'baeume-orange.style.json': treesOrangeStyle,
            'baeume.layer.json': treesLayer,
        },
    },
    // Both transports in one package: the register arrives over SQL (the
    // generator owns that table, D14), the sensor readings over MQTT. Two
    // pipelines rather than one, because a pipeline is a linear chain with one
    // source — the two halves meet on `baumId` in the map and the dashboard.
    {
        manifest: wateringManifest as unknown as PackageManifest,
        files: {
            'jungbaum-zeile.datastructure.json': wateringRowStructure,
            'jungbaum.datastructure.json': wateringTreeStructure,
            'bodenfeuchte-messung.datastructure.json': wateringReadingStructure,
            'bodenfeuchte-wert.datastructure.json': wateringValueStructure,
            'jungbaumkataster-db.datasource.json': wateringSourceDb,
            'bodenfeuchte-feed.datasource.json': wateringSourceFeed,
            'kataster-zu-jungbaum.mapping.json': wateringTreeMapping,
            'messung-zu-feuchtewert.mapping.json': wateringValueMapping,
            'geodaten-speicher.datasink.json': wateringStorage,
            'kataster-import.pipeline.json': wateringTreePipeline,
            'bodenfeuchte-import.pipeline.json': wateringValuePipeline,
            'jungbaumkataster.simulation.json': wateringRegisterSimulation,
            'bodenfeuchte.simulation.json': wateringReadingSimulation,
        },
    },
    // Test package with two datasets: the members of luftqualitaet-sta and of
    // traffic-counting, each half a dataset of its own. Not in a package repository.
    {
        manifest: airAndTrafficManifest as unknown as PackageManifest,
        files: {
            'luftmessung.datastructure.json': airStaStructure,
            'luftstation.datastructure.json': airStaTargetStructure,
            'verkehrszaehlung.datastructure.json': trafficStructure,
            'verkehrsmessung.datastructure.json': trafficTargetStructure,
            'luftmessungs-feed.datasource.json': airStaSourceFeed,
            'zaehlstellen-feed.datasource.json': trafficSourceFeed,
            'luftmessung-zu-station.mapping.json': airStaMapping,
            'zaehlung-zu-messung.mapping.json': trafficMapping,
            'frost-observations.datasink.json': airStaSinkFrost,
            'verkehrsmessung-tabelle.datasink.json': trafficSinkTable,
            'luftqualitaets-import.pipeline.json': airStaPipeline,
            'zaehlung-zu-messung.pipeline.json': trafficPipeline,
            'luftmessung.simulation.json': airStaSimulation,
            'zaehlstellen.simulation.json': trafficSimulation,
        },
    },
]

/** The organisations the mock rows link to, as the real index lists them. */
export const mockOrganisations: Organisation[] = [
    { id: 'openurbanapps', name: 'Open Urban Apps', website: 'https://openurbanapps.org' },
]
