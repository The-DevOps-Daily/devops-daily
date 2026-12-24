---
title: 'ImagePullBackOff in Kubernetes: 9 Causes, Reproduced'
excerpt: 'ImagePullBackOff only says the kubelet is waiting to retry a failed pull. We reproduced nine causes against Docker Hub and a private TLS registry with htpasswd: wrong tags, DNS, an untrusted CA, four kinds of broken pull secrets, the wrong CPU, a cached image the kubelet would not share, and a stale :latest. Here is the exact event text for each, and the fix.'
category:
  name: 'Kubernetes'
  slug: 'kubernetes'
date: '2027-01-11'
publishedAt: '2027-01-11T07:07:00Z'
updatedAt: '2027-01-11T07:07:00Z'
readingTime: '13 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Kubernetes
  - Docker
  - Container Registry
  - containerd
  - k3s
  - Troubleshooting
---

`ErrImagePull` means the kubelet tried to pull a container image and failed. `ImagePullBackOff` means it is now waiting before the next try, and each wait is longer than the last. Neither status names the cause. The `Failed` event in `kubectl describe pod` does, in the error text that the registry or the network returned.

We reproduced nine causes on a throwaway Ubuntu 24.04 droplet with a single-node k3s v1.37.4 cluster (containerd 2.3.8). Some pulls went to Docker Hub. The rest went to a private `registry:2` (2.8.3) with htpasswd auth and a TLS certificate from our own CA, bound to 127.0.0.1 on the node. Every output below is from those runs, except the Docker Hub rate limit, which we could not trigger honestly.

Our advice: read the last part of the `Failed` event first, then pull the same image on the node with `crictl` if the event is not clear. Most of these errors are a name, a secret or a certificate, and none of them is fixed by deleting the pod.

## The event text for each cause

| Text at the end of the `Failed` event                                                            | Cause                                                   |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| `code = NotFound ... not found`                                                                  | The tag does not exist                                  |
| `pull access denied, repository does not exist or may require authorization: insufficient_scope` | Wrong repository name, or a private Docker Hub repo     |
| `dial tcp: lookup <host>: no such host`                                                          | The registry name does not resolve from the node        |
| `tls: failed to verify certificate: x509: certificate signed by unknown authority`               | The node does not trust the registry's CA               |
| `authorization failed: no basic auth credentials`                                                | No usable pull secret: missing, wrong namespace or type |
| `unexpected status from HEAD request to https://...: 401 Unauthorized`                           | A pull secret with the wrong password                   |
| `no match for platform in manifest: not found`                                                   | No image for the node's CPU in a multi-platform index   |
| `Container image "<image>" is not present with pull policy of Never`                             | `imagePullPolicy: Never` and no local image             |

A cached private image that the kubelet would not share with a pod lacking credentials gave the `no basic auth credentials` line too. A stale `:latest` gives no error at all, and the wrong CPU in a single-platform image pulls fine and then crash-loops. Both are covered below.

The causes fall into three groups, and the event text tells you which one to fix:

```diagram
{
  "type": "branch",
  "nodes": [
    { "label": "ErrImagePull", "sub": "read the Failed event", "icon": "box", "tone": "red" },
    { "label": "crictl pull", "sub": "on the node, if unclear", "icon": "server", "tone": "slate" }
  ],
  "branch": [
    { "label": "not found, insufficient_scope, no match for platform: fix the image name or build", "variant": "bad" },
    { "label": "no such host, i/o timeout, x509: fix the node", "variant": "bad" },
    { "label": "no basic auth credentials, 401: fix the pull secret", "variant": "bad" }
  ]
}
```

## Prerequisites

- `kubectl` access to read pods, events and secrets in the namespace.
- For `crictl` and the container runtime's config, a shell on the node.
- For the private registry cases: the registry host and port, a read-only pull account, and the registry's CA certificate if it uses a private CA.

## ErrImagePull, then ImagePullBackOff

`ErrImagePull` is the attempt that just failed. `ImagePullBackOff` is the wait after it. A pod pointing at a registry name that does not resolve switched between the two:

