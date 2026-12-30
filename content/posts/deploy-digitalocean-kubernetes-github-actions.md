---
title: 'Deploy to DigitalOcean Kubernetes With GitHub Actions'
excerpt: 'A push-to-deploy pipeline for DigitalOcean Kubernetes: build the image in GitHub Actions, push it to DigitalOcean Container Registry with short-lived credentials, and roll it out with kubectl and a rollback step. Every command and price is checked against the DigitalOcean docs, including the $40 HA control plane that new clusters now get by default.'
category:
  name: 'Kubernetes'
  slug: 'kubernetes'
date: '2027-01-04'
publishedAt: '2027-01-04T15:00:00Z'
updatedAt: '2027-01-04T15:00:00Z'
readingTime: '12 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Kubernetes
  - DigitalOcean
  - GitHub Actions
  - CI/CD
  - Container Registry
  - doctl
---

Pushing to `main` and having the new version running on your cluster a few minutes later is the first thing most teams want from a Kubernetes setup. On DigitalOcean the pieces for this are already there: DigitalOcean Kubernetes (DOKS) for the cluster, DigitalOcean Container Registry (DOCR) for the images, and `doctl` to hand GitHub Actions short-lived credentials for both.

This post builds that pipeline end to end: create the registry and the cluster, connect them, give CI a narrow token, and write a workflow that builds, pushes, deploys, waits for the rollout and rolls back if it fails. We also go through what it costs, because one default changed in 2026 and adds $40 a month to a new cluster unless you turn it off.

Our opinion: for one cluster and a handful of services, this push-based workflow is the simplest setup that is still safe. Move to a GitOps tool like Argo CD when you have several clusters or environments to keep in sync.

:::note
We wrote this from DigitalOcean's documentation, checked on 30 December 2026, and did not create a paid cluster for it. Where a step or price comes from the docs, the post links to the page.
:::

## What it costs per month

The control plane is free, so the bill is your nodes, the registry and any load balancer. These are DigitalOcean's list prices.

| Item                                     | Monthly price                                |
| ---------------------------------------- | -------------------------------------------- |
| DOKS control plane                       | Free                                         |
| High-availability control plane          | $40, on by default for new clusters on 1.36+ |
| Basic node, 1 vCPU / 2 GiB               | $12                                          |
| Basic node, 2 vCPU / 4 GiB               | $24                                          |
| Container Registry Starter / Basic / Pro | $0 / $5 / $20                                |
| Load balancer (regional, HTTP)           | $12 per load balancer node                   |

