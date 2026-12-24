---
title: 'Kubernetes CrashLoopBackOff: 7 Causes, Reproduced and Fixed'
excerpt: 'CrashLoopBackOff is a restart loop, not an error message. We reproduced seven causes on a real cluster, plus two lookalikes that never crash, and measured the back-off from 10 seconds to the 5 minute cap. Here is where each cause leaves its evidence, and the kubectl commands that find it.'
category:
  name: 'Kubernetes'
  slug: 'kubernetes'
date: '2027-01-08'
publishedAt: '2027-01-08T07:07:00Z'
updatedAt: '2027-01-08T07:07:00Z'
readingTime: '14 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Kubernetes
  - Troubleshooting
  - kubectl
  - Probes
  - k3s
  - Containers
---

`CrashLoopBackOff` means a container keeps exiting and the kubelet is waiting before it starts it again. Each wait is twice as long as the one before, up to 5 minutes. The status says nothing about why the container exits. The event next to it, `Back-off restarting failed container`, does not either.

We reproduced seven common causes on a throwaway Ubuntu 24.04 droplet running a single-node k3s v1.37.4 cluster with containerd 2.3.8. Every output below comes from those runs. We also hit two problems that look like a crash loop in a dashboard but never start the container at all.

Our advice: before you read logs, read the container's last state in `kubectl describe pod`. The reason and exit code tell you which of these seven you have, and whether the logs will help. Then fix the cause outside the pod, and expect to wait out the current back-off.

## The seven causes and where each one shows up

| Cause                                  | STATUS you see                        | Last state, exit code         | Where the message is               |
| -------------------------------------- | ------------------------------------- | ----------------------------- | ---------------------------------- |
| App exits on missing config            | `Error`, `CrashLoopBackOff`           | `Error`, 1                    | `kubectl logs`                     |
| Command not found in the image         | `RunContainerError`                   | `StartError`, 128             | `describe`, Last State `Message`   |
| Binary built for another CPU           | `Error`                               | `Error`, 255                  | `kubectl logs`                     |
| Liveness probe kills a slow start      | `Running`, restarts climb             | Killed after the grace period | Events: `Unhealthy`, `Killing`     |
| Memory limit                           | `OOMKilled`                           | `OOMKilled`, 137              | `describe`, Last State `Reason`    |
| Read-only root filesystem              | `Error`, `CrashLoopBackOff`           | `Error`                       | `kubectl logs`                     |
| Database not reachable at start        | `Error`, or `Running` while stuck     | `Error`, 1                    | `kubectl logs`                     |
| Init container fails                   | `Init:Error`, `Init:CrashLoopBackOff` | `Error`, 1                    | `kubectl logs -c <init container>` |
| Missing ConfigMap key (lookalike)      | `CreateContainerConfigError`          | Never started, 0 restarts     | Events: `Failed`                   |
| `runAsNonRoot`, root image (lookalike) | `CreateContainerConfigError`          | Never started, 0 restarts     | Events: `Failed`                   |

The wrong command and wrong CPU rows are one cause, a bad entrypoint, with two different symptoms.

## Prerequisites

- `kubectl` access to the namespace, with permission to read pods, events and logs, and to create pods for `kubectl debug`.
- For the kubelet's own log lines (the exact back-off), a shell on the node: `journalctl -u kubelet`, or `journalctl -u k3s` on k3s.
- If you want to repeat the lab: any small cluster. We used one s-2vcpu-4gb droplet with k3s installed by its script, Traefik and metrics-server disabled.

## How the back-off grows

The kubelet restarts a crashing container right away the first time, then waits 10 seconds, and doubles the wait after each crash. We ran a container that prints one line and exits with code 1, and read the kubelet's log on the node. It names the back-off it applies (trimmed to the first line for each value):

