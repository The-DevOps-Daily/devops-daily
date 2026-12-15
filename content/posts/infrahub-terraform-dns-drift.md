---
title: 'Infrahub as Source of Truth for Terraform and DNS, Measured'
excerpt: 'We modeled 120 servers and 132 DNS records in Infrahub, generated OpenTofu config from them as artifacts, and timed a change from an Infrahub branch to an applied OpenTofu change: a median of 42 to 50 seconds whether it touched 1 record or 100. Then we made four manual edits outside Infrahub and checked which tool noticed.'
category:
  name: 'Terraform'
  slug: 'terraform'
date: '2026-12-21'
publishedAt: '2026-12-21T07:07:00Z'
updatedAt: '2026-12-21T07:07:00Z'
readingTime: '17 min read'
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

A change to 100 DNS records took a median of 50 seconds from a new Infrahub branch to a finished `tofu apply`, and every changed name resolved correctly on the first DNS lookup after it. A change to 1 record took 42 seconds. In both cases about half of that time was Infrahub checking the change before the merge; `tofu apply` itself took a median of 2.1 and 3.1 seconds. A hundred times more records cost about 20% more time; the review pipeline set the pace.

We built a small estate in [Infrahub](https://github.com/opsmill/infrahub), the open source infrastructure data platform from OpsMill: 3 sites, 120 servers, 120 IP addresses and 3 DNS zones with 132 records. A Python transform turns each zone into OpenTofu JSON, Infrahub stores the result as an artifact, and OpenTofu applies it to a local PowerDNS server. Then we timed 21 changes of 1, 10 and 100 records, and made four edits outside Infrahub (three in PowerDNS, one in a generated file) to see which tool noticed.

This post shows the model, what a change looks like in review, where the 45 seconds go, a mistake in our first benchmark that let a merge through before validation finished, short DNS gaps during the apply, and what `tofu plan` misses when someone edits DNS by hand.

## TL;DR

- **Branch to applied change:** median 41.7 s for 1 record, 44.2 s for 10, 50.1 s for 100 (7 runs each, Infrahub 1.12.6 Community, OpenTofu 1.13.11, one 8 vCPU / 16 GB host). This excludes a 5-second wait our benchmark adds before each merge.
- **Where the time goes:** the proposed change checks took a median 22.8 s, about half of each run. Merge plus artifact regeneration took 14 to 15 s. Fetching the artifacts and `tofu apply` took 2.5 to 3.5 s.
- **Review is the real win.** The proposed change shows the data diff (3 IP addresses changed) and the diff of the generated OpenTofu file in one place, before anything touches DNS.
- **Wait for the whole pipeline yourself.** Our first benchmark asked for the merge after only the first check had finished. Infrahub accepted it with our admin API token, and the artifact validation that ran around the merge then failed.
- **The PowerDNS provider replaces a record to change it.** During every 100-record apply, the one name we watched got empty answers, the first and last 408 to 886 ms apart.
- **Drift:** `tofu plan` caught a changed record and a deleted record, missed a record added by hand, and treated a hand edit of the generated file as a change to push. A roughly 60-line check against the Infrahub artifacts caught all four. Our Infrahub setup did not compare its model with the live DNS server; that check is yours to write.
- **Cost of entry:** 8 containers and 3.2 GB of images for Infrahub alone, 6.1 GiB of memory in one idle snapshot, and about 4 minutes from the containers being created to a working API, with the images already pulled.

## Prerequisites

- Basic OpenTofu or Terraform: resources, `plan`, `apply`, state. If you are deciding between the two, see [Terraform vs OpenTofu](/comparisons/terraform-vs-opentofu).
- Basic DNS: zones, A and CNAME records. The [DNS chapter of the networking guide](/guides/networking-fundamentals/03-dns-and-domain-management) covers it.
- To run the demo: a Linux host with 8 vCPU and 16 GB of RAM, Docker, and a few GB of disk for images (3.7 GB listed for all of them). Everything runs on that one host; the zones are under `.test` and nothing touches a real domain.

## What we built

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

Infrahub 1.12.6 runs from its official Docker Compose file: the API server, two task workers, Neo4j for the graph, Postgres and Prefect for tasks, RabbitMQ and Redis. We added two containers next to it: PowerDNS 5.0.11 as the DNS target, and a plain HTTP Git server that holds the transform. PowerDNS caching is off, so a `dig` right after an apply shows the database and not a cached answer.

The estate is small on purpose, so the numbers show Infrahub's pipeline and not a slow DNS server:

| Object       | Count                                              |
| ------------ | -------------------------------------------------- |
| Sites        | 3 (fra, ams, nyc)                                  |
| Servers      | 120 (40 per site: web, app, db, cache)             |
| IP addresses | 120                                                |
| Services     | 12                                                 |
| DNS zones    | 3 (`fra.lab.test`, `ams.lab.test`, `nyc.lab.test`) |
| DNS records  | 132 (120 A, 12 CNAME)                              |

```github
The-DevOps-Daily/infrahub-terraform-dns-drift
```

## The model: an A record points at an IP address object

The schema decides how useful the source of truth is. In ours, an A record does not hold an address string. It has a relationship to the same IP address object that the server uses as its primary IP:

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

So "move these servers to the new subnet" is one edit per server: change the IP address object, and the server and its DNS record both follow. There is no second place to forget. Every change in the benchmark is exactly that kind of edit, so N records means N IP address objects changed in one branch.

The zone inherits from `CoreArtifactTarget`, which lets Infrahub generate an artifact for each zone. A group called `dns_zones` holds the 3 zones and is the target list for the artifact.

## From Infrahub data to OpenTofu JSON

[Infrahub's docs](https://docs.infrahub.app/artifacts/overview) use transforms for turning data into config: a GraphQL query plus a Jinja2 template or a Python class, and an artifact definition that runs the transform for every member of a group. We used a Python transform, because OpenTofu reads JSON as well as HCL and building a dict is simpler than templating JSON.

An abbreviated version of the transform (the full one in the repo also handles TXT records and missing addresses):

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

Every string value from Infrahub goes through `tf_literal()` (record types are an allowlist, resource keys go through `tf_key()`, and TTLs are cast to integers), because OpenTofu evaluates `${...}` and `%{...}` inside `.tf.json` strings, so anyone who can edit a record could otherwise inject an expression into your config; `check_name()` rejects control characters (including a trailing newline) and anything that is not a plain DNS label, using `fullmatch()`, and a test in the repo shows a `${file(...)}` TXT value rendered literally and a CNAME target with `${` rejected.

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

The `watch` key is easy to miss. [Infrahub does not read your Python imports](https://docs.infrahub.app/transformations/python), so without it a Python transform regenerates its artifacts on every commit to the repository. With `files: []` you tell Infrahub the transform depends only on its own file.

We added the Git repository to Infrahub as a read-only repository. Infrahub imported it and had all 3 zone artifacts ready 75 seconds later, without a manual trigger. The deploy step is ordinary: fetch each zone artifact from `main` through the storage API, write it as `zone_<name>.tf.json` next to a `providers.tf`, and run `tofu apply`. The first apply created 135 resources (3 zones and 132 records) in 2.2 seconds.

## What a change looks like in review

We opened a proposed change that moves three web servers between subnets. The **Data** tab shows the three IP address objects, with the value on `main` and on the branch side by side:

![Infrahub proposed change, Data tab: three IP address objects with the old and new address](../../public/images/posts/infrahub-terraform-dns-drift/proposed-change-data-diff.webp)

The **Artifacts** tab shows what that does to the OpenTofu file for the `fra.lab.test` zone, before anything is deployed:

![Infrahub proposed change, Artifacts tab: side-by-side diff of the generated zone JSON with three A records changed](../../public/images/posts/infrahub-terraform-dns-drift/proposed-change-artifact-diff.webp)

A reviewer sees both the intent ("these servers moved") and the effect ("these three A records change in this file") in the same proposed change, without anyone writing the config by hand. The generated diff also shows only what changed: the other 41 records in the zone are not in it.

The **Checks** tab lists the four checks the pipeline ran for this change:

![Infrahub proposed change, Checks tab: Data Integrity, Schema Integrity, Repository Validator and Artifact Validator all passed](../../public/images/posts/infrahub-terraform-dns-drift/proposed-change-checks.webp)

## How long a change takes, from branch to applied change

The benchmark script does what an automation pipeline would do, with no human in the loop:

1. Create a branch and change the IP address of N random servers on it (seeded, so a run can be repeated).
2. Open a proposed change from that branch into `main`.
3. Wait until the pipeline has finished: at least four checks completed, every task Infrahub started for the branch (up to 200) in a final state, and both still true 5 seconds later. The 5 seconds are not counted in the totals. A check with any conclusion other than success fails the run.
4. Merge the proposed change and wait for the branch to show `MERGED`.
5. Poll the zone artifacts on `main` until each affected zone has a new checksum and its content holds every new address.
6. Fetch all 3 zone artifacts, write them, run `tofu apply`.
7. Resolve every changed name against PowerDNS until all answers are right. This took 0.25 s or less and is not in the totals either.

We ran one warm-up run, then 7 rounds of N = 1, 10 and 100 in rotation, 21 measured runs in total. All 21 succeeded and all 84 checks passed. The rotation order was fixed, and every run starts from the addresses the previous runs left behind. Each line of `results/runs.jsonl` carries a hash of the code that produced it, and the summary script refuses a file with mixed hashes.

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

The stages, as median (min to max) in seconds:

| Stage                            | 1 record                | 10 records              | 100 records             |
| -------------------------------- | ----------------------- | ----------------------- | ----------------------- |
| Branch + edits + proposed change | 3.3 (2.0 to 8.0)        | 3.5 (2.3 to 5.4)        | 6.8 (5.7 to 11.7)       |
| Checks                           | 23.2 (15.9 to 32.8)     | 22.6 (19.4 to 24.1)     | 22.8 (20.3 to 29.4)     |
| Merge                            | 6.7 (5.6 to 8.2)        | 6.8 (4.6 to 9.5)        | 8.2 (6.8 to 9.6)        |
| Artifacts regenerated on `main`  | 7.1 (5.2 to 8.2)        | 8.4 (5.6 to 10.6)       | 7.7 (5.4 to 10.8)       |
| Fetch + `tofu apply`             | 2.5 (1.9 to 4.4)        | 2.6 (2.2 to 4.4)        | 3.5 (3.3 to 5.4)        |
| **Total, branch to applied**     | **41.7 (31.0 to 58.2)** | **44.2 (38.2 to 48.4)** | **50.1 (44.8 to 60.3)** |

The totals are medians of each run's total, not sums of the stage medians, so the rows do not add up exactly. Two things stand out.

**The size of the change matters less than you might expect.** Going from 1 record to 100 added 8.4 seconds, or 20%, to the median: writing 100 updates to the branch instead of 1 (4.3 s against 0.7 s for the edits alone), a slightly slower merge, and a second more of `tofu apply`. The check-stage medians stayed between 22.6 and 23.2 seconds. With 7 runs per size that is a similar range, not proof they are equal. One more difference: every 1-record run touched one zone, while every 10- and 100-record run touched all three.

**The checks are half of every run.** Across all 21 runs the median check stage was 22.8 s, between 38% and 60% of the run. In the benchmark runs the data and schema checks took about 0.1 s each, the repository check a median 3.9 s and the artifact check 5.9 s, and they overlapped. From the first check starting to the last one finishing took a median of 17 to 19 seconds per size, and the stage also has time before the first check and after the last. We did not trace where that time goes inside Infrahub. That is the price of the review, and in a real team a person reading the diff takes far longer than 23 seconds anyway.

After `tofu apply` finished, every changed name already resolved to its new address on the first try. With caching turned off in PowerDNS there is nothing to wait for; with its default cache settings you would also wait for PowerDNS's own cache to expire.

## Our benchmark merged before validation finished

Our first version of step 3 waited until all checks that existed on the proposed change were completed, plus 3 seconds to make sure no new one appeared. In both trial runs the benchmark saw only Data Integrity complete before it asked for the merge. Schema Integrity started 11.7 and 8.6 seconds after Data Integrity finished, well past our 3-second wait.

Infrahub accepted both merge requests, made with the initial admin API token and default settings, although the validation pipeline had not finished. In the 1-record trial, the artifact validation hit the merge in progress and failed with `MERGE_IN_PROGRESS`, and that proposed change ended with only two checks. In the 100-record trial, the artifact validation workflow started during the merge; its artifact tasks then tried to write to the merged, frozen branch and failed with `BRANCH_ALREADY_MERGED`, and the Artifact Validator, which started 10 seconds after the merge finished, concluded with a failure. The merged data was fine, the artifacts on `main` were regenerated with the expected addresses, and DNS answered correctly, so nothing visible broke. But the review had not finished, and the failed check showed up after the merge. We did not test whether a non-admin account or an approval policy would block such a merge.

The fix is in the benchmark now: the condition in step 3. It made the check stage longer: the 100-record trial "finished" its checks in 12.3 s, a fixed 100-record trial took 27.8 s, and the 21 measured runs had a median of 22.8 s. If you automate merges, go further than we did: check the names of the checks you expect, not only their count, and require a success conclusion for each, or the Checks tab will tell you about a failure after the merge instead of before it.

A related gap is [documented by Infrahub](https://docs.infrahub.app/artifacts/overview): there is no event when the artifacts on `main` finish regenerating after a merge, and the `infrahub.branch.merged` event only means Infrahub tried to queue the regeneration. Our benchmark waits until each affected artifact on `main` has a new checksum and contains every expected address, which proves the artifacts are fresh for our change. It does not prove that the deployed file is byte for byte the one that was reviewed; for that, the same docs page describes comparing the checksum recorded by the proposed change's artifact check with the one on `main` before you deploy. Our demo does not do that step.

## Short DNS gaps during the apply

`tofu apply` reported every change as a replacement, for example `Resources: 100 added, 0 changed, 100 destroyed.` With the `pan-net/powerdns` provider (1.5.0), a new address or TTL forces replacement: OpenTofu deletes the record and creates it again.

To see what that means for clients, the benchmark resolves one changed name in a loop (a query, then a 10 ms pause) while the deploy runs, and counts empty answers (NXDOMAIN or no A record):

| Records changed | Runs with empty answers | Empty answers per run | First to last empty answer |
| --------------- | ----------------------- | --------------------- | -------------------------- |
| 1               | 7 of 7                  | 1 to 2                | 0 to 16 ms                 |
| 10              | 7 of 7                  | 1 to 7                | 0 to 83 ms                 |
| 100             | 7 of 7                  | 27 to 61              | 408 to 886 ms (median 550) |

Every run returned the old address, empty answers and the new address, and no query returned an unexpected address. That is consistent with the gap between the delete and the create of a replacement. We watched one name per run and did not trace the order of operations, so we cannot say why the gap grew with larger changes. For a lab zone this is harmless. For a busy production name, a client that asks during that gap gets an empty answer, and resolvers can cache a negative answer for the zone's negative TTL. We did not test a fix, so we will not recommend one; check how your DNS provider's OpenTofu resource handles updates before you send a large change through it. This happens in the deploy step, downstream of Infrahub.

## Drift: someone edits DNS by hand

Infrahub is the source of truth for what DNS _should_ contain. In our setup nothing compared that with what the DNS server _does_ contain. So we made scripted edits outside Infrahub, the way a hurried fix would, and ran two detectors:

- `tofu plan -detailed-exitcode`, which refreshes the state from PowerDNS and compares it with the generated files.
- `drift_check.py`, a roughly 60-line script in the demo repo that compares the zone artifacts on Infrahub `main` with the zones in PowerDNS (through its API), and the local `*.tf.json` files with the artifact checksums.

The four edits, three in PowerDNS and one in a generated file:

| Drift                                                  | `tofu plan`                                   | `drift_check.py`                   |
| ------------------------------------------------------ | --------------------------------------------- | ---------------------------------- |
| `fra-web-03` repointed to `192.0.2.66` in PowerDNS     | Caught: replace, back to `10.1.0.12`          | Caught: CHANGED                    |
| `ams-db-02` deleted in PowerDNS                        | Caught: create                                | Caught: MISSING                    |
| `debug-tmp.fra.lab.test` added in PowerDNS             | **Missed**: not in state, so not its business | Caught: EXTRA                      |
| TTL of `nyc-app-01` edited to 60 in the generated file | **Plans to push it**: TTL 60 to PowerDNS      | Caught: file differs from artifact |

This is the real output of both detectors after the four breaks:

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

The hand edit is the subtle one. `tofu plan` compares the live record with the file on disk, so it correctly treats the edited file as the desired state and plans to push TTL 60 out. The edit is drift from Infrahub, not from OpenTofu's point of view. One way to see it is to compare the file with the artifact it should be a copy of, and Infrahub makes that easy because every artifact has an MD5 checksum. Our check covers these four cases; it does not look at disabled records or zones that Infrahub does not know about.

The repair took two steps. Re-running the deploy (fetch the artifacts again, then apply) overwrote the hand edit and fixed the changed and deleted records: `Resources: 2 added, 0 changed, 1 destroyed.` The record added by hand stayed, because neither Infrahub nor the OpenTofu state knows about it. You have to decide what it is: model it in Infrahub if it should exist, or delete it. After we deleted it, both detectors came back clean.

Both detectors are fast enough to run every few minutes on an estate this size. We timed each 10 times, 5 on the clean estate and 5 after the breaks:

| Detector                                          | Median wall time | Range          |
| ------------------------------------------------- | ---------------- | -------------- |
| `tofu plan -detailed-exitcode` (135 resources)    | 1.27 s           | 1.14 to 2.37 s |
| `drift_check.py` (whole process)                  | 2.05 s           | 1.87 to 2.43 s |
| `drift_check.py` (the comparison itself, 13 runs) | 0.66 s           | 0.58 to 0.77 s |

About 1.4 seconds of the check's process time falls outside the timed comparison, which leaves out Python starting and importing modules. For a broader look at which drift a plan sees and which needs an inventory diff, see our [Terraform drift detection measurements](/posts/terraform-drift-detection-measured); the "added by hand" blind spot is the same one.

## What setting it up cost

Infrahub is not a small install. On the 8 vCPU / 16 GB host that its [hardware requirements](https://docs.infrahub.app/deploy-manage/install-configure/hardware-requirements) recommend for evaluation:

- **8 containers** for Infrahub itself: the API server, 2 task workers, Prefect, Postgres, Neo4j, RabbitMQ and Redis. PowerDNS and the Git server made 10.
- **3.2 GB of images** for Infrahub, the largest being Infrahub (1.14 GB) and Neo4j (1.03 GB).
- **6.1 GiB of memory** across the Infrahub containers in one idle snapshot: Neo4j 2.5 GiB, the API server 1.8 GiB, the rest under 0.5 GiB each. The host showed 6.8 GiB used.
- **3 minutes 48 seconds** from the containers being created to an API that answered, with the images already pulled.
- **38.5 s** to load the schema, **44.2 s** to load about 390 objects through the Python SDK, and **75 s** from adding the Git repository to 3 ready artifacts.

The same page gives 6 cores and 8 GB as the minimum for evaluation, and says that large merges and imports slow down on Community Edition as a dataset grows. We did not test a smaller host or a bigger dataset.

The parts that took longest to get right were not the install. They were the details in the previous sections: knowing when the pipeline has really finished, knowing when artifacts on `main` are fresh, and adding a check against the live DNS server. The first two are covered in the docs, but you only run into them once you automate the merge.

## What we could not conclude

- **One host, one estate, one change at a time.** We never ran two proposed changes at once. [Infrahub's merge docs](https://docs.infrahub.app/branches/merge) say a merge blocks writes to `main` and rejects another merge while it runs; we did not measure what that does to parallel changes.
- **Machine time only.** The 45 seconds has no human in it, and leaves out our 5-second pre-merge confirmation wait. In practice someone reads the diff, and that dominates.
- **Small data.** 132 records in 3 zones. The check stage took a similar time for 1 and 100 changed records here; we do not know where that stops being true.
- **A background download.** A container image for the screenshots was pulled on the same host during runs 7 and 8. Without those two runs the medians are 43.3 s, 44.2 s and 50.1 s, so we kept them.
- **Defaults.** We used the Community Edition with its default compose file and settings, apart from turning analytics off. We did not tune worker counts or polling intervals, which would likely change the check and regeneration times.
- **Read-only repository.** We registered the transform as a read-only repository, so changing the transform itself is a manual "import latest commit" step in our setup. A read-write repository can follow Git branches; we did not test that flow.

## Summary

Infrahub did what we wanted from a source of truth for DNS. One edit to an IP address object moved a server and its DNS record together, the proposed change showed both the data change and the resulting OpenTofu diff before anything was deployed, and the median from branch to applied change stayed under a minute at every size we tried, from 1 record to 100. The review pipeline, not the record count, set the pace.

The cost is a heavy stack, and three things you must build around it: wait for the whole pipeline before you merge, poll artifact checksums after the merge because no event tells you they are ready, and run your own comparison against the live DNS server, because in our setup neither Infrahub nor `tofu plan` saw a record someone added by hand. Escape every value from the source of truth before it lands in generated config. If you already struggle with [who owns the Terraform state](/posts/who-owns-the-terraform-state-file) and which file is the real one, a generated, reviewed artifact with a checksum is a good answer, as long as your deploy step checks that checksum. The [network automation chapter](/guides/networking-fundamentals/09-network-automation) shows the same "review, then apply" idea for firewall rules.

The schema, transform, benchmark, drift scripts and every raw result are in the demo repository above.