A small production setup with two 4 GiB nodes, a Basic registry and one load balancer comes to $65 a month. Leave the HA default on and it is $105. Prices come from the [Kubernetes pricing](https://docs.digitalocean.com/products/kubernetes/details/pricing/), [registry pricing](https://docs.digitalocean.com/products/container-registry/details/pricing/), [load balancer pricing](https://docs.digitalocean.com/products/networking/load-balancers/details/pricing/) and [Droplet pricing](https://www.digitalocean.com/pricing/droplets) pages.

```chart
{
  "type": "stacked-bar",
  "title": "Monthly cost of a small DOKS setup",
  "unit": "$",
  "caption": "Two Basic 2 vCPU / 4 GiB nodes, a Basic registry and one regional load balancer node, at DigitalOcean list prices on 30 December 2026. Bandwidth within the included allowance.",
  "source": { "label": "DigitalOcean Kubernetes pricing", "url": "https://docs.digitalocean.com/products/kubernetes/details/pricing/" },
  "x": ["HA turned off", "HA default left on"],
  "series": [
    { "name": "Worker nodes", "data": [48, 48] },
    { "name": "HA control plane", "data": [0, 40] },
    { "name": "Load balancer", "data": [12, 12] },
    { "name": "Registry (Basic)", "data": [5, 5] }
  ]
}
```

Worker nodes on bundled plans are billed per second and capped at 672 hours a month, so a node that runs all month costs its monthly price, not more. DigitalOcean also says nodes with less than 2 GB of allocatable memory are for development only, which rules out the $12 node for most production work.

## How the pipeline fits together

Every push to `main` runs one job. It builds the image, logs in to the registry with credentials that expire after 20 minutes, pushes the image tagged with the commit SHA, saves a kubeconfig that expires after 10 minutes, and applies the manifests. The cluster pulls the image from the registry with a pull secret that DigitalOcean manages.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "git push", "sub": "main branch", "icon": "branch", "tone": "slate" },
    { "label": "GitHub Actions", "sub": "docker build", "icon": "gear", "tone": "blue" },
    { "label": "DOCR", "sub": "image:<sha>", "icon": "box", "tone": "violet" },
    { "label": "kubectl apply", "sub": "kustomize", "icon": "rocket", "tone": "green" },
    { "label": "DOKS", "sub": "rollout status", "icon": "k8s", "tone": "accent" }
  ]
}
```

GitHub stores one DigitalOcean API token, and `doctl` turns it into short-lived registry and cluster credentials on each run. That token is still a long-lived credential: it can log in to the registry directly and fetch new cluster credentials, so the next steps keep its scopes narrow and give it an expiry date.

## Prerequisites

- A DigitalOcean account. If you do not have one, this [sign-up link](https://m.do.co/c/2a9bba940f39) is a referral link: new accounts get DigitalOcean's standard [sign-up credit](https://docs.digitalocean.com/platform/billing/signup-credit/), and if you later spend $25 there, DevOps Daily gets $25 in credit. You need a payment method on the account before you can create a cluster.
- [`doctl`](https://docs.digitalocean.com/reference/doctl/how-to/install/) on your machine, logged in with `doctl auth init`, and `kubectl`.
- A GitHub repository with a `Dockerfile` for your app. The examples use an app that listens on port 8080.

If Kubernetes itself is new to you, the [Introduction to Kubernetes guide](/guides/introduction-to-kubernetes) covers Deployments, Services and `kubectl` first.

## Step 1: Create the registry and the cluster

Create the registry first, in the same region as the cluster, which DigitalOcean recommends for performance. Registry names are unique across all of DigitalOcean, so pick something specific. The `--subscription-tier` flag is required by the API; `starter` is the free tier.

```bash
doctl registry create acme-apps --subscription-tier basic --region fra1
```

Starter gives you one repository and 500 MiB, which is fine for a trial but fills up fast when CI pushes an image on every commit. Basic gives you five repositories and 5 GiB for $5 a month. A registry cannot change region after it is created.

Now the cluster. Set every option you care about on the command line, because the defaults are not what most people expect:

```bash
doctl kubernetes cluster create acme-prod \
  --region fra1 \
  --node-pool "name=workers;size=s-2vcpu-4gb;count=2" \
  --ha=false \
  --auto-upgrade=true \
  --maintenance-window "sunday=03:00"