```text
root@lab:~# journalctl -u k3s --no-pager -o short-iso | grep "back-off" | grep 'pod="default/crash"'
2026-12-24T23:10:05+00:00 ... "back-off 10s restarting failed container=app pod=crash_default(11c0e1db-...)"
2026-12-24T23:10:19+00:00 ... "back-off 20s restarting failed container=app pod=crash_default(11c0e1db-...)"
2026-12-24T23:10:41+00:00 ... "back-off 40s restarting failed container=app pod=crash_default(11c0e1db-...)"
2026-12-24T23:11:39+00:00 ... "back-off 1m20s restarting failed container=app pod=crash_default(11c0e1db-...)"
2026-12-24T23:13:00+00:00 ... "back-off 2m40s restarting failed container=app pod=crash_default(11c0e1db-...)"
2026-12-24T23:15:53+00:00 ... "back-off 5m0s restarting failed container=app pod=crash_default(11c0e1db-...)"
```

After 2m40s, doubling would give 5m20s. The kubelet used 5m0s, the cap that the [pod lifecycle docs](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/) give as 300 seconds. A script that polled the pod every second saw each restart come at or after its back-off, up to 19 seconds late:

| Exit | Back-off in the kubelet log | Measured time to the next start |
| ---- | --------------------------- | ------------------------------- |
| 1st  | none                        | under 1 s                       |
| 2nd  | 10s                         | 14 s                            |
| 3rd  | 20s                         | 22 s                            |
| 4th  | 40s                         | 59 s                            |
| 5th  | 1m20s                       | 80 s                            |
| 6th  | 2m40s                       | 173 s                           |
| 7th  | 5m0s                        | not measured, see below         |

We restarted k3s for an unrelated test during that last wait. The next log line for the same pod said `back-off 10s` again: the back-off lives in the kubelet's memory, so restarting the kubelet resets it. The docs also say the timer resets after a container has run for 10 minutes without a problem; we did not wait that long.

You do not need node access to see the current back-off. It is in the pod's status while the container waits:

```text
root@lab:~# kubectl get pod web-rofs -o jsonpath="{.status.containerStatuses[0].state}"; echo
{"waiting":{"message":"back-off 5m0s restarting failed container=nginx pod=web-rofs_default(225647c5-08f1-4bec-a95a-b0bc38a7ed81)","reason":"CrashLoopBackOff"}}
```

This matters after a fix. If you correct a Secret or bring a database back while a pod sits in a 5 minute back-off, the pod can wait up to 5 more minutes before it tries again. A new pod starts with no back-off: when we fixed the Postgres Deployment below, the rollout's new pod started at once. Deleting the pod or `kubectl rollout restart` does the same. The docs describe a per-node kubelet setting, `crashLoopBackOff.maxContainerRestartPeriod`, to lower the cap; we used the defaults.

## The workflow: describe, logs, then debug

Four commands find the cause of almost every crash loop we ran. The order matters, because the first two tell you whether the third can work at all.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "kubectl get pod", "sub": "STATUS, RESTARTS", "icon": "pod", "tone": "slate" },
    { "label": "kubectl describe pod", "sub": "Last State: reason, exit code", "icon": "activity", "tone": "amber" },
    { "label": "kubectl logs", "sub": "--previous, -c <container>", "icon": "server", "tone": "blue" },
    { "label": "kubectl debug", "sub": "--copy-to with a shell", "icon": "gear", "tone": "green" }
  ]
}
```

`StartError` or `CreateContainerConfigError` means the process never ran, so there are no logs; the message is in `describe`. `OOMKilled` means the kernel ended it; the logs stop mid-line. `Error` with exit code 1 or 2 usually means the app wrote why, so read the logs.

### kubectl logs or kubectl logs --previous

`--previous` asks for the container before the current one. That did not always work. Here the STATUS was `Error`, meaning the latest container had exited and not been restarted yet:

```text
root@lab:~# kubectl logs deploy/db --previous
unable to retrieve container logs for containerd://c35fa630b6532d00c827739474cbe881fdb4dfdcdce89a8fe468da53c09a175d
root@lab:~# kubectl logs deploy/db
Error: Database is uninitialized and superuser password is not specified.
       You must specify POSTGRES_PASSWORD to a non-empty value for the
       superuser. For example, "-e POSTGRES_PASSWORD=password" on "docker run".