```text
root@lab:~# kubectl describe pod pullwatch | sed -n "/^Events:/,\$p"
Events:
  Type     Reason     Age                 From               Message
  ----     ------     ----                ----               -------
  Normal   Scheduled  2m3s                default-scheduler  Successfully assigned default/pullwatch to dd-lab-k8s-backoff
  Normal   Pulling    34s (x4 over 2m2s)  kubelet            spec.containers{pullwatch}: Pulling image "registry.does-not-exist.example:5000/web:1.0"
  Warning  Failed     34s (x4 over 2m2s)  kubelet            spec.containers{pullwatch}: Failed to pull image "registry.does-not-exist.example:5000/web:1.0": failed to pull and unpack image "registry.does-not-exist.example:5000/web:1.0": failed to resolve reference "registry.does-not-exist.example:5000/web:1.0": failed to do request: Head "https://registry.does-not-exist.example:5000/v2/web/manifests/1.0": dial tcp: lookup registry.does-not-exist.example: no such host
  Warning  Failed     34s (x4 over 2m2s)  kubelet            spec.containers{pullwatch}: Error: ErrImagePull
  Normal   BackOff    11s (x7 over 2m2s)  kubelet            spec.containers{pullwatch}: Back-off pulling image "registry.does-not-exist.example:5000/web:1.0"
  Warning  Failed     11s (x7 over 2m2s)  kubelet            spec.containers{pullwatch}: Error: ImagePullBackOff
```

Four pulls in two minutes. The containerd log on the node has the time of each pull request, which shows the gaps doubling:

| Pull attempt | containerd log time | Gap from the previous attempt |
| ------------ | ------------------- | ----------------------------- |
| 1            | 23:10:02.0          |                               |
| 2            | 23:10:17.6          | 16 s                          |
| 3            | 23:10:40.6          | 23 s                          |
| 4            | 23:11:30.7          | 50 s                          |
| 5            | 23:12:56.6          | 86 s                          |
| 6            | 23:15:47.6          | 171 s                         |