```

Without `--node-pool`, `doctl` creates three `s-1vcpu-2gb-intel` nodes. Without `--ha`, the API applies a version-specific default, and for Kubernetes 1.36 and later that default is a high-availability control plane at $40 a month. New clusters get the latest version unless you pass `--version`, and the supported versions on 30 December 2026 were 1.35, 1.36 and 1.37, so a new cluster gets HA unless you say otherwise.

HA is a reasonable choice for production: it runs the control plane with replicas, which lowers the risk of the Kubernetes API being unavailable during upgrades and maintenance. Turn it on on purpose, not by accident. You can check the [DOKS limits page](https://docs.digitalocean.com/products/kubernetes/details/limits/) for the behaviour of clusters without HA.

`doctl` waits for the cluster, then adds a context to your kubeconfig and switches to it:

```bash
kubectl get nodes
```

## Step 2: Let the cluster pull from the registry

One command connects them:

```bash
doctl kubernetes cluster registry add acme-prod
```

This creates a pull secret in `kube-system`, copies it to every namespace, and adds it to the `default` service account in each one. From then on a Pod that uses the default service account can pull `registry.digitalocean.com/acme-apps/...` without an `imagePullSecrets` entry in its spec.

Two details from the [registry docs](https://docs.digitalocean.com/products/container-registry/how-to/use-registry-docker-kubernetes/) are worth knowing. The credentials apply to every registry your account owns, not only this one. And the integration only works on the latest patch version of each Kubernetes minor release, so upgrade an older cluster first if the command fails.

If your workloads run under their own service account, add the secret to that account with `imagePullSecrets`, or reference it in the Pod spec. A Pod that cannot pull ends in `ImagePullBackOff`; run `kubectl describe pod` and read the Events at the bottom.

## Step 3: Give GitHub Actions a narrow token

Create a personal access token in the DigitalOcean control panel under API, Tokens. Choose **Custom Scopes** instead of Full Access, and set an expiry. A full-access token in a CI secret can delete anything its owner is allowed to delete.

The workflow needs to log in to the registry and fetch cluster credentials. Start from these scopes:

- `registry:read` and `registry:update`, which the [registry API reference](https://docs.digitalocean.com/products/container-registry/reference/api/container-registry/) lists for the Docker credentials call that `doctl registry login` makes
- `kubernetes:read` to look up the cluster by name
- `kubernetes:access_cluster` to download cluster credentials

A call without the right scope returns `403 Forbidden`. We have not tested this exact set against a live account, so if a step fails with 403, check that call's page in the API reference and add the scope it lists, rather than switching to a full-access token.

API scopes only decide whether the token can download a kubeconfig. What that kubeconfig may do inside the cluster comes from the token owner's team role, and DigitalOcean [maps the Owner and Member roles](https://docs.digitalocean.com/products/kubernetes/how-to/set-up-custom-rolebindings/) to `cluster-admin`. To limit what CI can change in the cluster, create the token as a team member with a custom role and bind that role to a namespace-scoped Kubernetes Role.

In GitHub, create an environment called `production` (Settings, Environments) and add the token there as a secret named `DIGITALOCEAN_ACCESS_TOKEN`. An environment secret is only given to jobs that name the environment, and you can limit the environment to the `main` branch or require a reviewer.

## Step 4: Write the manifests

Keep the manifests in a `k8s/` folder with a `kustomization.yaml`. DigitalOcean's own example puts an `<IMAGE>` placeholder in the Deployment and replaces it with `sed`. Kustomize sets the image in one structured place instead of editing YAML text, and `kubectl` and `kustomize` are both preinstalled on GitHub's Ubuntu runners. Apply these files only through the workflow: the checked-in tag is a placeholder until CI sets the real one.

```yaml
# k8s/deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 2
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: web
          image: web # kustomize replaces this with the registry path and SHA tag
          ports:
            - containerPort: 8080
          readinessProbe:
            httpGet:
              path: /healthz
              port: 8080
          resources:
            requests:
              cpu: 100m
              memory: 128Mi
            limits:
              memory: 256Mi
```

```yaml
# k8s/service.yaml
apiVersion: v1
kind: Service
metadata:
  name: web
  annotations:
    # HTTP load balancer; without this, DOKS 1.33.1-do.0+ creates a network load balancer
    service.beta.kubernetes.io/do-loadbalancer-type: 'REGIONAL'
    service.beta.kubernetes.io/do-loadbalancer-protocol: 'http'
spec:
  type: LoadBalancer # DOKS creates a DigitalOcean load balancer for this Service
  selector:
    app: web
  ports:
    - port: 80
      targetPort: 8080
```

```yaml
# k8s/kustomization.yaml
resources:
  - deployment.yaml
  - service.yaml
images:
  - name: web
    newName: registry.digitalocean.com/acme-apps/web
    newTag: latest # CI overwrites this with the commit SHA