...
```

We saw the same failure on the OOMKilled pod. When the STATUS was `CrashLoopBackOff`, both forms returned the last run's output. Use plain `kubectl logs` while the container is down, and `--previous` once it is running again and you want the run that crashed.

### kubectl debug --copy-to when the app exits too fast

If the container exits before you can look inside, start a copy of the pod with a command that does not exit. The copy has the same image, environment and mounts:

```text
root@lab:~# kubectl debug db-74b458f5bc-g6x75 --copy-to=db-debug --container=postgres -- sleep 1d
root@lab:~# kubectl exec db-debug -- sh -c 'env | grep -i ^pg; id; ls -ld /var/lib/postgresql/data'
PG_VERSION=17.12
PG_MAJOR=17
PG_SHA256=9cf136a703d8ee2f83465c43be4e9e8e7930c82b0bfba13be7e2537be769ac55
PGDATA=/var/lib/postgresql/data
uid=0(root) gid=0(root) groups=0(root),1(bin),2(daemon),3(sys),4(adm),6(disk),10(wheel),11(floppy),20(dialout),26(tape),27(video)
drwxrwxrwt    2 postgres postgres      4096 Dec 16 02:25 /var/lib/postgresql/data
root@lab:~# kubectl exec db-debug -- docker-entrypoint.sh postgres 2>&1 | head -2
Error: Database is uninitialized and superuser password is not specified.
       You must specify POSTGRES_PASSWORD to a non-empty value for the
```

No `POSTGRES_PASSWORD` in the environment, and running the entrypoint in the copy prints the same error. Delete the copy when you are done. The [monitoring and logging chapter of our Kubernetes guide](/guides/introduction-to-kubernetes/09-monitoring-and-logging-in-kubernetes#h2-kubectl-debug) covers the other `kubectl debug` modes: ephemeral containers and node debugging.

## 1. The app exits on missing configuration

The most common crash loop is an app that checks its configuration at startup and exits. We deployed `postgres:17-alpine` without a password:

```text
root@lab:~# kubectl get pods -l app=db
NAME                  READY   STATUS   RESTARTS      AGE
db-74b458f5bc-g6x75   0/1     Error    2 (32s ago)   45s

root@lab:~# kubectl describe pod -l app=db | sed -n "/^Containers:/,/^Conditions:/p"
...
    State:          Terminated
      Reason:       Error
      Exit Code:    1
      Started:      Thu, 24 Dec 2026 23:10:44 +0000
      Finished:     Thu, 24 Dec 2026 23:10:44 +0000
    Last State:     Terminated
      Reason:       Error
      Exit Code:    1
...
```

`Started` and `Finished` in the same second, exit code 1: the app ran and gave up. The logs above said why. The fix belongs in the Deployment, with the value in a Secret:

```text
root@lab:~# kubectl create secret generic db-auth --from-literal=POSTGRES_PASSWORD=$(openssl rand -hex 16) && kubectl set env deploy/db --from=secret/db-auth && kubectl rollout status deploy/db --timeout=90s
secret/db-auth created
deployment.apps/db env updated
...
deployment "db" successfully rolled out
```

In our runs the STATUS column showed `Error` for most of each wait and `CrashLoopBackOff` only for part of it. Both mean the same loop, so do not wait for the word `CrashLoopBackOff` before you start looking.

## 2. The command does not exist, or is built for another CPU

A wrong `command` in the pod spec never reaches your app. We pointed it at `/app/server`, which is not in the `busybox` image:

```text
root@lab:~# kubectl describe pod badcmd | sed -n "/^    State:/,/Restart Count/p"
    State:          Waiting
      Reason:       RunContainerError
    Last State:     Terminated
      Reason:       StartError
      Message:      failed to create containerd task: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: error during container init: exec: "/app/server": stat /app/server: no such file or directory
      Exit Code:    128
      Started:      Thu, 01 Jan 1970 00:00:00 +0000
      Finished:     Thu, 24 Dec 2026 23:12:16 +0000
    Ready:          False
    Restart Count:  3