That is about 10, 20, 40, 80 and 160 seconds, each plus a few seconds before the kubelet got to the pod again. The [images docs](https://kubernetes.io/docs/concepts/containers/images/) give 300 seconds as the cap. We did not see it: we restarted k3s for another test, and the next attempt came 63 seconds later, so a kubelet restart resets the image back-off. The `Pulling` and `BackOff` counters in the events (`x4`, `x7`) are the quickest way to see how long a pod has been failing.

You do not need to delete the pod after you fix the cause. A fixed secret or CA is picked up at the next attempt; a fixed image name in a Deployment makes a new pod. If the back-off has grown to minutes, deleting the pod saves the wait.

## 1. The tag does not exist

A typo in the tag, or a tag that was never pushed, gives `NotFound` from Docker Hub or any registry:

```text
Warning  Failed     11s (x2 over 24s)  kubelet            spec.containers{web-tag}: Failed to pull image "nginx:1.29.99-alpine": rpc error: code = NotFound desc = failed to pull and unpack image "docker.io/library/nginx:1.29.99-alpine": failed to resolve reference "docker.io/library/nginx:1.29.99-alpine": docker.io/library/nginx:1.29.99-alpine: not found
```

Check the tags the registry has. For a registry that speaks the Distribution API, list them:

```text
root@lab:~# curl -s --cacert reg/certs/ca.crt -u ci-puller:lab-pull-pass https://registry.lab.test:5443/v2/billing/tags/list
{"name":"billing","tags":["1.4.2"]}
```

## 2. The repository does not exist, or is private

A wrong repository name on Docker Hub does not say "not found". It says access was denied:

```text
Warning  Failed     9s (x2 over 24s)   kubelet            spec.containers{web-repo}: Failed to pull image "acme-internal/payments-api:3.1.0": failed to pull and unpack image "docker.io/acme-internal/payments-api:3.1.0": failed to resolve reference "docker.io/acme-internal/payments-api:3.1.0": pull access denied, repository does not exist or may require authorization: server message: insufficient_scope: authorization failed
```

Docker Hub gives the same answer for a repository that does not exist and one that is private, so it does not reveal which private repositories exist. Note `docker.io/` in the message: an image name without a registry host is a Docker Hub name. If you meant a private registry and forgot its host, or mistyped it, the error comes from Docker Hub. Check the full name first, then credentials.

## 3. The registry name does not resolve

`no such host` in the event above means the node's resolver could not find the registry. The lookup happens on the node, not in a pod, so the node's `/etc/resolv.conf` and `/etc/hosts` count, not cluster DNS. A registry reachable only through a proxy or VPN fails here too, or with `i/o timeout`.

## 4. The node does not trust the registry's certificate

A registry with a certificate from a private or corporate CA fails until the container runtime on every node trusts that CA. Our registry's certificate came from our own CA:

```text
root@lab:~# kubectl get events -n billing --field-selector reason=Failed -o custom-columns=MESSAGE:.message | head -2
MESSAGE
Failed to pull image "registry.lab.test:5443/billing:1.4.2": failed to pull and unpack image "registry.lab.test:5443/billing:1.4.2": failed to resolve reference "registry.lab.test:5443/billing:1.4.2": failed to do request: Head "https://registry.lab.test:5443/v2/billing/manifests/1.4.2": tls: failed to verify certificate: x509: certificate signed by unknown authority
```

The kubelet does not pull images itself; containerd does, so the CA goes into containerd's config. On k3s that is `/etc/rancher/k3s/registries.yaml`, which k3s turns into containerd's registry config at startup:

```yaml
configs:
  'registry.lab.test:5443':
    tls:
      ca_file: /root/reg/certs/ca.crt
```

After `systemctl restart k3s`, the same pod pulled the image. On plain containerd the equivalent is a `hosts.toml` under `/etc/containerd/certs.d/<host:port>/`. A pull secret cannot carry a CA, so this is always node configuration.

## 5. No usable pull secret

A private registry wants credentials, and the kubelet hands them to containerd from the pod's `imagePullSecrets`. Our first attempt worked without any secret at all, which hid the problem. The node had a `docker login` for the registry from when we pushed the images, in `/root/.docker/config.json`, and the kubelet uses that file for every pod on the node. The registry log showed a 401 followed by a 200 with credentials:

```text
172.17.0.1 - - [24/Dec/2026:23:17:40 +0000] "HEAD /v2/billing/manifests/1.4.2 HTTP/1.1" 401 150 "" "containerd/v2.3.8-k3s1"
172.17.0.1 - - [24/Dec/2026:23:17:40 +0000] "HEAD /v2/billing/manifests/1.4.2 HTTP/1.1" 200 855 "" "containerd/v2.3.8-k3s1"
```

So a pod that works on one node can fail on the next if only some nodes have that file. After we moved the file away and restarted k3s, a pod with no secret and `imagePullPolicy: Always` failed the way a private registry should:

```text
Warning  Failed     5s (x2 over 20s)  kubelet            spec.containers{billing}: Failed to pull image "registry.lab.test:5443/billing:1.4.2": failed to pull and unpack image "registry.lab.test:5443/billing:1.4.2": failed to resolve reference "registry.lab.test:5443/billing:1.4.2": pull access denied, repository does not exist or may require authorization: authorization failed: no basic auth credentials
```

Then we broke the secret in each common way. All but the wrong password ended in the same `no basic auth credentials` line, because in each case the kubelet had no credentials for that host:

| What was wrong with the secret                            | Extra event                                                                                                                            | Pull error                  |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Exists only in another namespace                          | `FailedToRetrieveImagePullSecret`: Unable to retrieve some image pull secrets (regcred); attempting to pull the image may not succeed. | `no basic auth credentials` |
| Right content, type `Opaque` (made with `create generic`) | None                                                                                                                                   | `no basic auth credentials` |
| `--docker-server=registry.lab.test`, port missing         | None                                                                                                                                   | `no basic auth credentials` |
| Wrong password                                            | None                                                                                                                                   | `401 Unauthorized`          |

The `Opaque` and wrong-host secrets are the hard ones, because nothing warns you. The kubelet only reads secrets of type `kubernetes.io/dockerconfigjson` (or the older `dockercfg`), and matches the registry key, including the port, against the image name. Check both:

```text
root@lab:~# kubectl get secret regcred -o jsonpath={.type}; echo
Opaque
```

`kubectl create secret docker-registry` sets the right type. Its `--docker-server` must be the host and port exactly as they appear in the image name. Once we replaced `regcred` with a correct secret of the same name, the `Opaque` and wrong-host pods pulled and started on their next attempt, without being recreated. To check credentials without Kubernetes in between, pull on the node:

```text
root@lab:~# crictl pull registry.lab.test:5443/billing:1.4.3
E1224 23:31:09.820461   63697 remote_image.go:334] "PullImage from image service failed" err="rpc error: code = Unknown desc = failed to pull and unpack image \"registry.lab.test:5443/billing:1.4.3\": failed to resolve reference \"registry.lab.test:5443/billing:1.4.3\": pull access denied, repository does not exist or may require authorization: authorization failed: no basic auth credentials" image="registry.lab.test:5443/billing:1.4.3"
...
root@lab:~# crictl pull --creds ci-puller:lab-pull-pass registry.lab.test:5443/billing:1.4.2
Image is up to date for sha256:ed7b957708f7ab17b1ccf151dd5f2975feca6e73ab60d726ddd84cf8369f041a
```

## 6. A wrong password: 401 Unauthorized

A secret with the right type, namespace and host but a wrong password gets past the kubelet and is rejected by the registry:

```text
Failed to pull image "registry.lab.test:5443/billing:1.4.2": failed to pull and unpack image "registry.lab.test:5443/billing:1.4.2": failed to resolve reference "registry.lab.test:5443/billing:1.4.2": unexpected status from HEAD request to https://registry.lab.test:5443/v2/billing/manifests/1.4.2: 401 Unauthorized
```

`401 Unauthorized` means credentials arrived and were refused: an expired token, a rotated password, or a robot account without pull rights on that repository. `no basic auth credentials` means none arrived. That difference tells you whether to fix the secret's content or the way it is attached.

## 7. A cached image the kubelet will not share

Once an image is on a node, `imagePullPolicy: IfNotPresent` skips the pull. Older clusters used the cached copy for any pod, so a pod without credentials could run a private image that another pod had pulled. Kubernetes 1.37 records which credentials pulled each image, and we saw both outcomes.

The kubelet keeps those records in `/var/lib/kubelet/image_manager/pulled/`. Our two private images had different ones:

```text
root@lab:~# cat /var/lib/kubelet/image_manager/pulled/sha256-dd16a0da67c2102babfb877fd8ae890d06a1e03184687ce8a88a63169505a116 | jq -c .credentialMapping
{"registry.lab.test:5443/billing":{"nodePodsAccessible":true}}

root@lab:~# cat /var/lib/kubelet/image_manager/pulled/sha256-95e8e4453b59def25205f9077842d1840aabeb75006e810d31972bf811170379 | jq -c .credentialMapping
{"registry.lab.test:5443/api":{"kubernetesSecrets":[{"uid":"4e6a3054-be96-423b-b859-1d68d2423d12","namespace":"default","name":"regcred","credentialHash":"74919c0f3f5d62b75853333b22fcdf45d4fe2ccfba0a9a78ae4e0601fb84c9eb"}]}}
```

The `billing` image was pulled with the node's own credentials (the `docker login` above), so it is marked accessible to every pod on the node. A pod with no secret started from the cache: `Container image "registry.lab.test:5443/billing:1.4.2" already present on machine and can be accessed by the pod`. The `api` image was pulled with the `regcred` secret. A pod with no secret and `IfNotPresent` did not get the cached copy. The kubelet tried a real pull, which failed with `no basic auth credentials` and went into `ImagePullBackOff`.

The [images docs](https://kubernetes.io/docs/concepts/containers/images/) describe this as the `KubeletEnsureSecretPulledImages` feature, set per node with `imagePullCredentialsVerificationPolicy`. If a pod that ran for months goes into `ImagePullBackOff` after an upgrade, with the image already on the node, check that it has its own pull secret.

## 8. No image for the node's CPU

A multi-platform image is an index with one manifest per platform. If the index has no entry for the node's platform, the pull fails. We pushed an index with only `linux/arm64` and pulled it on our amd64 node:

```text
Failed to pull image "registry.lab.test:5443/agent:2.1": rpc error: code = NotFound desc = failed to pull and unpack image "registry.lab.test:5443/agent:2.1": no match for platform in manifest: not found
```

The same arm64 image pushed as a single manifest, with no index, behaved differently. containerd pulled it, and the container failed at start with `exec /bin/sleep: exec format error`, exit code 255, then `CrashLoopBackOff`. So the same mistake shows up as either a pull error or a crash loop, depending on how the image was pushed.

Check what an image contains before you deploy it:

```text
root@lab:~# docker buildx imagetools inspect busybox:1.37 | grep -E "^Name|MediaType|Platform" | head -8
Name:      docker.io/library/busybox:1.37
MediaType: application/vnd.oci.image.index.v1+json
  MediaType:   application/vnd.oci.image.manifest.v1+json
  Platform:    linux/amd64
  MediaType:   application/vnd.oci.image.manifest.v1+json
  Platform:    unknown/unknown
  MediaType:   application/vnd.oci.image.manifest.v1+json
  Platform:    linux/arm/v5
```

The fix is to build for every platform your nodes run, for example `docker buildx build --platform linux/amd64,linux/arm64 --push`. Clusters that mix amd64 and arm64 nodes, such as ones with Graviton pools, are where this shows up.

## 9. imagePullPolicy: Never with no local image

`ErrImageNeverPull` is its own status. The pod asks for an image that must already be on the node, and it is not:

```text
root@lab:~# kubectl describe pod local | grep -E "Warning"
  Warning  ErrImageNeverPull  5s (x2 over 6s)  kubelet            spec.containers{local}: Container image "myapp:dev" is not present with pull policy of Never
  Warning  Failed             5s (x2 over 6s)  kubelet            spec.containers{local}: Error: ErrImageNeverPull
```

This comes up with local clusters, where you build an image on your machine and the cluster's runtime cannot see it. Load the image into the cluster's runtime; our post on [using local images with minikube](/posts/how-to-restart-container-within-pod#h2-how-do-i-use-local-docker-images-with-minikube) shows how.

## The Docker Hub rate limit (not reproduced)

Docker Hub limits pulls by anonymous clients per IP address. We did not trigger the limit: that would have meant about 90 more pulls from our lab IP just to see an error. Docker Hub reports the limit in response headers, and a `HEAD` request does not count as a pull:

```text
root@lab:~# TOKEN=$(curl -s "https://auth.docker.io/token?service=registry.docker.io&scope=repository:ratelimitpreview/test:pull" | jq -r .token); curl -s --head -H "Authorization: Bearer $TOKEN" https://registry-1.docker.io/v2/ratelimitpreview/test/manifests/latest | grep -iE "^ratelimit|^docker-ratelimit"
docker-ratelimit-source: <node IP, redacted>
ratelimit-limit: 100;w=3600
ratelimit-remaining: 92;w=3600
```

Our droplet got 100 pulls per 3,600-second window, with 92 left after the lab's own pulls. The [Docker Hub pull limits page](https://docs.docker.com/docker-hub/usage/pulls/) lists 100 per 6 hours for unauthenticated users and 200 for authenticated Personal accounts, so the window you get may differ from the docs. Over the limit, the docs say the registry answers with HTTP 429 and a message starting "You have reached your pull rate limit". On a shared NAT address, all nodes behind it share one anonymous limit. Pull with credentials, or mirror the images you depend on into your own registry. Our [Harbor vs Docker Hub comparison](/comparisons/harbor-vs-docker-hub) covers running one.

## The :latest trap: no error, old image

A mutable tag with `imagePullPolicy: IfNotPresent` does not fail. It runs whatever version the node cached first. We deployed `api:latest` with `IfNotPresent`, pushed a new image under the same tag, and restarted the Deployment:

```text
root@lab:~# kubectl rollout restart deploy/api && kubectl rollout status deploy/api --timeout=60s
deployment.apps/api restarted
...
deployment "api" successfully rolled out

root@lab:~# kubectl logs deploy/api
Found 2 pods, using pod/api-8558b95788-jbvmn
v1
```

`api-8558b95788` is the ReplicaSet the restart created, and its pod printed `v1`, although the registry's digest for `api:latest` was now `sha256:9278f94c...`. The kubelet saw `api:latest` on the node and did not ask the registry. With `imagePullPolicy: Always`, the next rollout pulled and ran `v2`:

````text
root@lab:~# kubectl get pods -l app=api -o custom-columns=NAME:.metadata.name,POLICY:.spec.containers[0].imagePullPolicy,IMAGEID:.status.containerStatuses[0].imageID
NAME                  POLICY   IMAGEID
api-64d8f4c75-672cd   Always   registry.lab.test:5443/api@sha256:9278f94cf0bfea4ce1acc9f6115aad21a7387f611f7441920a47b010d4ac055d
``` The defaults depend on the tag, and the API server sets them when the pod is created:

```text
root@lab:~# for img in registry.lab.test:5443/api:latest registry.lab.test:5443/api registry.lab.test:5443/api:1.0; do printf "%-40s %s\n" $img $(kubectl run t --image=$img --dry-run=server -o jsonpath={.spec.containers[0].imagePullPolicy}); done
registry.lab.test:5443/api:latest        Always
registry.lab.test:5443/api               Always
registry.lab.test:5443/api:1.0           IfNotPresent
````

So `:latest` alone is safe from this, and `:latest` with an explicit `IfNotPresent` is not. The same goes for any tag you push more than once, such as `:dev` or `:1.4`. The fix that avoids the question is to deploy by digest or by a tag you never reuse.

## What we would do

Read the end of the `Failed` event, and decide from it whether the problem is the name, the node or the credentials. For credentials, `401 Unauthorized` means fix the secret's content, and `no basic auth credentials` means fix how it is attached: namespace, type, or the host and port key. When the event is unclear, `crictl pull` on the node removes Kubernetes from the picture.

Keep `docker login` off your nodes, or you get pods that pull fine on one node and fail on the next. Give each workload its pull secret, through the pod spec or its ServiceAccount, even if the image is already cached, because our 1.37 cluster checked. Deploy by digest or immutable tag, build multi-platform images if any node is arm64, and mirror Docker Hub images you depend on.

For the short version of these fixes, see the [ImagePullBackOff section of our pod recreation post](/posts/why-does-kubernetes-pod-get-recreated-when-deleted#h2-how-do-i-debug-imagepullbackoff). The [Kubernetes guide's troubleshooting playbook](/guides/introduction-to-kubernetes/09-monitoring-and-logging-in-kubernetes#h2-a-troubleshooting-playbook) puts image pulls next to the other pod failures, and the [Kubernetes terminal simulator](/games/kubernetes-terminal-simulator) lets you practise `kubectl describe` and `get events`.

## What we did not check

- The Docker Hub `429` itself, and how containerd words it in the event.
- The 300 second cap on the image back-off: a k3s restart reset the back-off before it got there.
- Cloud registries with short-lived tokens (ECR, GAR, ACR) and kubelet credential provider plugins.
- Pull secrets attached through a ServiceAccount, and `AlwaysPullImages` admission.
- Other `imagePullCredentialsVerificationPolicy` values; we ran the k3s defaults.
- Pull-through mirrors in `registries.yaml`, proxies, and multi-node clusters where only some nodes are misconfigured.