```

Replace `/healthz` with a path your app answers with 200 when it can serve traffic. The readiness probe matters more than it looks. `kubectl rollout status` waits for the new Pods to become ready, and without a probe a container that starts and then fails to serve still counts as ready.

The `LoadBalancer` Service is the simplest way to get traffic in, and each one is a separate DigitalOcean load balancer on your bill. The annotations matter: since DOKS 1.33.1-do.0 the [default type](https://docs.digitalocean.com/products/kubernetes/how-to/configure-load-balancers/) is a network load balancer, which costs $15 a month per node instead of $12 and requires `port` and `targetPort` to match. With several services, run one ingress controller or Gateway behind a single load balancer instead.

This Service serves plain HTTP on port 80, which is fine for a first test. For production, terminate TLS on the load balancer with a certificate (the `do-loadbalancer-protocol: https` and `do-loadbalancer-certificate-id` annotations) or in your ingress controller.

## Step 5: The GitHub Actions workflow

This is the whole workflow. It follows the steps in DigitalOcean's [push-to-deploy guide](https://docs.digitalocean.com/products/kubernetes/how-to/deploy-using-github-actions/), with a full-SHA tag, kustomize instead of `sed`, a rollout timeout and a rollback.

```yaml
# .github/workflows/deploy.yml
name: deploy

on:
  push:
    branches: [main]

permissions:
  contents: read

# One deploy at a time. A newer push waits; if several pile up, only the latest pending run is kept
concurrency:
  group: deploy-production
  cancel-in-progress: false

env:
  IMAGE: registry.digitalocean.com/acme-apps/web
  CLUSTER: acme-prod

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: production
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1

      - name: Install doctl
        uses: digitalocean/action-doctl@3cb3953159719656269e044e0e24ca16dd2a690f # v2.5.2
        with:
          token: ${{ secrets.DIGITALOCEAN_ACCESS_TOKEN }}

      - name: Build image
        run: docker build -t "$IMAGE:$GITHUB_SHA" .

      - name: Log in to the registry (credentials expire after 20 minutes)
        run: doctl registry login --expiry-seconds 1200

      - name: Push image
        run: docker push "$IMAGE:$GITHUB_SHA"

      - name: Save kubeconfig (credentials expire after 10 minutes)
        run: doctl kubernetes cluster kubeconfig save --expiry-seconds 600 "$CLUSTER"

      - name: Set the image tag
        working-directory: k8s
        run: kustomize edit set image "web=$IMAGE:$GITHUB_SHA"

      - name: Deploy
        run: kubectl apply -k k8s

      - name: Wait for the rollout
        id: rollout
        run: kubectl rollout status deployment/web --timeout=180s

      - name: Roll back on a failed rollout
        if: failure() && steps.rollout.outcome == 'failure'
        run: |
          kubectl rollout undo deployment/web
          kubectl rollout status deployment/web --timeout=180s