```

The process never started, which is why `Started` is the Unix epoch. The exit code is 128 with reason `StartError`, not the 127 a shell returns for "command not found". The same message is in the `Failed` event, and the kubelet still counts restarts and applies the back-off.

A binary for the wrong CPU fails one step later, inside the container. We ran an arm64-only image on our amd64 node:

```text
root@lab:~# kubectl get pod agent
NAME    READY   STATUS   RESTARTS      AGE
agent   0/1     Error    2 (32s ago)   34s

root@lab:~# kubectl logs agent
exec /bin/sleep: exec format error
```

Exit code 255, reason `Error`. The image was a single-platform manifest, and containerd pulled it without rejecting the architecture. A multi-architecture image without an amd64 entry fails at pull time instead, with `ImagePullBackOff`. Our [ImagePullBackOff troubleshooting section](/posts/why-does-kubernetes-pod-get-recreated-when-deleted#h2-how-do-i-debug-imagepullbackoff) covers that side. The fix is to build for the node's platform, for example `docker buildx build --platform linux/amd64,linux/arm64`.

## The lookalike: a missing ConfigMap key never crashes

A missing ConfigMap or Secret key gives `CreateContainerConfigError`, which is not a crash loop. Our pod `api` read `DATABASE_URL` from a ConfigMap that did not have that key. This is how the cluster looked 82 seconds after we applied most of the test pods at once:

```text
root@lab:~# kubectl get pods badcmd api api-optional worker web-nonroot web-rofs shop slow slow-fixed
NAME           READY   STATUS                       RESTARTS      AGE
badcmd         0/1     RunContainerError            3 (35s ago)   82s
api            0/1     CreateContainerConfigError   0             82s
api-optional   0/1     Error                        3 (66s ago)   82s
worker         0/1     OOMKilled                    3 (57s ago)   81s
web-nonroot    0/1     CreateContainerConfigError   0             81s
web-rofs       0/1     Error                        3 (61s ago)   81s
shop           0/1     Init:Error                   4 (45s ago)   81s
slow           1/1     Running                      1 (20s ago)   81s
slow-fixed     1/1     Running                      0             80s

root@lab:~# kubectl describe pod api | sed -n "/^Events:/,\$p" | grep Failed
  Warning  Failed     14s (x7 over 82s)  kubelet            spec.containers{api}: Error: couldn't find key DATABASE_URL in ConfigMap default/api-config
```

`RESTARTS` stays at 0, because the kubelet never created the container. It keeps retrying, and once we added the key, the pod started by itself with no restart and no new pod:

```text
root@lab:~# kubectl patch configmap api-config --type merge -p "{\"data\":{\"DATABASE_URL\":\"postgresql://orders-db:5432/app\"}}"
configmap/api-config patched
root@lab:~# kubectl get pod api
NAME   READY   STATUS    RESTARTS   AGE
api    1/1     Running   0          13m
```

The second pod, `api-optional`, used the same reference with `optional: true`. The kubelet started it without the variable, and the app exited with `fatal: DATABASE_URL is not set`. That is a real crash loop, with the back-off. Mark a key optional only if the app can run without it, or you swap a clear config error for a restart loop.

## 3. A liveness probe kills a slow-starting app

A liveness probe that starts checking before the app listens kills the container before it is ready. Our app needs 45 seconds to warm up. The probe checked every 10 seconds and allowed 3 failures:

```yaml
command:
  [
    'sh',
    '-c',
    'echo warming cache; sleep 45; echo listening on 8080; exec python -m http.server 8080',
  ]
livenessProbe:
  httpGet: { path: /, port: 8080 }
  periodSeconds: 10
  failureThreshold: 3
