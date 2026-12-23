---
title: 'Argo CD Symlinks Into .git: Two Critical Repo-Server Bugs'
excerpt: "On 15 December Argo CD fixed two CVSS 9.9 bugs that run commands on the repo-server: committed symlinks into .git that make git read an attacker's config file, and a Kustomize Helm release name that becomes --post-renderer=/bin/sh. Who is exposed, the .git trick in plain git, a check script and the upgrade paths, including the Helm chart that carries the fix."
category:
  name: 'Security'
  slug: 'security'
date: '2026-12-29'
publishedAt: '2026-12-29T07:07:00Z'
updatedAt: '2026-12-29T07:07:00Z'
readingTime: '11 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Security
  - Argo CD
  - Kubernetes
  - GitOps
  - Git
  - Kustomize
  - Helm
---

On 15 December 2026, Argo CD released 3.4.19, 3.5.13 and 3.6.7 with fixes for two critical advisories. Both are rated CVSS 9.9 and both end with commands running on the repo-server, the component that turns Git repositories into manifests for every Application you have.

The first, [GHSA-32j2-vqvw-hj3m](https://github.com/argoproj/argo-cd/security/advisories/GHSA-32j2-vqvw-hj3m), is the interesting one. A repository commits symlinks that point into the clone's own `.git` directory. When the repo-server writes a file through one of those links, git stops recognizing the clone and reads a config file the attacker committed. The next fetch runs a command from it. The second, [GHSA-43vj-mr2c-f2gw](https://github.com/argoproj/argo-cd/security/advisories/GHSA-43vj-mr2c-f2gw), turns a Kustomize Helm `releaseName` of `--post-renderer=/bin/sh` into a shell.

If one Argo CD instance serves more than one team, we would upgrade this week. The bar is low: read access to one Application plus the right to push any branch to the repository it tracks. If you cannot upgrade yet, one line of system git config closes the first bug.

## The two advisories at a glance

Both advisories were published on GitHub at 21:53 UTC on 15 December, a few hours after the three releases. When we checked on 23 December, neither had a CVE ID, neither was in CISA's Known Exploited Vulnerabilities (KEV) catalog, and neither advisory reports exploitation.

|                | GHSA-32j2-vqvw-hj3m                                        | GHSA-43vj-mr2c-f2gw                                    |
| -------------- | ---------------------------------------------------------- | ------------------------------------------------------ |
| What happens   | Symlinks into `.git` make git read a committed config file | A Kustomize Helm release name is parsed as a Helm flag |
| CVSS 3.1       | 9.9 (`AV:N/AC:L/PR:L/UI:N/S:C`)                            | 9.9 (`AV:N/AC:L/PR:L/UI:N/S:C`)                        |
| Affected since | v1.8.0                                                     | v2.1.0                                                 |
| Runs on        | repo-server, and commit-server with the Source Hydrator    | repo-server                                            |
| Fixed in       | 3.4.19, 3.5.13, 3.6.7                                      | 3.4.19, 3.5.13, 3.6.7                                  |
| Workaround     | `safe.bareRepository = explicit` in `/etc/gitconfig`       | Remove `--enable-helm`, or Kustomize 5.8.2 or later    |

Argo CD 2.x has no patched release for either bug. Only the three supported 3.x lines got fixes.

CISA did add an Argo CD bug to KEV that week, on 16 December, but it is an older one: [CVE-2024-37152](/security/cve/CVE-2024-37152), the unauthenticated `/api/v1/settings` read fixed in 2024. If you are still on a 2.x release, that entry is one more reason to move.

```diagram
{
  "type": "timeline",
  "title": "From the Kustomize fix to the Helm chart",
  "events": [
    { "date": "2026-09-30", "label": "Kustomize 5.8.2 rejects flag-like Helm release names" },
    { "date": "2026-10-07", "label": "Earlier Kustomize Helm advisory, GHSA-fw5c-w8rc-j7fx", "note": "Same integration, different path" },
    { "date": "2026-12-15T18:00Z", "label": "Argo CD 3.4.19, 3.5.13 and 3.6.7 released", "tone": "green" },
    { "date": "2026-12-15T21:53Z", "label": "Both advisories published", "tone": "red" },
    { "date": "2026-12-16", "label": "CISA adds the older CVE-2024-37152 to KEV", "tone": "amber" },
    { "date": "2026-12-22", "label": "argo/argo-cd chart 10.20.13 ships v3.6.7", "tone": "green" }
  ]
}
```

## Who is exposed

You are exposed when people you would not give cluster-admin can push to a repository Argo CD watches, or can read an Application. The repo-server renders manifests for every project as one Unix user, with the Redis password in its environment. A command there crosses tenant lines: the advisory says the attacker can read other projects' repositories and change the manifests rendered for other projects' Applications.

That is the same tier-zero problem we covered in the [Argo CD repo-server RCE post](/posts/argo-cd-repo-server-unauthenticated-rce) in July. What changes here is who can reach it. That bug needed a foothold inside the cluster. These two need a Git push or an Argo CD login.

### The three routes to the .git bug

The advisory lists three attacker profiles for GHSA-32j2-vqvw-hj3m:

- Kustomize route: a user with `applications, get` on one Application, which the built-in `role:readonly` grants, who can push any branch to the repository it tracks. They then ask the Argo CD API for manifests at a crafted revision. Protecting the tracked branch does not help.
- Helm route: anyone who can push to a repository tracked by two Applications with Helm sources, with no Argo CD account. It needs a race between two manifest generations of the same commit, and a push webhook that refreshes both Applications at once makes that race likely.
- Source Hydrator route: anyone who can push to the branch the hydrator writes to, with no Argo CD account and no race. The hydrator is a Beta feature and off by default (`hydrator.enabled` in `argocd-cmd-params-cm`).

The hydrator route is the worst of the three where it applies. The command runs on the commit-server during a fetch that uses the write credentials, and the commit-server holds those credentials for every repository it hydrates into.

Think about who can push branches in your config repositories. Dependency bots, CI jobs with a write token, contractors and every developer on a monorepo usually can. On a single-team cluster where all of them already have cluster-admin, the bug adds little. On a shared platform, it turns "can open a pull request" into "can run code next to every tenant's credentials".

### Who can reach the Helm release name bug

GHSA-43vj-mr2c-f2gw needs three things together: an Argo CD user with `applications,get` on one Kustomize Application, `--enable-helm` in `kustomize.buildOptions`, and a renderer that uses Helm 3. No push is needed. The attacker uploads a kustomization and a chart through the `GetManifestsWithFiles` API call, and the command runs during manifest generation, before any sync.

## How a symlink into .git hands git a new config

Git refuses to check out a path named `.git`, but it checks out a symlink whose target is `.git/HEAD` like any other link. Argo CD already rejects committed links that leave the repository. A link into `.git` stays inside the clone, so that check let it through.

The rest needs a server that writes into the clone. The repo-server does that in two places. With inline Kustomize patches, set on the Application or in the repository's own `.argocd-source.yaml`, it rewrites `kustomization.yaml`. After building Helm chart dependencies, it writes a marker file into the chart directory. The commit-server writes `hydrator.metadata`, `README.md`, `manifest.yaml` and `.gitattributes` on every hydration.

```diagram
{
  "type": "flow",
  "title": "From a pushed branch to a command on the repo-server",
  "nodes": [
    { "label": "Push a branch", "sub": "kustomization.yaml -> .git/HEAD", "icon": "branch", "tone": "slate" },
    { "label": "Server writes the file", "sub": "through the link", "icon": "server", "tone": "blue" },
    { "label": ".git/HEAD is YAML", "sub": ".git is no longer a repo", "icon": "gear", "tone": "amber" },
    { "label": "Checkout read as bare repo", "sub": "committed HEAD, objects, refs, config", "icon": "database", "tone": "violet" },
    { "label": "Next fetch", "sub": "runs a command from that config", "icon": "cpu", "tone": "red", "status": "down" }
  ]
}
```

Once `.git/HEAD` holds YAML, `.git` is not a valid repository anymore. Git's repository discovery then checks whether the working directory itself looks like a bare repository: a `HEAD` file plus `objects/` and `refs/` directories. The attacker committed exactly those, and a `config` file next to them.

Git's default for `safe.bareRepository` is `all`, so it accepts that directory and reads the committed `config` on the next command. A config key that names a program does the rest. The clone also stays broken: manifest generation for that repository fails, and the command runs again on later fetches until the clone is removed.

### The same trick in plain git

You can watch the part that matters with plain git and a harmless setting. This builds a repository with one link into `.git`, clones it, then does what the repo-server does: it writes to `kustomization.yaml`. We ran it with git 2.39.5.

```bash
cd "$(mktemp -d)"
git init -q -b main upstream && cd upstream
ln -s .git/HEAD kustomization.yaml          # a link into the clone's own .git
printf 'ref: refs/heads/main\n' > HEAD      # files that make the checkout
mkdir objects refs                          # look like a bare repository
touch objects/.keep refs/.keep
printf '[demo]\n\tmarker = from-the-committed-file\n' > config
git add -A && git commit -q -m 'looks harmless'

cd .. && git clone -q upstream clone && cd clone
git remote                                  # origin
git config --show-origin demo.marker || echo "(not set)"
printf 'resources:\n- deploy.yaml\n' > kustomization.yaml   # the server's write-back
git rev-parse --git-dir
git remote
git config --show-origin demo.marker
```

The output, one line per command after the clone:

```text
origin
(not set)
.
file:config	from-the-committed-file
```

Before the write, git uses `.git` and the marker is not set. After it, git's directory is `.`, the `origin` remote is gone because git reads a different config, and `demo.marker` comes from the committed file. In the real attack that file names a program instead of a marker.

The fix is one setting. With `safe.bareRepository` set to `explicit`, git uses a directory as a bare repository only when you name it, for example with `--git-dir`:

```text
$ git -c safe.bareRepository=explicit rev-parse --git-dir
fatal: cannot use bare repository '/tmp/tmp.6KinK2pvgY/clone' (safe.bareRepository is 'explicit')
```

The patched releases set it on every git command Argo CD runs and in the system git config of the image. It needs git 2.38 or later; older git ignores the setting without a warning.

If this feels familiar, it is a close relative of the [poisoned .git/config tests](/posts/poisoned-git-config-git-status-runs-code) we ran in October. There a copied `.git/config` made `git status` run programs. Here the server is tricked into building the poisoned repository itself, from files that arrive through an ordinary `git fetch`.

## The Kustomize release name that becomes a Helm flag

Kustomize's `helmCharts` field takes a `releaseName` and passes it to `helm template` as a positional argument. A value that starts with `--` is parsed as an option instead, so `releaseName: "--post-renderer=/bin/sh"` makes Helm 3 pipe the rendered chart into a shell. The `nameTemplate` field supplies the release name Helm still needs, and the attacker writes the chart, so the attacker controls what the shell reads.

This is the same Kustomize Helm integration that [GHSA-fw5c-w8rc-j7fx](https://github.com/argoproj/argo-cd/security/advisories/GHSA-fw5c-w8rc-j7fx) hardened in October. The 3.x fix changes the `helm` wrapper that Argo CD puts ahead of Helm when it runs `kustomize build`, so a release name can no longer carry a flag. Kustomize 5.8.2, released on 30 September, rejects flag-like release names on its own.

### Which images had Helm 3 and an older Kustomize

The advisory lists every release below 3.4.19, 3.5.13 and 3.6.7 as affected. We also looked at the tool versions each release pins in `hack/tool-versions.sh`, because the bug needs Helm 3 and a Kustomize older than 5.8.2:

| Argo CD release | Bundled Helm | Bundled Kustomize |
| --------------- | ------------ | ----------------- |
| 3.4.17          | 3.19.4       | 5.8.1             |
| 3.4.18          | 3.19.4       | 5.8.3             |
| 3.5.12          | 4.2.1        | 5.8.3             |
| 3.6.6           | 4.3.3        | 5.8.3             |

Our reading, which the advisory does not state: with stock binaries, the 3.4 line up to 3.4.17 meets both conditions, while 3.5 and 3.6 already ship Helm 4. Custom tooling changes that. Many installs mount their own `helm` or register older Kustomize binaries with `kustomize.path.<version>` in `argocd-cm`. The check script below prints both, but upgrade either way. The [Helm vs Kustomize comparison](/comparisons/helm-vs-kustomize) covers why so many teams end up running Helm charts through Kustomize in the first place.

## Check your install

You need `kubectl` access to the Argo CD namespace, `jq`, and git 2.38 or later on the machine that runs the repository scan. Both scripts only read.

The first script reports the version, Kustomize Helm settings, the hydrator flag, the default RBAC role, and the tools and git setting inside the running repo-server. It also writes the Git repositories your Applications track to a file.

```bash
#!/usr/bin/env bash
# check-argocd.sh: read-only checks for GHSA-32j2-vqvw-hj3m and GHSA-43vj-mr2c-f2gw.
# Needs kubectl and jq. ARGOCD_NAMESPACE defaults to argocd.
set -uo pipefail
NS=${ARGOCD_NAMESPACE:-argocd}
k() { kubectl -n "$NS" "$@"; }

patched() {  # patched v3.5.12 -> exit 0 if the release has both fixes
  local v=${1#v}; v=${v%%[-+]*}
  local maj min pat; IFS=. read -r maj min pat <<<"$v"
  [[ $maj =~ ^[0-9]+$ && $min =~ ^[0-9]+$ && $pat =~ ^[0-9]+$ ]] || return 2
  ((maj > 3)) && return 0
  ((maj < 3)) && return 1
  case $min in
    4) ((pat >= 19)) ;; 5) ((pat >= 13)) ;; 6) ((pat >= 7)) ;; *) ((min > 6)) ;;
  esac
}

# 1. Version, from the image tag or from the API
img=$(k get deploy argocd-repo-server \
  -o jsonpath='{.spec.template.spec.containers[?(@.name=="argocd-repo-server")].image}')
ver=${img##*:}
if [[ -n ${ARGOCD_SERVER:-} && -n ${ARGOCD_AUTH_TOKEN:-} ]]; then
  ver=$(curl -fsS -H "Authorization: Bearer $ARGOCD_AUTH_TOKEN" \
    "https://$ARGOCD_SERVER/api/version" | jq -r .Version)
fi
patched "$ver"; rc=$?
case $rc in
  0) echo "OK    version $ver has both fixes" ;;
  1) echo "FIX   version $ver is vulnerable: upgrade to 3.4.19, 3.5.13 or 3.6.7" ;;
  *) echo "CHECK cannot read a version from '$img'; run: argocd version" ;;
esac

# 2. Kustomize Helm support and custom kustomize binaries
k get cm argocd-cm -o json | jq -r '.data // {} | to_entries[]
  | select(.key | test("^kustomize\\.(buildOptions|path|version)"))
  | (if (.value | test("--enable-helm")) then "HELM  " else "INFO  " end) + .key + ": " + .value'

# 3. Source Hydrator and Argo CD's built-in git settings
k get cm argocd-cmd-params-cm -o json | jq -r '.data // {} | to_entries[]
  | select(.key == "hydrator.enabled" or .key == "reposerver.enable.builtin.git.config")
  | "INFO  " + .key + ": " + .value'

# 4. Who gets read access by default
echo "INFO  policy.default: $(k get cm argocd-rbac-cm -o jsonpath='{.data.policy\.default}')"

# 5. Tools and git settings inside the running repo-server
k exec deploy/argocd-repo-server -c argocd-repo-server -- sh -c '
  echo "INFO  helm $(helm version --short)"
  echo "INFO  $(kustomize version)"
  echo "INFO  $(git --version)"
  echo "INFO  safe.bareRepository=$(git config --system --get safe.bareRepository || echo unset)"'

# 6. Git repositories your Applications track (feed these to scan-git-links.sh)
kubectl get applications.argoproj.io -A -o json | jq -r '.items[].spec
  | ([.source] + (.sources // []))[] | select(. != null and .chart == null) | .repoURL' |
  sort -u > argocd-repos.txt
echo "INFO  $(wc -l < argocd-repos.txt) git repo URL(s) written to argocd-repos.txt"
```

On an unpatched 3.5 install with Kustomize Helm support and the hydrator on, the output looks like this (we ran the script against a stubbed `kubectl`, not a live cluster):

```text
FIX   version v3.5.12 is vulnerable: upgrade to 3.4.19, 3.5.13 or 3.6.7
HELM  kustomize.buildOptions: --enable-helm --load-restrictor LoadRestrictionsNone
INFO  kustomize.path.v5.4.0: /custom-tools/kustomize_5_4_0
INFO  hydrator.enabled: true
INFO  policy.default: role:readonly
INFO  helm v4.2.1+g
INFO  v5.8.3
INFO  git version 2.43.0
INFO  safe.bareRepository=unset
INFO  2 git repo URL(s) written to argocd-repos.txt
```

A `HELM` line plus a Kustomize older than 5.8.2 (the bundled one or a `kustomize.path` entry) plus Helm 3 means GHSA-43vj-mr2c-f2gw is reachable. A `policy.default` of `role:readonly` means every logged-in user can view every Application, which is all the Kustomize route of the `.git` bug needs.

### Scan the repositories for links into .git

The second script mirrors each repository and lists symlinks on any branch or tag whose target lands inside `.git`. It checks every branch because the Kustomize route works from any branch, not only the one Argo CD tracks.

```bash
#!/usr/bin/env bash
# scan-git-links.sh: flag committed symlinks that point into .git, on every branch and tag.
# Usage: ./scan-git-links.sh <repo-url-or-path> [...]
set -uo pipefail
hits=0
for src in "$@"; do
  tmp=$(mktemp -d)
  if ! git clone --quiet --mirror "$src" "$tmp/r.git"; then
    echo "SKIP  $src (clone failed)"; rm -rf "$tmp"; continue
  fi
  while read -r ref; do
    # mode 120000 = symlink; the blob holds the link target
    while IFS=$'\t' read -r meta path; do
      [[ $meta == 120000* ]] || continue
      target=$(git -C "$tmp/r.git" cat-file blob "${meta##* }")
      resolved=$(realpath -m "/repo/$(dirname "$path")/$target")
      lower=${resolved,,}
      if [[ $target == /* || $lower == /repo/.git || $lower == /repo/.git/* || $lower == */.git/* ]]; then
        echo "LINK  $src  $ref  $path -> $target"; hits=$((hits + 1))
      fi
    done < <(git -C "$tmp/r.git" ls-tree -r "$ref")
  done < <(git -C "$tmp/r.git" for-each-ref --format='%(refname)' refs/heads refs/tags)
  rm -rf "$tmp"
done
echo "$hits suspicious link(s)"
[[ $hits -eq 0 ]]
```

Run it as `xargs ./scan-git-links.sh < argocd-repos.txt` with credentials that can read every repository. Against our test repository, with a second branch that hides a link inside a chart directory, it printed:

```text
LINK  /tmp/gitdemo/upstream  refs/heads/feature  charts/app/marker -> ../../.git/hooks
LINK  /tmp/gitdemo/upstream  refs/heads/feature  kustomization.yaml -> .git/HEAD
LINK  /tmp/gitdemo/upstream  refs/heads/main  kustomization.yaml -> .git/HEAD
3 suspicious link(s)
```

A clean result does not prove nothing happened. An attacker can push a branch, request manifests and delete the branch. The scan tells you whether a link is sitting there now; for the past, look for a repository whose manifest generation suddenly started failing in the repo-server logs.

## Upgrade paths and the Helm chart

Move to the fixed patch release of the minor you run. The `argo/argo-cd` Helm chart only follows the newest minor, so on [Artifact Hub](https://artifacthub.io/packages/helm/argo/argo-cd) the first chart with the fix is 10.20.13, published on 22 December with `appVersion` v3.6.7. Chart 10.20.12 still carried v3.6.6, so Helm users on the latest chart waited a week after the release.

| You run             | Upgrade to      | With the `argo/argo-cd` chart                    |
| ------------------- | --------------- | ------------------------------------------------ |
| 3.6.x               | 3.6.7           | Chart 10.20.13 or later                          |
| 3.5.x               | 3.5.13          | Keep your chart, set `global.image.tag: v3.5.13` |
| 3.4.x               | 3.4.19          | Keep your chart, set `global.image.tag: v3.4.19` |
| 3.3.x, 2.x or older | 3.4.19 or later | No fix in these lines; plan a minor upgrade      |

The image tag override is a documented chart value (`global.image.tag` defaults to the chart's `appVersion`). After the upgrade, keep `reposerver.enable.builtin.git.config` at its default of `"true"` in `argocd-cmd-params-cm`. The Argo CD docs now warn that turning it off removes `safe.bareRepository=explicit` from the git environment.

If the repo-server, commit-server and Redis are new names to you, the [introduction to Argo CD](/posts/introduction-to-argocd) covers how the components fit together, and the [Argo CD vs Flux comparison](/comparisons/argocd-vs-flux) is worth a look if this year's advisory count has you thinking about the alternative.

## If you cannot upgrade today

The advisories give one workaround each. Both are config changes you can roll back.

For the `.git` bug, set `safe.bareRepository` in the system git config of the repo-server, and of the commit-server if you use the hydrator. Mount it from a ConfigMap. Keep the Git LFS lines the image writes into `/etc/gitconfig` with `git lfs install --system`, or LFS repositories stop working:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: argocd-system-gitconfig
  namespace: argocd
data:
  gitconfig: |
    [filter "lfs"]
      clean = git-lfs clean -- %f
      smudge = git-lfs smudge -- %f
      process = git-lfs filter-process
      required = true
    [safe]
      bareRepository = explicit
```

With the Helm chart, the `repoServer.volumes` and `repoServer.volumeMounts` values mount it over the image's file:

```yaml
repoServer:
  volumes:
    - name: system-gitconfig
      configMap:
        name: argocd-system-gitconfig
  volumeMounts:
    - name: system-gitconfig
      mountPath: /etc/gitconfig
      subPath: gitconfig
```

The rollout restarts the repo-server, which also throws away any clone that was already broken, because clones live in an `emptyDir` at `/tmp`. Check the result with the `safe.bareRepository=` line of the check script.

For the Helm release name bug, remove `--enable-helm` from `kustomize.buildOptions` if no Application needs Kustomize to render Helm charts. If some do, the advisory's other option is a Kustomize binary at 5.8.2 or later, which rejects the flag-like release name.

Two changes reduce the blast radius whatever version you run. Set `policy.default` in `argocd-rbac-cm` to an empty role, so people see only the projects they are granted. And put the repo-server and Redis behind a NetworkPolicy, as in the [repo-server RCE post](/posts/argo-cd-repo-server-unauthenticated-rce#what-to-do-right-now), so a stolen Redis password is worth less.

If the scan finds a link into `.git`, treat the repo-server as compromised. Rotate the Redis password and the repository credentials Argo CD holds, and the hydrator's write credentials if it runs.

## What we would do

On a shared Argo CD, upgrade to the fixed patch release this week, and use the `/etc/gitconfig` mount for the days in between. It closes all three routes of the `.git` bug, and the patched image sets the same value, so the mount does no harm after the upgrade. Then run the repository scan once, so you know the answer for the time before the patch.

On a single-team instance where everyone who can push already has cluster-admin, the urgency is lower, but we would still not wait for the next planned upgrade. The `.git` route needs only a push, and a compromised dependency bot or CI token can push too.

The longer lesson is the same one the July bug taught. The repo-server runs tools on input that anyone with push access controls, as one user, next to every tenant's secrets. Treat "who can push a branch" as part of your Argo CD access model, and keep `role:readonly` away from people you would not trust with a shell in that pod.

## What we did not check

- We did not run either attack against a real Argo CD. The `.git` demo uses plain git, and the check script ran against a stubbed `kubectl`.
- We did not confirm which config key the advisory's command uses. Any git config key that names a program works the same way.
- The Helm 3 and Kustomize table comes from the version file in each release tag, not from inspecting the images.
- We did not check managed Argo CD offerings, which ship on their own schedule.