```

A few choices in there are worth explaining. The two actions are pinned to commit SHAs, with the version in a comment, because this job holds a production credential; Dependabot can keep the pins up to date.

### Why the image is tagged with the full commit SHA

DigitalOcean's example uses the first 7 characters of the SHA. The full `$GITHUB_SHA` avoids ambiguous short SHAs and ties every image to an exact commit. A tag can still be overwritten by a rebuild of the same commit; if you need the exact image bytes, deploy by digest (`web@sha256:...`) instead. Do not deploy `latest`: Kubernetes only rolls out when the Pod template changes, so pushing a new `latest` and re-applying the same manifest does nothing.

### Why the credentials expire

`doctl registry login` without a flag writes Docker credentials that are valid for 30 days. On a GitHub-hosted runner the machine is thrown away after the job, but on a self-hosted runner those credentials would stay on disk. `--expiry-seconds` makes both the registry login and the kubeconfig expire shortly after the job, which is what DigitalOcean's guide does too. The doctl action also saves the API token itself in doctl's config, so on a self-hosted runner use ephemeral runners or clean up the home directory after each job.

### What the rollback step does

If `rollout status` times out, usually because new Pods crash or never pass the readiness probe, `kubectl rollout undo` switches the Deployment back to its previous revision and the second `rollout status` waits for it. The job still fails, so you get the red check and the notification. The condition checks the rollout step's own outcome, so a failed build or push never triggers an undo on a Deployment that did not change.

Treat this as a best-effort rollback. The first deploy has no previous revision to go back to, undo only restores the Pod template (not Service or other changes), and `rollout status` can also fail on an API or permission error, in which case undo may revert a healthy release. A stricter version records the revision before the deploy and undoes to it with `--to-revision`.

If the cluster gets the new image but the Pods keep restarting, start with these:

```bash
kubectl get pods -l app=web
kubectl describe pod <pod-name>          # Events at the bottom
kubectl logs <pod-name> -c web --previous # output of the crashed container
```

You can practise the everyday `kubectl` commands in the [Kubernetes terminal simulator](/games/kubernetes-terminal-simulator) without a cluster.

### Caching the Docker build

GitHub-hosted runners start empty, so every build starts from the base image. For a large image, switch the build step to `docker/build-push-action` with the GitHub Actions cache. We measured the main options in [Docker build cache backends on ephemeral CI runners](/posts/docker-build-cache-backends-on-ephemeral-ci-runners).

## Step 6: Check the deploy and keep the registry small

After the first green run, find the load balancer's address. It takes a few minutes to get an IP:

```bash
kubectl get service web
# NAME   TYPE           CLUSTER-IP     EXTERNAL-IP     PORT(S)        AGE
# web    LoadBalancer   10.245.12.31   203.0.113.25    80:31640/TCP   4m
```

Then check which image the Pods are running. It should end in the SHA of your last commit:

```bash
kubectl get pods -l app=web \
  -o custom-columns='NAME:.metadata.name,IMAGE:.status.containerStatuses[*].image,READY:.status.containerStatuses[*].ready'
```

The registry fills up over time, because every push adds an image and untagged images count toward your storage. Delete old tags in the control panel, but keep the images that running Pods use and the ones in the Deployment's recent revisions (`kubectl rollout history deployment/web`), or a rollback or a rescheduled Pod will fail to pull. Then run garbage collection to free the space:

```bash
doctl registry garbage-collection start acme-apps --include-untagged-manifests
```

While garbage collection runs, the registry is read-only, and a CI push in that window fails. Run it outside your deploy hours. DigitalOcean also has [automatic garbage collection](https://docs.digitalocean.com/products/container-registry/how-to/clean-up-container-registry/) in public preview, which cleans unreferenced layers without the read-only period.

## Push-based deploys versus GitOps

The workflow above is a push model: CI holds credentials and changes the cluster. The other common model is GitOps, where a controller inside the cluster, such as Argo CD or Flux, watches a Git repository and applies what it finds. CI then only builds the image and commits the new tag.

GitOps is worth the extra moving part once you have several clusters, environments that must match, or a need to see drift between Git and the cluster. Our [Argo CD vs Flux comparison](/comparisons/argocd-vs-flux) covers both tools. For one cluster, the push model has fewer parts, and the token it needs can be scoped and set to expire.

And if you only run one or two stateless services, ask whether you need Kubernetes at all. DigitalOcean App Platform builds and deploys from a GitHub repository without a cluster to look after, and we wrote about [when Kubernetes is the wrong default](/posts/when-kubernetes-is-wrong-default).

## Cleaning up

A cluster you created to follow along keeps billing for its nodes and load balancer. Delete the cluster together with the load balancers and volumes it created:

```bash
doctl kubernetes cluster delete acme-prod --dangerous
doctl registries delete acme-apps
```

## What we would do

For a team with one DOKS cluster, we would use this workflow nearly as written: a custom-scoped token in a GitHub environment, short-lived registry and cluster credentials, images tagged with the full SHA, kustomize to set the tag, and a rollout timeout with an automatic undo. It takes an afternoon to set up, and the [CI/CD pipeline checklist](/checklists/cicd-pipeline-setup) covers what to add after that, such as tests before the deploy job.

We would also set `--ha` explicitly when creating the cluster. For production, paying $40 a month for a replicated control plane that is less likely to go down during upgrades is usually worth it. For a staging cluster it usually is not, and on 1.36 and later you only avoid it by saying so.