```

```text
root@lab:~# kubectl get events --field-selector involvedObject.name=slow2 -o custom-columns=COUNT:.count,REASON:.reason,MESSAGE:.message | grep -E "Killing|BackOff|Unhealthy"
18       Unhealthy   Liveness probe failed: Get "http://10.42.0.39:8080/": dial tcp 10.42.0.39:8080: connect: connection refused
6        Killing     Container app failed liveness probe, will be restarted
```

The STATUS never said `CrashLoopBackOff`. Our poller saw `Running` the whole time, with the restart count going up by one every 60 seconds. That matches 30 seconds of failed probes plus the default 30 second grace period: `sh` as PID 1 ignores SIGTERM, so the kubelet waits the full period before SIGKILL. The kubelet logged no back-off for these restarts. If a pod shows `Running` but its restart count keeps climbing, look for `Killing` events.

A `startupProbe` is the fix. Liveness checks wait until the startup probe has passed once, so the app gets a startup budget of its own:

```yaml
startupProbe:
  httpGet: { path: /, port: 8080 }
  periodSeconds: 5
  failureThreshold: 24 # up to 120 s to start
livenessProbe:
  httpGet: { path: /, port: 8080 }
  periodSeconds: 10
  failureThreshold: 3
```

The same container with this spec started on the first try and stayed at 0 restarts. Its log showed `listening on 8080` and then a probe request every 10 seconds. Keep the liveness probe about the process itself. A liveness probe that checks the database restarts healthy pods whenever the database is slow.

## 4. The memory limit: OOMKilled in a loop

A container that needs more memory than its limit is killed by the kernel each time it reaches the limit, and the kubelet restarts it. We ran a script that allocates 16 MiB at a time, with a 128Mi limit:

```text
root@lab:~# kubectl describe pod worker | sed -n "/^    State:/,/Restart Count/p"
    State:          Terminated
      Reason:       OOMKilled
      Exit Code:    137
      Started:      Thu, 24 Dec 2026 23:12:17 +0000
      Finished:     Thu, 24 Dec 2026 23:12:18 +0000
    Last State:     Terminated
      Reason:       OOMKilled
      Exit Code:    137
...
    Restart Count:  3
```

Between restarts the STATUS column showed `OOMKilled`, and the pod's events had no OOM entry, only `Back-off restarting failed container worker`. Exit code 137 also comes from probes and stop timeouts, so check `Reason: OOMKilled` before you raise the limit. The [resource management chapter of our guide](/guides/introduction-to-kubernetes/08-resource-management-and-scaling) explains how requests and limits work.

## 5. Permissions: runAsNonRoot and a read-only root filesystem

Security settings cause both a lookalike and a real crash loop. With `runAsNonRoot: true` and the standard `nginx:1.29-alpine` image, which runs as root, the kubelet refuses to create the container:

```text
root@lab:~# kubectl describe pod web-nonroot | sed -n "/^Events:/,\$p" | grep Failed
  Warning  Failed     7s (x8 over 80s)  kubelet            spec.containers{nginx}: Error: container has runAsNonRoot and image will run as root (pod: "web-nonroot_default(6b7d95c3-5ed3-45f1-9944-44c091e554eb)", container: nginx)
```

That is `CreateContainerConfigError` again, with 0 restarts. With `readOnlyRootFilesystem: true` instead, nginx starts and then exits, because it cannot create its cache directory:

```text
root@lab:~# kubectl logs web-rofs
...
10-listen-on-ipv6-by-default.sh: info: can not modify /etc/nginx/conf.d/default.conf (read-only file system?)
...
2026/12/24 23:12:58 [emerg] 1#1: mkdir() "/var/cache/nginx/client_temp" failed (30: Read-only file system)
nginx: [emerg] mkdir() "/var/cache/nginx/client_temp" failed (30: Read-only file system)
```

Both have fixes that keep the security setting. For the read-only root, mount writable `emptyDir` volumes where the app writes. For nginx, that was `/var/cache/nginx`, `/run` and `/tmp`. For `runAsNonRoot`, use an image built to run as a non-root user. `nginxinc/nginx-unprivileged:1.29-alpine` ran under the same setting. Both fixed pods reached `Running` with 0 restarts. Our [Kubernetes security checklist](/checklists/kubernetes-security) lists the other settings worth turning on.

## 6. A dependency that is not ready

An app that connects to its database once at startup and exits on failure crash-loops until the database is up. We used `psql` as a stand-in for that app, pointed at a Service called `orders-db`. With no such Service yet:

```text
root@lab:~# kubectl logs deploy/orders
psql: error: could not translate host name "orders-db" to address: Name does not resolve
```

Then we created the Service with no database pods behind it. We expected a fast `connection refused`. kube-proxy had installed its REJECT rule for the Service (`default/orders-db has no endpoints`), but the connection hung instead. The pod showed `1/1 Running` for about two and a half minutes until `psql` gave up:

```text
root@lab:~# kubectl get pods -l app=orders
NAME                     READY   STATUS    RESTARTS        AGE
orders-797f6f6b8-glz6j   1/1     Running   3 (2m35s ago)   2m49s

