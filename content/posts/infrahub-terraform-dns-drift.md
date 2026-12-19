---
title: 'Infrahub as Source of Truth for Terraform and DNS, Measured'
excerpt: 'We used Infrahub as the source of truth for 132 DNS records and timed each change from a new branch to an applied OpenTofu change: under a minute, whether it touched 1 record or 100. Then we edited DNS by hand to see which tool noticed.'
category:
  name: 'Terraform'
  slug: 'terraform'
date: '2026-12-21'
publishedAt: '2026-12-21T07:07:00Z'
updatedAt: '2026-12-21T07:07:00Z'
readingTime: '14 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Terraform
  - OpenTofu
  - Infrahub
  - DNS
  - Drift Detection
  - IaC
  - Networking
---

We tested whether [Infrahub](https://github.com/opsmill/infrahub), the open source infrastructure data platform from OpsMill, can be the source of truth for DNS that OpenTofu deploys. We modeled 120 servers and 132 DNS records in it, generated OpenTofu JSON, and applied it to a local PowerDNS server.

We timed 21 changes from a new Infrahub branch to a finished `tofu apply`. The median was 42 seconds for 1 record and 50 seconds for 100, and about half of each run was Infrahub checking the change before the merge. Then we edited DNS by hand to see which tool noticed.

Our take: the review is the real win, and worth the heavy stack if you build a few things around it. Wait for the whole check pipeline before you merge, poll for fresh artifacts after it, and compare Infrahub with the live DNS server yourself.

```github
The-DevOps-Daily/infrahub-terraform-dns-drift
```

## Key numbers

|                                             | Result                            |
| ------------------------------------------- | --------------------------------- |
| 1 record, branch to applied change (median) | 41.7 s                            |
| 100 records, same (median)                  | 50.1 s                            |
| Checks before the merge (median, all runs)  | 22.8 s                            |
| Empty DNS answers during a 100-record apply | 408 to 886 ms, first to last      |
| Hand edits caught: `tofu plan` vs our check | changed and deleted only vs all 4 |
| Infrahub stack, idle                        | 8 containers, 6.1 GiB             |

One 8 vCPU / 16 GB host ran Infrahub 1.12.6 Community, OpenTofu 1.13.11 and PowerDNS 5.0.11, with 7 measured runs per size.

## What we built

Everything runs on one host:

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "Branch", "sub": "re-IP N servers", "icon": "branch", "tone": "violet" },
    { "label": "Proposed change", "sub": "4 checks", "icon": "check", "tone": "blue" },
    { "label": "Merge", "sub": "into main", "icon": "gear", "tone": "slate" },
    { "label": "Artifacts", "sub": "zone JSON on main", "icon": "box", "tone": "amber" },
    { "label": "tofu apply", "sub": "PowerDNS provider", "icon": "rocket", "tone": "green" },
    { "label": "PowerDNS", "sub": "answers dig", "icon": "server", "tone": "green" }
  ]
}
```

Infrahub runs from its official Docker Compose file. Next to it we added PowerDNS as the DNS target and a plain HTTP Git server that holds the transform.

PowerDNS caching is off, so a `dig` right after an apply shows the database; with default cache settings you would also wait for the cache. The small estate keeps the focus on Infrahub's pipeline:

| Object       | Count                                              |
| ------------ | -------------------------------------------------- |
| Sites        | 3 (fra, ams, nyc)                                  |
| Servers      | 120 (40 per site: web, app, db, cache)             |
| IP addresses | 120                                                |
| Services     | 12                                                 |
| DNS zones    | 3 (`fra.lab.test`, `ams.lab.test`, `nyc.lab.test`) |
| DNS records  | 132 (120 A, 12 CNAME)                              |

## The model: an A record points at an IP address object

In our schema, an A record has no address string. It points at the same IP address object that the server uses as its primary IP:

```yaml
- name: DnsRecord
  namespace: Lab
  human_friendly_id: ['zone__name__value', 'name__value', 'type__value']
  attributes:
    - name: name
      kind: Text
    - name: type
      kind: Text
      default_value: A
    - name: ttl
      kind: Number
      optional: true
  relationships:
    - name: zone
      peer: LabDnsZone
      identifier: zone__records
      cardinality: one
      kind: Parent
    - name: address
      peer: LabIPAddress # the same object the server points at
      cardinality: one
      optional: true
      kind: Attribute
