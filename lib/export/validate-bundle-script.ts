/**
 * The package repositories' validator. It travels with every exported package, so the receiving
 * repository's CI and a contributor's local check apply the rules the export pre-checked with.
 *
 * It mirrors three files, and has to change with them: the manifest schema
 * (lib/catalog/package-manifest), the assembly of an install (lib/catalog/assemble) and what a
 * platform refuses on top (lib/export/package-check). Python with the standard library only,
 * because a package repository has nothing else. lib/export/__tests__/validator-roundtrip.test.ts
 * runs both checks on the same packages.
 *
 * No `${` and no backtick in the script: it is a template literal here.
 */
export const VALIDATE_BUNDLE_SCRIPT = String.raw`#!/usr/bin/env python3
"""CORE-IR package validator (catalogue format v5).

The package document is core-ir/manifest.json: what the package is, which
datasets it declares and which members it consists of. This validator checks
that the package hangs together, the way an install will read it:

  - the manifest: all required fields, known kinds of member, keys that are
    unique per kind, and for every member that lives in a dataset a declared one
  - the files: a member's content is core-ir/<key>.<kind>.json. Every member has
    its file, and no other JSON file lies in core-ir/
  - the content: no name, description or identity in the file (the manifest says
    them, or they are derived), except for a data structure, which states its
    own $id and title, but not its description
  - references are keys of members of the same package: element, source and
    target name a datastructure; sourceRef, mappingRef and sinkRef a sibling;
    apiCallRef an API call of the datasource that sourceRef names next to it,
    and tableRef a table of the datasink that sinkRef names. A member of one
    dataset never names a member of another
  - a datasource over HTTP lists its API calls. The answer of one has the
    structure of the datasource, unless the API call names another as its element
  - a datasink is a storage: PostGIS with its tables, or FROST. A dataset has
    one of each type at most
  - every source node of a pipeline has its sourceRef and every sink node its
    sinkRef; without them the pipeline would have nothing to read or no place to
    write. A source node names its API call of HTTP, a sink node its table of
    PostGIS or its port of FROST; a dataset does not release without. After a
    mapping, a node that writes to FROST names the mapping's target as its
    element; the release needs it for the match keys
  - the classes of a structure ($defs) may refer to each other, but only to
    classes the structure has. A structure refers to no other structure, because
    an install does not bind such a reference
  - demo data (simulation) fits the structure and the address of its source
  - geo members, per dataset: an OWS api needs a postgis sink, an STA api a
    frost sink, and layers an OWS api (the checks a release would fail on)
"""
import json
import os
import re
import sys

CORE = "core-ir"
MANIFEST = f"{CORE}/manifest.json"
FORMAT_VERSION = 5
SLUG = re.compile(r"[a-z0-9]([a-z0-9-]*[a-z0-9])?")
USE_CASE_ID = re.compile(r"urn:[a-z0-9]{2,40}:usecase:[a-z0-9-]+")
DOMAIN = re.compile(r"[a-z0-9]{1,40}")
DATASET_KEY_MAX = 32
MEMBER_KEY_MAX = 64
LABEL_MAX = 80

# What a member states in the manifest besides its kind and key: required, optional.
MEMBER_FIELDS = {
    "datastructure": ((), ("description",)),
    "datasource": (("name",), ("description", "parameters")),
    "simulation": ((), ()),
    "mapping": (("name", "dataSet"), ("description",)),
    "datasink": (("name", "dataSet"), ("description",)),
    "pipeline": (("name", "dataSet"), ("description",)),
    "api": (("name", "dataSet"), ("description",)),
    "style": (("name", "dataSet"), ()),
    "layer": (("name", "dataSet"), ("description",)),
    "dashboard": (("dataSet",), ()),
}
# What a member file must not state, because the manifest does or it is derived.
FIELDS_OF_THE_MANIFEST = {
    "datastructure": ("description",),
    "datasource": ("id", "title", "description"),
    "datasink": ("id", "title", "description"),
    "mapping": ("id", "mappingUrn", "name", "title", "description"),
    "pipeline": ("id", "name", "title", "description"),
    "api": ("name", "description"),
    "style": ("name",),
    "layer": ("layerName", "name", "description"),
}
NODE_REFERENCES = (
    ("sourceRef", "datasource"),
    ("lookupSourceRef", "datasource"),
    ("mappingRef", "mapping"),
    ("sinkRef", "datasink"),
    ("element", "datastructure"),
)
RESERVED_API_SLUGS = ("apis", "usable-datasources", "api", "v1", "admin")
API_STANDARDS = ("OWS", "STA", "CUSTOM")
LAYER_NAME = re.compile(r"[A-Za-z_-][A-Za-z0-9_-]*")
STYLE_NAME = re.compile(r"[A-Za-z0-9_-]+")
TABLE_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
TABLE_NAME_MAX = 63
GENERATOR_KINDS = {
    "constant": (),
    "now": (),
    "enum": ("values",),
    "randomWalk": ("min", "max", "step"),
    "dailyProfile": ("min", "max", "peakHours"),
    "sequence": (),
    "jitter": ("center", "spread"),
}
# The structures the platform publishes for its FROST ports, by port. A package
# cannot name one: an install binds a reference only to a member of the package.
# A package bundles a copy of the one it needs instead.
FROST_PORT_STRUCTURES = {
    "Things": "urn:core:platform:civitas:datastructure:frost:09846bf2-00d1-8ef2-bede-0e5936586b89",
    "Observations": "urn:core:platform:civitas:datastructure:frost:59fe166d-a32b-8cc8-87f1-73a72615f3e8",
    "Datastream": "urn:core:platform:civitas:datastructure:frost:e5f8dfd5-3482-83f6-acfb-a9b26efbd6a7",
    "ThingTree": "urn:core:platform:civitas:datastructure:frost:d1f142c1-f55e-808b-a287-8a25201fa2d4",
}
# Where in its storage a node writes: the fields that say it, and which of them
# a type of storage takes.
SINK_NODE_FIELDS = ("tableRef", "tableId", "port", "element", "entityTypeId")
FIELDS_OF_STORAGE = {"postgis": ("tableRef",), "frost": ("port", "element")}

errors = []


def fail(message):
    errors.append(message)


def finish(checked=0):
    if errors:
        print("Package validation FAILED:")
        for error in errors:
            print("  -", error)
        sys.exit(1)
    print(f"Package OK — {MANIFEST} + {checked} member file(s)")
    sys.exit(0)


def is_text(value):
    return isinstance(value, str) and value.strip() != ""


def as_list(value):
    return value if isinstance(value, list) else []


def load_object(path):
    """The JSON object in a file, or None after reporting why there is none."""
    try:
        with open(path, encoding="utf-8") as handle:
            value = json.load(handle)
    except (json.JSONDecodeError, UnicodeDecodeError) as error:
        fail(f"{path}: invalid JSON ({error})")
        return None
    if not isinstance(value, dict):
        fail(f"{path}: not a JSON object")
        return None
    return value


# --- The manifest -----------------------------------------------------------


def check_fields(item, required, optional, where):
    for field in required:
        if not is_text(item.get(field)):
            fail(f"{where}.{field}: must be text")
    for field in optional:
        if field in item and field != "parameters" and not isinstance(item[field], str):
            fail(f"{where}.{field}: must be text")
    for field in sorted(set(item) - set(required) - set(optional)):
        fail(f"{where}: unknown field '{field}'")


def check_key(item, longest, kind, taken, where):
    key = item.get("key")
    if not isinstance(key, str) or len(key) > longest or not SLUG.fullmatch(key):
        fail(f"{where}.key: must be lowercase letters and digits with inner hyphens, at most {longest} characters")
        return
    # Two keys that differ in their hyphens only would derive one identity.
    other = taken.setdefault((kind, key.replace("-", "")), item)
    if other is not item:
        same = other["key"] == key
        fail(f"{where}.key: " + (f"'{key}' is used twice for {kind}" if same else f"'{key}' and '{other['key']}' differ only in hyphens"))


def check_parameters(parameters, where):
    if not isinstance(parameters, list):
        fail(f"{where}: must be a list")
    for index, parameter in enumerate(as_list(parameters)):
        if isinstance(parameter, dict):
            check_fields(parameter, ("field", "label"), ("description",), f"{where}[{index}]")
        else:
            fail(f"{where}[{index}]: must be an object")


def check_manifest(manifest):
    # First and alone: a manifest in another format would fail every other rule as well.
    if manifest.get("formatVersion") != FORMAT_VERSION:
        found = f"has formatVersion {json.dumps(manifest['formatVersion'])}" if "formatVersion" in manifest else "has no formatVersion"
        fail(f"manifest.json: the package {found}, but this validator reads packages of format {FORMAT_VERSION} only")
        return

    for field in ("id", "displayName", "description", "version", "maintainer", "license"):
        if not is_text(manifest.get(field)):
            fail(f"manifest.json: {field}: must be text")
    for field in ("keywords", "members", "dependencies"):
        if not isinstance(manifest.get(field), list):
            fail(f"manifest.json: {field}: must be a list")
    if not all(isinstance(keyword, str) for keyword in as_list(manifest.get("keywords"))):
        fail("manifest.json: keywords: must be text")

    entry_type = manifest.get("type")
    if entry_type not in ("usecase", "datastructure"):
        fail("manifest.json: type: must be 'usecase' or 'datastructure'")
    if entry_type == "usecase":
        if is_text(manifest.get("id")) and not USE_CASE_ID.fullmatch(manifest["id"]):
            fail("manifest.json: id: must be urn:<publisher>:usecase:<name>")
        if not isinstance(manifest.get("domain"), str) or not DOMAIN.fullmatch(manifest["domain"]):
            fail("manifest.json: domain: must be one lower-case word")
        if not isinstance(manifest.get("dataSets"), list):
            fail("manifest.json: dataSets: must be a list")

    taken = {}
    declared = set()
    for index, data_set in enumerate(as_list(manifest.get("dataSets")) if entry_type == "usecase" else []):
        where = f"manifest.json: dataSets[{index}]"
        if not isinstance(data_set, dict):
            fail(f"{where}: must be an object")
            continue
        check_key(data_set, DATASET_KEY_MAX, "dataset", taken, where)
        check_fields(data_set, ("name",), ("key", "description"), where)
        if isinstance(data_set.get("key"), str):
            declared.add(data_set["key"])

    kinds = []
    for index, member in enumerate(as_list(manifest.get("members"))):
        where = f"manifest.json: members[{index}]"
        if not isinstance(member, dict):
            fail(f"{where}: must be an object")
            continue
        kind = member.get("kind")
        if not isinstance(kind, str) or kind not in MEMBER_FIELDS:
            fail(f"{where}.kind: must be a known kind of member")
            continue
        kinds.append(kind)
        required, optional = MEMBER_FIELDS[kind]
        check_key(member, MEMBER_KEY_MAX, kind, taken, where)
        check_fields(member, required, ("kind", "key") + optional, where)
        if "parameters" in member and "parameters" in optional:
            check_parameters(member["parameters"], f"{where}.parameters")
        # Also when the package has only one dataset: a member that lives in one names it.
        if "dataSet" in required and is_text(member.get("dataSet")) and member["dataSet"] not in declared:
            fail(f"{where}.dataSet: '{member['dataSet']}' is not declared in dataSets")

    if entry_type == "usecase" and "datastructure" not in kinds:
        fail("manifest.json: members: a use case needs at least one datastructure member")
    if entry_type == "datastructure" and kinds != ["datastructure"]:
        fail("manifest.json: members: a data structure package has exactly one member, of kind datastructure")


if not os.path.exists(MANIFEST):
    fail(f"{MANIFEST} is missing")
    finish()
manifest = load_object(MANIFEST)
if manifest is None:
    finish()
check_manifest(manifest)
# Without a valid manifest nobody knows which members there are, so its problems stand alone.
if errors:
    finish()
members = manifest["members"]


# --- The files --------------------------------------------------------------


def file_of(member):
    return f"{member['key']}.{member['kind']}.json"


def at(member):
    return f"{CORE}/{file_of(member)}"


contents = {}  # (kind, key) -> the content of the member's file
for member in members:
    if not os.path.exists(at(member)):
        fail(f"{at(member)} is missing, but the manifest has its member")
        continue
    content = load_object(at(member))
    if content is not None:
        contents[(member["kind"], member["key"])] = content
for name in sorted(set(os.listdir(CORE)) - {"manifest.json"} - {file_of(member) for member in members}):
    if name.endswith(".json"):
        fail(f"{CORE}/{name} belongs to no member of the manifest")


def of_kind(kind):
    """The members of one kind that have a readable file, each with its content."""
    return [(member, contents[(kind, member["key"])]) for member in members if (kind, member["key"]) in contents and member["kind"] == kind]


# --- The content ------------------------------------------------------------

members_by_key = {(member["kind"], member["key"]): member for member in members}


def refer(member, field, ref, kind):
    """Reports a reference that names no member the platform could bind it to."""
    if ref in FROST_PORT_STRUCTURES.values():
        fail(f"{at(member)}: {field} '{ref}' is a platform FROST structure; bundle a copy of it")
        return
    target = members_by_key.get((kind, ref)) if isinstance(ref, str) else None
    if target is None:
        fail(f"{at(member)}: {field} '{ref}' names no {kind} of the package")
    elif "dataSet" in target and "dataSet" in member and target["dataSet"] != member["dataSet"]:
        fail(f"{at(member)}: {field} '{ref}' names a {kind} of another dataset, '{target['dataSet']}'")


def class_refs(node):
    """Every '#/$defs/...' $ref inside node, in document order."""
    if isinstance(node, dict):
        ref = node.get("$ref")
        if isinstance(ref, str) and ref.startswith("#/$defs/"):
            yield ref
        for value in node.values():
            yield from class_refs(value)
    elif isinstance(node, list):
        for value in node:
            yield from class_refs(value)


def urns_in(node):
    """Every URN inside node. An $id says what a node is and refers to nothing; the styles only place the diagram."""
    if isinstance(node, str):
        if node.startswith("urn:"):
            yield node
    elif isinstance(node, list):
        for value in node:
            yield from urns_in(value)
    elif isinstance(node, dict):
        for name, value in node.items():
            if name != "x-ui-styles" and not (name == "$id" and isinstance(value, str)):
                yield from urns_in(value)


def logical_urn(urn):
    """A CORE URN without its version: urn:core:scope:owner:type:domain:name:disambiguator[:version].
    One that a platform minted has no disambiguator."""
    parts = urn.split(":")
    versioned = len(parts) == 9 or (len(parts) == 8 and parts[2] == "platform")
    return ":".join(parts[:-1]) if versioned else urn


def is_core_urn(value):
    parts = value.split(":") if isinstance(value, str) else []
    return len(parts) in (8, 9) and parts[:2] == ["urn", "core"] and all(parts[:8])


for (kind, key), content in contents.items():
    for field in FIELDS_OF_THE_MANIFEST.get(kind, ()):
        if field in content:
            fail(f"{CORE}/{key}.{kind}.json states '{field}', which belongs in the manifest or is derived")

identities = set()  # the logical $id of every structure and of each of its classes
for _, model in of_kind("datastructure"):
    classes = model.get("$defs")
    for node in [model, *(classes.values() if isinstance(classes, dict) else ())]:
        if isinstance(node, dict) and isinstance(node.get("$id"), str):
            identities.add(logical_urn(node["$id"]))

structure_owners = {}  # logical $id -> the key of the first structure that states it
for member, model in of_kind("datastructure"):
    where = at(member)
    identity = model.get("$id")
    if not is_core_urn(identity):
        fail(f"{where}: $id '{identity}' is not a CORE URN")
    else:
        owner = structure_owners.setdefault(logical_urn(identity), member["key"])
        if owner != member["key"]:
            fail(f"{where}: datastructure '{owner}' has the same $id '{identity}'")
    if not is_text(model.get("title")):
        fail(f"{where}: a structure needs a title, which is its display name")
    classes = model.get("$defs")
    classes = classes if isinstance(classes, dict) else {}
    for ref in dict.fromkeys(class_refs(model)):
        if ref.split("/")[2] not in classes:
            fail(f"{where}: '{ref}' names no class of the structure")
    # The copy of a structure gets an identity of its own, and an install refuses a
    # package in which this reference would go on naming the original.
    for ref in dict.fromkeys(urns_in(model)):
        if logical_urn(ref.split("#")[0]) in identities:
            fail(f"{where}: '{ref}' names a structure of the package, but an install binds no reference inside a structure")

for member, mapping in of_kind("mapping"):
    if not isinstance(mapping.get("fields"), dict):
        fail(f"{at(member)}: field 'fields' is missing or not an object")
    for side in ("source", "target"):
        refer(member, side, mapping.get(side), "datastructure")


def check_part_key(part, place, keys):
    """The key of an API call or a table. keys: those of the ones before it in the same member."""
    key = part.get("key")
    if not isinstance(key, str) or len(key) > MEMBER_KEY_MAX or not SLUG.fullmatch(key):
        fail(f"{place}.key: must be lowercase letters and digits with inner hyphens, at most {MEMBER_KEY_MAX} characters")
    elif key in keys:
        fail(f"{place}.key: '{key}' is used twice")
    keys.append(key)


def check_api_call(member, call, place, keys):
    check_part_key(call, place, keys)
    if "id" in call:
        fail(f"{place}.id: belongs to one instance, a package names an API call by its key")
    if "dataStructureVersionId" in call:
        fail(f"{place}.dataStructureVersionId: belongs to one instance, a package names the structure by its key as element")
    if "element" in call:
        refer(member, "element", call["element"], "datastructure")


api_call_keys = {}  # key of a datasource -> the keys of its API calls
for member, source in of_kind("datasource"):
    where = at(member)
    if not is_text(source.get("connectionType")):
        fail(f"{where}: field 'connectionType' is missing")
    if "element" in source:
        refer(member, "element", source["element"], "datastructure")
    keys = api_call_keys.setdefault(member["key"], [])
    if "apiCalls" in source and not isinstance(source["apiCalls"], list):
        fail(f"{where}: apiCalls: must be a list")
    for index, call in enumerate(as_list(source.get("apiCalls"))):
        if isinstance(call, dict):
            check_api_call(member, call, f"{where}: apiCalls[{index}]", keys)
        else:
            fail(f"{where}: apiCalls[{index}]: must be an object")


def check_table(member, table, place, keys, names):
    for field in sorted(set(table) - {"key", "name", "element"}):
        fail(f"{place}: unknown field '{field}'")
    check_part_key(table, place, keys)
    name = table.get("name")
    if not isinstance(name, str) or not TABLE_NAME.fullmatch(name):
        fail(f"{place}.name: must start with a letter or underscore, followed by letters, digits and underscores")
    elif len(name) > TABLE_NAME_MAX:
        fail(f"{place}.name: must have at most {TABLE_NAME_MAX} characters")
    elif name.lower() in names:
        fail(f"{place}.name: '{name}' is used twice, the database ignores the case")
    if is_text(table.get("element")):
        refer(member, "element", table["element"], "datastructure")
    else:
        fail(f"{place}.element: must be text")
    names.append(str(name).lower())


storage_types = {}  # key of a datasink -> its type of storage
table_keys = {}  # key of a datasink -> the keys of its tables
storage_owners = {}  # (dataset, type of storage) -> the key of the first datasink of it
for member, sink in of_kind("datasink"):
    where, storage = at(member), sink.get("connectionType")
    if storage not in tuple(FIELDS_OF_STORAGE):
        fail(f"{where}: connectionType: must be 'postgis' or 'frost'")
        continue
    known = {"$schema", "connectionType", *FIELDS_OF_THE_MANIFEST["datasink"], *(("tables",) if storage == "postgis" else ())}
    for field in sorted(set(sink) - known):
        fail(f"{where}: unknown field '{field}'")
    # The platform keeps one storage of a type per dataset and refuses a package with a second one.
    owner = storage_owners.setdefault((member["dataSet"], storage), member["key"])
    if owner != member["key"]:
        fail(f"{where}: dataset '{member['dataSet']}' has a {storage} datasink already, '{owner}'")
    storage_types[member["key"]] = storage
    keys, names = table_keys.setdefault(member["key"], []), []
    if storage == "postgis" and not isinstance(sink.get("tables"), list):
        fail(f"{where}: tables: must be a list")
    for index, table in enumerate(as_list(sink.get("tables")) if storage == "postgis" else []):
        if isinstance(table, dict):
            check_table(member, table, f"{where}: tables[{index}]", keys, names)
        else:
            fail(f"{where}: tables[{index}]: must be an object")


def require_table(member, holder):
    """A table is named by its key inside the datasink that sinkRef names next to it."""
    sink_ref = str(holder.get("sinkRef"))
    # A datasink that is not in the package, or that cannot be read, is reported already.
    if sink_ref in table_keys and holder["tableRef"] not in table_keys[sink_ref]:
        fail(f"{at(member)}: tableRef '{holder['tableRef']}' names no table of datasink '{sink_ref}'")


def check_source_node(member, node):
    """What a node reads."""
    where = f"{at(member)}: source node '{node.get('label') or node.get('id')}'"
    source_ref = str(node.get("sourceRef"))
    if not node.get("sourceRef"):
        fail(f"{where} names no data source, its sourceRef is missing")
    elif node.get("apiCallRef"):
        # An API call is named by its key inside the datasource that sourceRef names next to it.
        # A datasource that is not in the package, or that cannot be read, is reported already.
        if source_ref in api_call_keys and node["apiCallRef"] not in api_call_keys[source_ref]:
            fail(f"{at(member)}: apiCallRef '{node['apiCallRef']}' names no API call of datasource '{source_ref}'")
    # A dataset does not release with a node that leaves open which answer of its source it reads.
    elif contents.get(("datasource", source_ref), {}).get("connectionType") == "http":
        fail(f"{where} names no API call, its apiCallRef is missing")


def check_sink_node(member, node, target):
    """Where a node writes. target: what the last mapping before it writes, if there is one."""
    where = f"{at(member)}: sink node '{node.get('label') or node.get('id')}'"
    if not node.get("sinkRef"):
        fail(f"{where} names no data sink, its sinkRef is missing")
    storage = storage_types.get(str(node.get("sinkRef")))
    if storage is None:
        return
    extra = [field for field in SINK_NODE_FIELDS if node.get(field) and field not in FIELDS_OF_STORAGE[storage]]
    if extra:
        fail(f"{where} states {', '.join(extra)}, which a {storage} data sink does not take")
    # A dataset does not release with a node that leaves open where it writes.
    if storage == "postgis" and node.get("tableRef"):
        require_table(member, node)
    elif storage == "postgis":
        fail(f"{where} names no table, its tableRef is missing")
    elif node.get("port") not in tuple(FROST_PORT_STRUCTURES):
        fail(f"{where} needs a port for FROST, one of {', '.join(FROST_PORT_STRUCTURES)}")
    # A mapped flow takes its match keys from the element, so it must be what the last mapping writes.
    if storage == "frost" and target and node.get("element") != target:
        fail(f"{where} must name the last mapping's target '{target}' as its element, or the release cannot find the match keys")


for member, model in of_kind("pipeline"):
    if not isinstance(model.get("nodes"), list):
        fail(f"{at(member)}: field 'nodes' is not a list")
        continue
    nodes = [node for node in model["nodes"] if isinstance(node, dict)]
    # Pipelines are linear, so the last mapping in the list is the last one the data passes.
    mapping_refs = [node.get("mappingRef") for node in nodes if node.get("kind") == "mapping"]
    last = mapping_refs[-1] if mapping_refs else None
    target = contents.get(("mapping", last), {}).get("target") if isinstance(last, str) else None
    for node in nodes:
        for field, kind in NODE_REFERENCES:
            if node.get(field):
                refer(member, field, node[field], kind)
        if node.get("kind") == "source":
            check_source_node(member, node)
        if node.get("kind") == "sink":
            check_sink_node(member, node, target)


# --- Geo members, per dataset, the way a release checks them ------------------


def check_text(content, field, where, longest=None):
    """An optional field that has to be text if it is there."""
    if field in content and not (isinstance(content[field], str) and (longest is None or len(content[field]) <= longest)):
        fail(f"{where}: {field} must be text" + (f" of at most {longest} characters" if longest else ""))


def check_unique_name(member, pattern, taken, rule):
    name = member["name"]
    if not pattern.fullmatch(name):
        fail(f"{at(member)}: name '{name}' {rule}")
    if (member["dataSet"], name) in taken:
        fail(f"{at(member)}: name '{name}' is used twice")
    taken.add((member["dataSet"], name))


standards, slugs, names = {}, set(), set()
for member, api in of_kind("api"):
    where = at(member)
    slug, standard = api.get("slug"), api.get("standard")
    if not isinstance(slug, str) or len(slug) > 32 or not SLUG.fullmatch(slug):
        fail(f"{where}: slug must be lowercase letters and digits with inner hyphens, at most 32 characters")
    elif slug in RESERVED_API_SLUGS:
        fail(f"{where}: slug '{slug}' is reserved by the platform")
    elif (member["dataSet"], slug) in slugs:
        fail(f"{where}: slug '{slug}' is used twice")
    else:
        slugs.add((member["dataSet"], slug))
    if not isinstance(standard, str) or standard.upper() not in API_STANDARDS:
        fail(f"{where}: standard must be one of {', '.join(API_STANDARDS)}")
    else:
        standards.setdefault(member["dataSet"], []).append(standard.upper())
    check_text(member, "description", where, 150)
    check_text(api, "version", where, 32)

for member, style in of_kind("style"):
    check_unique_name(member, STYLE_NAME, names, "may contain only letters, digits, underscores and hyphens")
    if not is_text(style.get("sldContent")):
        fail(f"{at(member)}: field 'sldContent' is missing")

names = set()
for member, layer in of_kind("layer"):
    where = at(member)
    check_unique_name(member, LAYER_NAME, names, "may contain only letters, digits, underscores and hyphens and must not start with a digit")
    refer(member, "sinkRef", layer.get("sinkRef"), "datasink")
    if "tableRef" in layer:
        require_table(member, layer)
    else:
        fail(f"{where} names no table, its tableRef is missing")
    for field in ("title", "geometryColumnRef", "crs"):
        check_text(layer, field, where)
    check_text(layer, "cqlFilter", where, 500)
    if "defaultStyleRef" in layer:
        refer(member, "defaultStyleRef", layer["defaultStyleRef"], "style")
    for field in ("alternativeStyleRefs", "attribute", "keywords"):
        values = layer.get(field, [])
        if not isinstance(values, list) or not all(isinstance(value, str) for value in values):
            fail(f"{where}: {field} must be a list of strings")
        elif field == "alternativeStyleRefs":
            for value in values:
                refer(member, field, value, "style")
    for field in ("nativeBoundingBox", "latLonBoundingBox"):
        if field in layer and not isinstance(layer[field], dict):
            fail(f"{where}: {field} must be an object")
    if ("nativeBoundingBox" in layer) != ("latLonBoundingBox" in layer):
        fail(f"{where}: nativeBoundingBox and latLonBoundingBox must be set together or both be left out")

for data_set in manifest.get("dataSets") or []:
    key = data_set["key"]
    served = standards.get(key, [])
    sink_types = {str(sink.get("connectionType")).lower() for member, sink in of_kind("datasink") if member["dataSet"] == key}
    if served.count("OWS") > 1:
        fail(f"dataset '{key}': a dataset serves at most one OWS api")
    if "OWS" in served and "postgis" not in sink_types:
        fail(f"dataset '{key}': an OWS api needs a bundled PostGIS data sink to serve")
    if "STA" in served and "frost" not in sink_types:
        fail(f"dataset '{key}': an STA api needs a bundled FROST data sink to serve")
    if "OWS" not in served and any(member["dataSet"] == key for member, _ in of_kind("layer")):
        fail(f"dataset '{key}': layers need an OWS api that serves them")


# --- Demo data --------------------------------------------------------------


def deref(node, root, where):
    """Follow a bundle-internal '#/...' $ref; returns the node itself otherwise."""
    if not isinstance(node, dict):
        return {}
    ref = node.get("$ref")
    if not isinstance(ref, str):
        return node
    if not ref.startswith("#/"):
        fail(f"{where}: cannot follow external $ref '{ref}'")
        return {}
    target = root
    for segment in ref[2:].split("/"):
        if not isinstance(target, dict) or segment not in target:
            fail(f"{where}: $ref '{ref}' does not resolve")
            return {}
        target = target[segment]
    return target if isinstance(target, dict) else {}


def check_label(label, where):
    """A label ends up in a name of at most 200 characters, together with the dataset's name."""
    if not is_text(label) or len(label) > LABEL_MAX:
        fail(f"{where}: label must be text of 1 to {LABEL_MAX} characters")


def check_table(simulation, source, where):
    """A SQL scenario has no streams: a table is one shape. The generator owns its lifetime."""
    if source.get("connectionType") != "sql":
        fail(f"{where}: a SQL scenario needs a SQL datasource, but '{simulation['sourceRef']}' is '{source.get('connectionType')}'")
    elif not is_text(source.get("table")):
        fail(f"{where}: datasource '{simulation['sourceRef']}' names no table to fill")
    table = simulation.get("table")
    columns = table.get("columns") if isinstance(table, dict) else None
    if not isinstance(columns, dict) or not columns:
        fail(f"{where}: a SQL scenario must declare its table columns")
        return []
    if table.get("primaryKey") and table["primaryKey"] not in columns:
        fail(f"{where}: primaryKey '{table['primaryKey']}' is not among the declared columns")
    if not isinstance(simulation.get("maxRows"), (int, float)):
        fail(f"{where}: needs maxRows - every pipeline run re-reads the whole table")
    if "label" in simulation:
        check_label(simulation["label"], where)
    fields = simulation.get("fields")
    if not isinstance(fields, dict) or not fields:
        fail(f"{where}: needs a non-empty fields object")
        return []
    # A name that is not a column fills nothing.
    for name in fields:
        if name not in columns:
            fail(f"{where}: field '{name}' is not a declared column of the table")
    return [{"name": "Tabelle", "fields": fields}]


def check_topic(simulation, source, where):
    """The streams publish where the source listens: on its topic, or one level below a wildcard."""
    topics = source.get("topics")
    subscription = topics[0] if isinstance(topics, list) and topics and isinstance(topics[0], str) else None
    base = simulation.get("topicBase")
    if not is_text(base):
        fail(f"{where}: field 'topicBase' is missing")
    elif subscription is None:
        fail(f"{where}: datasource '{simulation['sourceRef']}' declares no MQTT topics to publish into")
    elif subscription not in (base, f"{base}/+", f"{base}/#"):
        fail(f"{where}: topicBase '{base}' does not match the datasource subscription '{subscription}'")
    streams = [stream for stream in as_list(simulation.get("streams")) if isinstance(stream, dict)]
    if not streams:
        fail(f"{where}: needs a non-empty streams array")
    for stream in streams:
        if "label" in stream:
            check_label(stream["label"], f"{where}, stream '{stream.get('name')}'")
    return streams


def check_simulation(member, simulation):
    """Field paths must exist in the message class, and every required property,
    top-level and of every object a path steps into, must be produced."""
    where = at(member)
    for field in ("sourceRef", "messageClass"):
        if not is_text(simulation.get(field)):
            fail(f"{where}: field '{field}' is missing")
            return
    source = contents.get(("datasource", simulation["sourceRef"]))
    if source is None:
        fail(f"{where}: sourceRef '{simulation['sourceRef']}' names no datasource of the package")
        return
    element = source.get("element")
    structure = contents.get(("datastructure", element)) if isinstance(element, str) else None
    if structure is None:
        fail(f"{where}: datasource '{simulation['sourceRef']}' names no structure as its element")
        return
    cadence = simulation.get("cadence", "interval")
    is_sql = simulation.get("transport") == "sql"
    if cadence not in ("interval", "fillToLimit"):
        fail(f"{where}: cadence must be 'interval' or 'fillToLimit', got {cadence!r}")
    elif cadence == "fillToLimit" and not is_sql:
        fail(f"{where}: cadence 'fillToLimit' is SQL only - a broker keeps no rows to fill")
    units = check_table(simulation, source, where) if is_sql else check_topic(simulation, source, where)

    pointer = simulation["messageClass"]
    if pointer != "#" and not pointer.startswith("#/"):
        fail(f"{where}: messageClass must be '#' or a '#/...' JSON pointer")
        return
    message_class = deref(structure if pointer == "#" else {"$ref": pointer}, structure, where)
    message_class = deref(message_class, structure, where)
    if not message_class:
        return

    for unit in units:
        unit_name = unit.get("name", "?")
        covered = set()
        for path, spec in (unit.get("fields") or {}).items():
            generator = spec.get("kind") if isinstance(spec, dict) else None
            if generator not in GENERATOR_KINDS:
                fail(f"{where}: stream '{unit_name}' field '{path}' has unknown generator kind '{generator}'")
                continue
            for operand in GENERATOR_KINDS[generator]:
                if operand not in spec:
                    fail(f"{where}: stream '{unit_name}' field '{path}' ({generator}) is missing '{operand}'")
            node = message_class
            walked = ""
            for segment in path.split("."):
                walked = f"{walked}.{segment}" if walked else segment
                properties = node.get("properties")
                if not isinstance(properties, dict) or segment not in properties:
                    fail(f"{where}: field '{path}' — '{walked}' is not a property of {pointer}")
                    break
                covered.add(walked)
                node = deref(properties[segment], structure, f"{where}: {walked}")

        def require_covered(node, prefix):
            for required in as_list(node.get("required")):
                full = f"{prefix}.{required}" if prefix else str(required)
                if not any(path == full or path.startswith(full + ".") for path in covered):
                    fail(f"{where}: stream '{unit_name}' does not produce required field '{full}' of {pointer}")

        require_covered(message_class, "")
        properties = message_class.get("properties")
        for parent in sorted(path for path in covered if "." not in path):
            if any(path.startswith(parent + ".") for path in covered):
                require_covered(deref(properties[parent], structure, where), parent)


for member, simulation in of_kind("simulation"):
    check_simulation(member, simulation)


# --- A data structure on its own ----------------------------------------------

if manifest["type"] == "datastructure":
    for member, model in of_kind("datastructure"):
        if model.get("$id") != manifest["id"]:
            fail(f"{at(member)}: $id '{model.get('$id')}' does not match the entry id '{manifest['id']}'")

finish(len(members))
`