root@lab:~# kubectl logs orders-797f6f6b8-glz6j
psql: error: connection to server at "orders-db" (10.43.103.113), port 5432 failed: Operation timed out
	Is the server running on that host and accepting TCP/IP connections?
```

Once the database pod was ready, the next restart connected and logged `connected`. In the real case the database is restarting or slow, and the fix is in the app, not the cluster. Retry the connection with a timeout and a limit, or wait in an init container. Set a connect timeout so a hang turns into a clear error. Use a readiness probe to keep traffic away until the app is connected. Without retries, every database blip turns into a crash loop, and recovery waits on the back-off.

## 7. An init container fails

When an init container exits non-zero, the app container never starts, and the STATUS gets an `Init:` prefix. Our init container fetched a config file from a Service that did not exist:

```text
root@lab:~# kubectl get pod shop
NAME   READY   STATUS                  RESTARTS         AGE
shop   0/1     Init:CrashLoopBackOff   14 (2m37s ago)   13m

root@lab:~# kubectl logs shop
Defaulted container "shop" out of: shop, fetch-config (init)
Error from server (BadRequest): container "shop" in pod "shop" is waiting to start: PodInitializing

root@lab:~# kubectl logs shop -c fetch-config
wget: bad address 'config-server:8080'
```

The first `kubectl logs` asks the app container, which has not started. Name the init container with `-c`. The `RESTARTS` column counts init container restarts too, and the `BackOff` events name the init container: `Back-off restarting failed container fetch-config`. The [Kubernetes guide chapter](/guides/introduction-to-kubernetes/09-monitoring-and-logging-in-kubernetes#h2-a-troubleshooting-playbook) shows the same pattern with a `wait-for-db` init container.

## What we would do

Read `Last State` in `kubectl describe pod` first. The reason and exit code split the seven causes into three groups: never started (`StartError`, `CreateContainerConfigError`), killed from outside (`OOMKilled`, liveness `Killing` events) and exited by itself (`Error` with a code). Only the third group has useful logs, and only if you ask the right container with `-c`.

Fix the cause in the spec or its dependencies, not by deleting pods in a loop. Delete or roll the pod once the fix is in, so it does not sit out a 5 minute back-off. For new workloads, add a `startupProbe` to anything that takes more than a few seconds to start, keep liveness probes off dependencies, and make apps retry their database connection.

You can practise `kubectl describe`, `logs` and `get events` in the [Kubernetes terminal simulator](/games/kubernetes-terminal-simulator). The [Kubernetes quiz](/quizzes/kubernetes-quiz) tests the pod lifecycle terms used here.

## What we did not check

- Multi-node clusters, managed Kubernetes (EKS, GKE, AKS) and CRI-O. The status strings come from the kubelet and should match, but containerd and runc wrote the `StartError` message, and other runtimes word it differently.
- The 10 minute back-off reset, and the next start after the 5m0s back-off: a k3s restart reset the back-off first.
- Why the connection to a Service with no endpoints timed out instead of being refused on our node.
- Whether a liveness restart loop ever turns into `CrashLoopBackOff` over a longer run. We watched six restarts.
- The kubelet settings that change the back-off, such as `crashLoopBackOff.maxContainerRestartPeriod`.