```

So moving servers to a new subnet is one edit per server, and the DNS record follows with no second place to forget. Every benchmark change is that kind of edit: N records means N IP address objects changed in one branch.

The zone inherits from `CoreArtifactTarget`, so Infrahub generates an artifact for each zone. A group called `dns_zones` holds the 3 zones and is the artifact's target list.

## From Infrahub data to OpenTofu JSON

A Python transform turns each zone into OpenTofu JSON, and an artifact definition runs it for every zone in a group. [Infrahub's docs](https://docs.infrahub.app/artifacts/overview) pair a GraphQL query with a Jinja2 template or a Python class. We picked Python because OpenTofu reads JSON, and building a dict is simpler than templating JSON.

An abbreviated version (the full one in the repo also handles TXT records and missing addresses):

```python
def tf_literal(text):
    # strings in *.tf.json are templates: "$${" and "%%{" render as a literal "${" and "%{"
    return text.replace("${", "$${").replace("%{", "%%{")


class ZoneTerraform(InfrahubTransform):
    query = "zone_records"

    async def transform(self, data):
        zone = data["LabDnsZone"]["edges"][0]["node"]
        fqdn = check_name(zone["name"]["value"], "zone").rstrip(".") + "."
        zkey = tf_key(zone["name"]["value"])  # only [a-zA-Z0-9_]
        records = {}
        for edge in zone["records"]["edges"]:
            rec = edge["node"]
            name = check_name(rec["name"]["value"], "record name")  # DNS labels only
            rtype = rec["type"]["value"]
            if rtype == "A":
                addr = rec["address"]["node"]["address"]["value"]   # "10.1.0.12/24"
                values = [str(ipaddress.ip_interface(addr).ip)]
            elif rtype == "CNAME":
                values = [check_name(rec["target"]["value"], "CNAME target").rstrip(".") + "."]
            else:
                continue
            records[tf_key(f"{zkey}__{name}__{rtype}")] = {
                "zone": "${powerdns_zone.%s.name}" % zkey,
                "name": tf_literal(f"{name}.{fqdn}"),
                "type": rtype,
                "ttl": int(rec["ttl"]["value"] or zone["default_ttl"]["value"]),
                "records": [tf_literal(v) for v in values],
            }
        return {"resource": {
            "powerdns_zone": {zkey: {"name": tf_literal(fqdn), "kind": "Native",
                                     "nameservers": [tf_literal(f"ns1.{fqdn}")]}},
            # sorted keys keep the artifact byte-stable, so its checksum only changes with a record
            "powerdns_record": dict(sorted(records.items())),
        }}
```

### Escape every value from the source of truth

OpenTofu evaluates `${...}` and `%{...}` inside `.tf.json` strings, so anyone who can edit a record could inject an expression into your config. Every string value goes through `tf_literal()`, record types are an allowlist, resource keys go through `tf_key()`, and TTLs are cast to integers.

`check_name()` uses `fullmatch()` to reject control characters, including a trailing newline, and anything that is not a plain DNS label. A repo test shows a `${file(...)}` TXT value rendered literally and a CNAME target with `${` rejected.

### Registering the artifact

The repository's `.infrahub.yml` registers the query, the transform and the artifact definition:

```yaml
python_transforms:
  - name: zone_terraform
    class_name: ZoneTerraform
    file_path: transforms/zone_terraform.py
    watch:
      files: [] # this transform depends on nothing but its own file

artifact_definitions:
  - name: zone_terraform
    artifact_name: zone-terraform
    parameters:
      zone: name__value
    content_type: application/json
    targets: dns_zones
    transformation: zone_terraform
```

The `watch` key is easy to miss. [Infrahub does not read your Python imports](https://docs.infrahub.app/transformations/python), so without it a Python transform regenerates its artifacts on every commit to the repository.

### The first deploy

We added the Git repository to Infrahub as a read-only repository. All 3 zone artifacts were ready 75 seconds later, without a manual trigger.

The deploy step fetches each zone artifact from `main` through the storage API, writes it as `zone_<name>.tf.json` next to a `providers.tf`, and runs `tofu apply`. The first apply created 135 resources in 2.2 seconds.

## What a change looks like in review

A proposed change shows the data change and the OpenTofu diff it causes in one place, before anything is deployed, and nobody writes the config by hand. We opened one that moves three web servers between subnets. The Data tab shows each IP address object's old and new value:

![Infrahub Data tab: three IP addresses, old and new](../../public/images/posts/infrahub-terraform-dns-drift/proposed-change-data-diff.webp)

The Artifacts tab shows the effect on the `fra.lab.test` zone file, without the other 41 records in the zone:

![Infrahub Artifacts tab: zone JSON diff with three A records changed](../../public/images/posts/infrahub-terraform-dns-drift/proposed-change-artifact-diff.webp)

The Checks tab lists the four checks the pipeline ran:

![Infrahub Checks tab: all four checks passed](../../public/images/posts/infrahub-terraform-dns-drift/proposed-change-checks.webp)

## A change took under a minute at every size

The median from branch to applied change stayed under a minute for 1, 10 and 100 records. The review pipeline set the pace.

### How the benchmark runs

The script acts like an automation pipeline with no human in it:

1. Create a branch, change the IP address of N random servers (seeded, so a run can be repeated), and open a proposed change into `main`.
2. Wait until at least four checks completed and every task Infrahub started for the branch (up to 200) is final, still true 5 seconds later. Those 5 seconds are not in the totals, and a check that is not a success fails the run.
3. Merge and wait for the branch to show `MERGED`.
4. Poll the zone artifacts on `main` until each affected zone has a new checksum and holds every new address.
5. Fetch all 3 zone artifacts and run `tofu apply`.
6. Resolve every changed name against PowerDNS. Every name had its new address on the first try, within 0.25 s, also not in the totals.

After one warm-up run we ran 7 rounds of N = 1, 10 and 100 in a fixed rotation, each run starting from the addresses the last one left. All 21 runs succeeded and all 84 checks passed. The summary script refuses results from mixed code versions.

```chart
{
  "type": "dots",
  "title": "Branch to applied change, every run",
  "unit": "s",
  "caption": "7 measured runs per size after 1 warm-up run. Infrahub 1.12.6 Community, OpenTofu 1.13.11, PowerDNS 5.0.11, one 8 vCPU / 16 GB host. The line marks the median. The 5-second pre-merge confirmation wait is excluded.",
  "series": [
    { "name": "1 record", "samples": [58.2, 31.0, 41.5, 34.1, 44.9, 48.7, 41.7], "median": 41.7 },
    { "name": "10 records", "samples": [38.8, 44.2, 44.4, 45.2, 48.4, 44.2, 38.2], "median": 44.2 },
    { "name": "100 records", "samples": [50.1, 48.9, 44.8, 58.9, 60.3, 53.7, 46.5], "median": 50.1 }
  ]
}
```

The stages are medians (min to max) in seconds. Totals are medians of each run's total, so the rows do not add up exactly.

| Stage                            | 1 record            | 10 records          | 100 records         |
| -------------------------------- | ------------------- | ------------------- | ------------------- |
| Branch + edits + proposed change | 3.3 (2.0 to 8.0)    | 3.5 (2.3 to 5.4)    | 6.8 (5.7 to 11.7)   |
| Checks                           | 23.2 (15.9 to 32.8) | 22.6 (19.4 to 24.1) | 22.8 (20.3 to 29.4) |
| Merge                            | 6.7 (5.6 to 8.2)    | 6.8 (4.6 to 9.5)    | 8.2 (6.8 to 9.6)    |
| Artifacts regenerated on `main`  | 7.1 (5.2 to 8.2)    | 8.4 (5.6 to 10.6)   | 7.7 (5.4 to 10.8)   |
| Fetch + `tofu apply`             | 2.5 (1.9 to 4.4)    | 2.6 (2.2 to 4.4)    | 3.5 (3.3 to 5.4)    |
| Total, branch to applied         | 41.7 (31.0 to 58.2) | 44.2 (38.2 to 48.4) | 50.1 (44.8 to 60.3) |

`tofu apply` alone took a median of 2.1 seconds for 1 record and 3.1 seconds for 100.

### 100 times the records cost 20% more time

Going from 1 record to 100 added 8.4 seconds to the median. It came from writing 100 updates to the branch (4.3 s against 0.7 s for one), a slightly slower merge and a second more of `tofu apply`.

The check-stage medians stayed between 22.6 and 23.2 seconds. With 7 runs per size that is a similar range, not proof they are equal. Every 1-record run also touched one zone, while larger runs touched all three.

### The checks are half of every run

Across all 21 runs the median check stage was 22.8 s, between 38% and 60% of the run. The four checks overlapped:

| Check                | Time in the benchmark runs |
| -------------------- | -------------------------- |
| Data Integrity       | about 0.1 s                |
| Schema Integrity     | about 0.1 s                |
| Repository Validator | median 3.9 s               |
| Artifact Validator   | median 5.9 s               |

From the first check starting to the last one finishing took a median of 17 to 19 seconds per size; we did not trace the rest. The totals are machine time only, and a person reading the diff takes far longer than 23 seconds.

## Our first benchmark merged before validation finished

Infrahub accepted our merges while the checks were still running. Our first version of step 2 waited for every check that existed on the proposed change, plus 3 seconds in case a new one appeared.

In both trial runs, only Data Integrity had completed by then. Schema Integrity started 11.7 and 8.6 seconds after it finished.

```diagram
{
  "type": "branch",
  "title": "The first benchmark's merge, in both trial runs",
  "nodes": [
    { "label": "Data Integrity completes", "sub": "the only check so far", "icon": "check", "tone": "blue" },
    { "label": "3-second wait", "sub": "no new check yet", "icon": "gear", "tone": "slate" },
    { "label": "Merge accepted", "sub": "admin API token", "icon": "branch", "tone": "amber" },
    { "label": "Artifact validation", "sub": "runs into the merge", "icon": "activity", "tone": "red" }
  ],
  "branch": [
    { "label": "1-record trial: MERGE_IN_PROGRESS, only two checks", "variant": "bad" },
    { "label": "100-record trial: BRANCH_ALREADY_MERGED, Artifact Validator failed", "variant": "bad" }
  ]
}
```

Both merges used the initial admin API token and default settings; we did not test a non-admin account or an approval policy.

In the 1-record trial, the artifact validation hit the merge in progress. In the 100-record trial, artifact tasks tried to write to the merged, frozen branch, and the Artifact Validator that started 10 seconds after the merge failed.

Nothing visible broke: the merged data, the regenerated artifacts on `main` and the DNS answers were all correct. But the review had not finished, and the failed check showed up after the merge.

### The fix made the check stage longer

Step 2 now waits for the whole pipeline. The early-merging 100-record trial had "finished" its checks in 12.3 s, while a fixed 100-record trial took 27.8 s.

If you automate merges, go further: check the names of the checks you expect, not only their count, and require a success for each.

### No event says the artifacts are fresh

[Infrahub documents](https://docs.infrahub.app/artifacts/overview) that no event fires when the artifacts on `main` finish regenerating. The `infrahub.branch.merged` event only means Infrahub tried to queue the regeneration.

Step 4 of our benchmark proves the artifacts are fresh, but not that the deployed file is byte for byte the reviewed one. For that, the docs describe comparing the checksum from the proposed change's artifact check with the one on `main`, a step our demo skips.

## Replacing records leaves short DNS gaps

The name we watched returned empty answers during every apply. With the `pan-net/powerdns` provider (1.5.0), a new address or TTL forces a replacement: OpenTofu deletes the record and creates it again.

`tofu apply` reported every change that way, for example `Resources: 100 added, 0 changed, 100 destroyed.`

```diagram
{
  "type": "flow",
  "title": "Answers for one changed name during an apply",
  "nodes": [
    { "label": "Old address", "sub": "before the delete", "icon": "check", "tone": "slate", "status": "ok" },
    { "label": "Empty answers", "sub": "NXDOMAIN or no A record", "icon": "globe", "tone": "red", "status": "down" },
    { "label": "New address", "sub": "after the create", "icon": "check", "tone": "green", "status": "ok" }
  ]
}
```

While the deploy runs, the benchmark resolves one changed name in a loop (a query, then a 10 ms pause) and counts empty answers:

| Records changed | Runs with empty answers | Empty answers per run | First to last empty answer |
| --------------- | ----------------------- | --------------------- | -------------------------- |
| 1               | 7 of 7                  | 1 to 2                | 0 to 16 ms                 |
| 10              | 7 of 7                  | 1 to 7                | 0 to 83 ms                 |
| 100             | 7 of 7                  | 27 to 61              | 408 to 886 ms (median 550) |

No query returned an unexpected address, which is consistent with the gap between a delete and its create. We watched one name per run and did not trace the order of operations, so we cannot say why the gap grew with larger changes.

For a busy production name, a client that asks during the gap gets an empty answer, and resolvers can cache it for the zone's negative TTL. It happens in the deploy step, downstream of Infrahub, and we did not test a fix.

## Drift: `tofu plan` missed a record added by hand

`tofu plan` caught a changed and a deleted record, missed a record added by hand, and planned to push a hand edit of the generated file. Our roughly 60-line `drift_check.py` caught all four.

Nothing in our setup compared Infrahub with the live DNS server. So we made scripted edits outside Infrahub, like a hurried fix, and ran two detectors. `tofu plan` compares the generated files with state refreshed from PowerDNS, and `drift_check.py` compares the artifacts with both:

```diagram
{
  "type": "graph",
  "title": "What each detector compares",
  "columns": [
    [
      { "id": "art", "label": "Infrahub artifacts", "sub": "on main, with MD5", "icon": "box", "tone": "amber" }
    ],
    [
      { "id": "dc", "label": "drift_check.py", "sub": "about 60 lines", "icon": "check", "tone": "blue", "detail": "Compares the artifacts on main with the PowerDNS zones through its API, and the local *.tf.json files with the artifact checksums." },
      { "id": "plan", "label": "tofu plan", "sub": "-detailed-exitcode", "icon": "gear", "tone": "violet", "detail": "Never reads Infrahub. It only sees records in its state, so a record added by hand is not its business." }
    ],
    [
      { "id": "files", "label": "zone_*.tf.json", "sub": "local files", "icon": "box", "tone": "slate" },
      { "id": "pdns", "label": "PowerDNS", "sub": "live zones", "icon": "server", "tone": "green" }
    ]
  ],
  "edges": [
    ["art", "dc", "fetch"],
    ["dc", "files", "checksum"],
    ["dc", "pdns", "API"],
    ["plan", "files", "desired"],
    ["plan", "pdns", "refresh"]
  ]
}
```

| Drift                                                  | `tofu plan`                                   | `drift_check.py`                   |
| ------------------------------------------------------ | --------------------------------------------- | ---------------------------------- |
| `fra-web-03` repointed to `192.0.2.66` in PowerDNS     | Caught: replace, back to `10.1.0.12`          | Caught: CHANGED                    |
| `ams-db-02` deleted in PowerDNS                        | Caught: create                                | Caught: MISSING                    |
| `debug-tmp.fra.lab.test` added in PowerDNS             | **Missed**: not in state, so not its business | Caught: EXTRA                      |
| TTL of `nyc-app-01` edited to 60 in the generated file | **Plans to push it**: TTL 60 to PowerDNS      | Caught: file differs from artifact |

The real output after the four breaks:

```terminal
{
  "title": "after the four breaks",
  "steps": [
    { "cmd": "tofu -chdir=tofu plan -detailed-exitcode -input=false -no-color -lock=false", "output": "  # powerdns_record.ams_lab_test__ams_db_02__A will be created\n  # powerdns_record.fra_lab_test__fra_web_03__A must be replaced\n  # powerdns_record.nyc_lab_test__nyc_app_01__A must be replaced\nPlan: 3 to add, 0 to change, 2 to destroy." },
    { "comment": "excerpt above: resource headers and summary. Exit code 2 (changes present). The hand-added record is not in the plan." },
    { "cmd": ".venv/bin/python scripts/drift_check.py", "output": "CHANGED  {\"name\": \"fra-web-03.fra.lab.test.\", \"type\": \"A\", \"want\": [300, [\"10.1.0.12\"]], \"live\": [300, [\"192.0.2.66\"]]}\nMISSING  {\"name\": \"ams-db-02.ams.lab.test.\", \"type\": \"A\", \"want\": [\"10.2.0.39\"]}\nEXTRA    {\"name\": \"debug-tmp.fra.lab.test.\", \"type\": \"A\", \"live\": [\"192.0.2.99\"]}\nFILES    {\"file\": \"zone_nyc_lab_test.tf.json\", \"local_md5\": \"73c543610c7201ec87f95a39c9e6b952\", \"artifact_md5\": \"38d14d45f8a3e19c1d934c92241601e5\"}\n4 difference(s) across 3 zones in 0.625s" }
  ]
}
```

### The edited file looks fine to OpenTofu

`tofu plan` treats the file on disk as the desired state, so it correctly plans to push TTL 60 out. To see this drift, compare the file with its artifact's MD5 checksum.

### The repair took two steps

Re-running the deploy overwrote the hand edit and fixed the changed and deleted records: `Resources: 2 added, 0 changed, 1 destroyed.` The record added by hand stayed, because neither Infrahub nor the OpenTofu state knows about it.

Model such a record in Infrahub if it should exist, or delete it. After we deleted it, both detectors came back clean.

### Both detectors can run every few minutes

We timed each detector 10 times, 5 on the clean estate and 5 after the breaks:

| Detector                                          | Median wall time | Range          |
| ------------------------------------------------- | ---------------- | -------------- |
| `tofu plan -detailed-exitcode` (135 resources)    | 1.27 s           | 1.14 to 2.37 s |
| `drift_check.py` (whole process)                  | 2.05 s           | 1.87 to 2.43 s |
| `drift_check.py` (the comparison itself, 13 runs) | 0.66 s           | 0.58 to 0.77 s |

About 1.4 seconds of the check's process time falls outside the timed comparison, which leaves out Python starting and importing modules. Our [Terraform drift detection measurements](/posts/terraform-drift-detection-measured) found the same "added by hand" blind spot in a plan.

## What setting it up cost

Infrahub is not a small install. We ran it on the 8 vCPU / 16 GB host that its [hardware requirements](https://docs.infrahub.app/deploy-manage/install-configure/hardware-requirements) recommend for evaluation:

| Item                                       | Measured                                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------ |
| Infrahub containers                        | 8: API server, 2 task workers, Prefect, Postgres, Neo4j, RabbitMQ, Redis       |
| Infrahub images                            | 3.2 GB, largest Infrahub (1.14 GB) and Neo4j (1.03 GB)                         |
| Infrahub memory, one idle snapshot         | 6.1 GiB: Neo4j 2.5, API server 1.8, the rest under 0.5 each; host used 6.8 GiB |
| Containers created to an API that answered | 3 min 48 s, images already pulled                                              |
| Load schema / about 390 objects via SDK    | 38.5 s / 44.2 s                                                                |
| Git repository added to 3 ready artifacts  | 75 s                                                                           |

With PowerDNS and the Git server, the host ran 10 containers. The same docs page gives 6 cores and 8 GB as the minimum for evaluation, and says large merges and imports slow down on Community Edition as a dataset grows.

## What we would do

We would use Infrahub as the source of truth for DNS. One edit moved a server and its record together, and the review showed the OpenTofu diff before any deploy.

If you already struggle with [who owns the Terraform state](/posts/who-owns-the-terraform-state-file) and which file is the real one, a generated, reviewed artifact with a checksum is a good answer, as long as your deploy step checks it.

Build the missing parts before the first automated merge. Wait for every expected check by name, poll artifact checksums after the merge, and escape every value that lands in generated config.

Run your own comparison against the live DNS server on a schedule, and check whether your DNS provider replaces records on update. The [network automation chapter](/guides/networking-fundamentals/09-network-automation) shows the same "review, then apply" idea for firewall rules.

## What we did not check

- Parallel changes: we ran one change at a time. [Infrahub's merge docs](https://docs.infrahub.app/branches/merge) say a merge blocks writes to `main` and rejects another merge while it runs.
- Bigger data or a smaller host: we had 132 records. We do not know where the check time stops being flat.
- A background download: an image for the screenshots was pulled during runs 7 and 8. Without them the medians are 43.3 s, 44.2 s and 50.1 s, so we kept them.
- Tuning: we used Community Edition defaults, apart from turning analytics off. Worker counts and polling intervals would likely change the check and regeneration times.
- Read-write repositories: with our read-only one, changing the transform is a manual "import latest commit" step. A read-write one can follow Git branches.
- Other drift: our check does not look at disabled records or zones that Infrahub does not know about.

## Run it yourself

The demo needs a Linux host with 8 vCPU and 16 GB of RAM, Docker, and a few GB of disk (3.7 GB of images listed). The zones are under `.test`, so nothing touches a real domain.

The repo above has the schema, transform, benchmark, drift scripts and every raw result. If you are choosing a tool, see [Terraform vs OpenTofu](/comparisons/terraform-vs-opentofu). For zones, A and CNAME records, see the [DNS chapter of the networking guide](/guides/networking-fundamentals/03-dns-and-domain-management).
