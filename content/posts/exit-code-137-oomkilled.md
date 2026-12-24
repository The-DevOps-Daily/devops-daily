---
title: 'Exit Code 137 OOMKilled: Which Memory Limit Killed It'
excerpt: 'Exit code 137 means SIGKILL, and the OOM killer is only one of the senders. We reproduced it with Docker, raw cgroups and Kubernetes: container and pod limits, a node-wide OOM, docker stop, a liveness probe and node-pressure eviction. Here is how the kernel log tells you which limit killed your container, and when OOMKilled lies.'
category:
  name: 'Kubernetes'
  slug: 'kubernetes'
date: '2027-01-07'
publishedAt: '2027-01-07T07:07:00Z'
updatedAt: '2027-01-07T07:07:00Z'
readingTime: '14 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Kubernetes
  - Docker
  - Linux
  - cgroups
  - Memory
  - OOM
  - Troubleshooting
---

Exit code 137 means the process was killed with SIGKILL: shells report a signal death as 128 plus the signal number, and SIGKILL is 9. It does not say who sent the signal. The kernel's OOM killer is the usual sender, but `docker stop`, `docker kill`, a failed liveness probe and kubelet eviction all end in the same 137.

We reproduced each of those on a throwaway Ubuntu 24.04 droplet (kernel 6.8) with Docker 29.1.3, raw cgroup v2 directories and a single-node k3s v1.37.4 cluster. Every output below is from those runs. The OOM cases differ in one place you can check: the kernel log line, whose `oom_memcg=` field names the cgroup whose limit ran out.

Our advice: when you see 137, read the kernel log before you raise any limit. `OOMKilled: true` without a kernel line, or a kernel line that names a parent cgroup or `global_oom`, sends you to a different fix. In Docker, `OOMKilled` can also be `true` for a container that died for another reason.

## Exit code 137 in each case we ran

| What killed it                       | Exit code     | What the runtime said                   | Kernel log                                |
| ------------------------------------ | ------------- | --------------------------------------- | ----------------------------------------- |
| Docker `--memory=128m` exceeded      | 137           | `OOMKilled: true`                       | `Memory cgroup out of memory`, container  |
| `docker kill`                        | 137           | `OOMKilled: false`                      | Nothing                                   |
| `docker stop`, PID 1 ignores SIGTERM | 137           | `OOMKilled: false`, after 10.3 s        | Nothing                                   |
| Child OOM-killed, PID 1 survives     | Still running | `OOMKilled: true` while running         | `Memory cgroup out of memory`, child only |
| Kubernetes `limits.memory: 128Mi`    | 137           | `Reason: OOMKilled`                     | `Memory cgroup out of memory`, pod cgroup |
| Kubernetes liveness probe failed     | 137           | `Reason: Error`                         | Nothing                                   |
| Kubernetes node-pressure eviction    | 137           | Pod `Evicted`, `ContainerStatusUnknown` | Nothing                                   |
| Host out of memory, no limit         | 137           | Shell: `exit code: 137`                 | `Out of memory`, `global_oom`             |

## Prerequisites

- A Linux host with cgroup v2 (`stat -fc %T /sys/fs/cgroup` prints `cgroup2fs`) and `memory` in `/sys/fs/cgroup/cgroup.controllers`.
- Root on the node, for `journalctl -k` or `dmesg` and for reading cgroup files.
- For Kubernetes, `kubectl` access to the pod. To see kernel logs you need a shell on the node (or a debug pod with host access).

## How we reproduced it

The workload is a short Python script that allocates memory in 16 MiB steps, writes to every page so it really counts against the limit, and prints its progress. Then it holds the memory:

```python
# Allocate memory in 16 MiB steps and touch every page, then hold it.
import sys, time
target = int(sys.argv[1])  # MiB
chunks = []
for mib in range(16, target + 1, 16):
    chunks.append(bytearray(b"x" * (16 << 20)))
    print(f"allocated {mib} MiB", flush=True)
    time.sleep(0.05)
print("holding", flush=True)
time.sleep(3600)
```

The droplet had 4 GB of RAM and no swap unless we say otherwise. Docker used the systemd cgroup driver on cgroup v2. k3s ran its own containerd (2.3.8) with kubelet defaults, except one eviction threshold we raised for the eviction test.

We planned to run this on a Raspberry Pi first, and could not. Raspberry Pi OS boots with `cgroup_disable=memory`, so the memory controller is missing and there is nothing for `docker run --memory` to write to:

```text
$ grep -o "cgroup_disable=memory" /proc/cmdline; cat /sys/fs/cgroup/cgroup.controllers
cgroup_disable=memory
cpuset cpu io pids
```

If `memory` is not in that list on your host, no container memory limit applies at all, and any 137 you see came from the node running out of memory or from a signal.

## A container over its memory limit

Exit 137 from a memory limit looks like this in Docker. The script got to 96 MiB of its own allocations, plus the Python interpreter, before the 128 MiB limit stopped it:

```text
root@lab:~# docker run --name api --memory=128m -v /root/oom/hog.py:/hog.py:ro python:3.13-alpine python /hog.py 512; echo "exit code: $?"
allocated 16 MiB
allocated 32 MiB
allocated 48 MiB
allocated 64 MiB
allocated 80 MiB
allocated 96 MiB
exit code: 137

root@lab:~# docker inspect api --format "{{json .State}}" | jq "{Status, OOMKilled, ExitCode, Error, StartedAt, FinishedAt}"
{
  "Status": "exited",
  "OOMKilled": true,
  "ExitCode": 137,
  "Error": "",
  "StartedAt": "2026-12-24T22:42:45.110999052Z",
  "FinishedAt": "2026-12-24T22:42:45.823990881Z"
}
```

No error message, and less than a second from start to death. `docker events` showed an `oom` event right before `die`. The proof is in the kernel log:

```text
root@lab:~# journalctl -k --since "-2min" --no-pager -o short-iso | grep -iE "oom|killed process" | head -20
2026-12-24T22:42:45+00:00 lab kernel: python invoked oom-killer: gfp_mask=0xcc0(GFP_KERNEL), order=0, oom_score_adj=0
2026-12-24T22:42:45+00:00 lab kernel:  oom_kill_process+0x118/0x280
2026-12-24T22:42:45+00:00 lab kernel: [  pid  ]   uid  tgid total_vm      rss rss_anon rss_file rss_shmem pgtables_bytes swapents oom_score_adj name
2026-12-24T22:42:45+00:00 lab kernel: oom-kill:constraint=CONSTRAINT_MEMCG,nodemask=(null),cpuset=docker-6dcffc17e2e12ff091999cd632011383a6529274c880495d256e2f2fac767703.scope,mems_allowed=0,oom_memcg=/system.slice/docker-6dcffc17e2e12ff091999cd632011383a6529274c880495d256e2f2fac767703.scope,task_memcg=/system.slice/docker-6dcffc17e2e12ff091999cd632011383a6529274c880495d256e2f2fac767703.scope,task=python,pid=9075,uid=0
2026-12-24T22:42:45+00:00 lab kernel: Memory cgroup out of memory: Killed process 9075 (python) total-vm:141604kB, anon-rss:130344kB, file-rss:5120kB, shmem-rss:0kB, UID:0 pgtables:320kB oom_score_adj:0
```

Read the `oom-kill:` line field by field:

- `constraint=CONSTRAINT_MEMCG` means a cgroup limit ran out. A node-wide OOM says `CONSTRAINT_NONE`.
- `oom_memcg=` is the cgroup whose limit was hit. Here it is the container's own scope.
- `task_memcg=` is the cgroup of the process that was killed. It can be a child of `oom_memcg`.
- `anon-rss:130344kB` on the next line is how much anonymous memory the victim held: 127 MiB, right at the limit.

Docker wrote the limit to the container's `memory.max`, and `memory.swap.max` got the same value (more on swap below). The cgroup's `memory.events` file counts every OOM kill in it, which helps when the log has rotated.

## Which cgroup ran out: oom_memcg tells you

Limits nest, and the one that runs out is not always the one you set on the container. To show it, we made a cgroup with a 192 MiB `memory.max` and two child cgroups with no limit of their own, like a pod with two containers. A 96 MiB "sidecar" started first, then an "app" that kept growing:

```text
root@lab:~# journalctl -k --since "-3min" --no-pager | grep -E "constraint=|Killed process" | grep -E "lab-pod|python3" | tail -4 | sed -E "s/nodemask=\(null\),cpuset=[^,]*,mems_allowed=0,//"; grep oom_kill /sys/fs/cgroup/lab-pod/memory.events /sys/fs/cgroup/lab-pod/*/memory.events
Dec 24 22:44:01 lab kernel: oom-kill:constraint=CONSTRAINT_MEMCG,oom_memcg=/lab-pod,task_memcg=/lab-pod/sidecar,task=python3,pid=10311,uid=0
Dec 24 22:44:01 lab kernel: Memory cgroup out of memory: Killed process 10311 (python3) total-vm:133152kB, anon-rss:118516kB, file-rss:6656kB, shmem-rss:0kB, UID:0 pgtables:300kB oom_score_adj:0
Dec 24 22:44:02 lab kernel: oom-kill:constraint=CONSTRAINT_MEMCG,oom_memcg=/lab-pod,task_memcg=/lab-pod/app,task=python3,pid=10313,uid=0
Dec 24 22:44:02 lab kernel: Memory cgroup out of memory: Killed process 10313 (python3) total-vm:215072kB, anon-rss:196080kB, file-rss:6656kB, shmem-rss:0kB, UID:0 pgtables:456kB oom_score_adj:0
/sys/fs/cgroup/lab-pod/memory.events:oom_kill 2
/sys/fs/cgroup/lab-pod/app/memory.events:oom_kill 1
/sys/fs/cgroup/lab-pod/sidecar/memory.events:oom_kill 1
```

The app's growth pushed the parent over its limit, but the kernel killed the sidecar first, because at that moment the sidecar was the biggest process in the parent cgroup. The app then grew into the freed space and was killed a second later. Both lines say `oom_memcg=/lab-pod`: the parent's limit did it, not anything set on the sidecar. If a container keeps getting OOM-killed while its own usage looks flat, check whether `oom_memcg` points above it.

```diagram
{
  "type": "branch",
  "nodes": [
    { "label": "Exit code 137", "sub": "SIGKILL", "icon": "activity", "tone": "red" },
    { "label": "journalctl -k", "sub": "on the node", "icon": "server", "tone": "slate" }
  ],
  "branch": [
    { "label": "Memory cgroup out of memory: read oom_memcg", "variant": "bad" },
    { "label": "Out of memory + global_oom: the node ran out", "variant": "bad" },
    { "label": "No kernel line: stop timeout, probe, kill or eviction", "variant": "good" }
  ]
}
```

## Exit 137 without any OOM

Anything that sends SIGKILL produces 137. Two common senders in Docker are `docker kill` and `docker stop` that runs out of patience:

```text
root@lab:~# docker run -d --name worker python:3.13-alpine sleep 3600 >/dev/null; docker kill worker >/dev/null; docker wait worker; docker inspect worker --format "OOMKilled={{.State.OOMKilled}} ExitCode={{.State.ExitCode}}"
137
OOMKilled=false ExitCode=137

root@lab:~# docker run -d --name web python:3.13-alpine sleep 3600 >/dev/null; time docker stop web; docker inspect web --format "OOMKilled={{.State.OOMKilled}} ExitCode={{.State.ExitCode}}"
web

real	0m10.290s
user	0m0.014s
sys	0m0.012s
OOMKilled=false ExitCode=137
```

`docker stop` sends SIGTERM, waits 10 seconds, then sends SIGKILL. `sleep` running as PID 1 has no SIGTERM handler, and the kernel does not apply the default "terminate" action to PID 1 of a namespace, so it ignored the signal until the SIGKILL came. With `--init`, a small init process runs as PID 1 and passes the signal on:

```text
root@lab:~# docker run -d --name web-init --init python:3.13-alpine sleep 3600 >/dev/null; time docker stop web-init; docker inspect web-init --format "OOMKilled={{.State.OOMKilled}} ExitCode={{.State.ExitCode}}"
web-init

real	0m0.158s
user	0m0.010s
sys	0m0.012s
OOMKilled=false ExitCode=143
```

143 is 128 plus 15, SIGTERM. If your containers exit 137 on every deploy and the stop takes exactly the grace period, the fix is signal handling (an init, `exec` in your entrypoint script, or a SIGTERM handler), not memory. Our [Docker under the hood simulator](/games/docker-under-the-hood-simulator) walks through what PID 1 does in a container.

## OOMKilled can be true when the OOM did not end the container

Docker sets `OOMKilled` when the container's cgroup had an OOM kill, not when the OOM killed PID 1. We ran the script as a child of a shell that keeps running:

```text
root@lab:~# docker run -d --name jobs --memory=128m -v /root/oom/hog.py:/hog.py:ro python:3.13-alpine sh -c "python /hog.py 512 > /dev/null; echo child exited with \$?; sleep 3600" >/dev/null; sleep 4; docker logs jobs; docker inspect jobs --format "Status={{.State.Status}} OOMKilled={{.State.OOMKilled}} ExitCode={{.State.ExitCode}}"; grep oom_kill /sys/fs/cgroup/system.slice/docker-$(docker inspect -f "{{.Id}}" jobs).scope/memory.events; cat /sys/fs/cgroup/system.slice/docker-$(docker inspect -f "{{.Id}}" jobs).scope/memory.oom.group
child exited with 137
Killed
Status=running OOMKilled=true ExitCode=0
oom_kill 1
0
```

The child died with 137 and the container kept running, already flagged `OOMKilled=true`. When we later ended it with `docker kill`, it reported `OOMKilled=true ExitCode=137`, which reads like an OOM death but was not. Worker pools, `sh -c` wrappers and process managers all hit this. Check the kernel log time against the container's `FinishedAt` before you trust the flag.

## Kubernetes: the limit lives on two cgroups

In Kubernetes, `resources.limits.memory` ends up in cgroup v2 `memory.max`, in two places: on the container's cgroup and on the pod's cgroup, which holds the sum of the container limits. We ran the script in a pod with a 128Mi limit:

```yaml
resources:
  requests:
    memory: 64Mi
  limits:
    memory: 128Mi
```

`kubectl describe` showed the familiar block. `State` is the current attempt, `Last State` the one before:

```text
root@lab:~# kubectl get pod api; kubectl describe pod api | sed -n "/^Containers:/,/^Conditions:/p"
NAME   READY   STATUS      RESTARTS      AGE
api    0/1     OOMKilled   3 (62s ago)   82s
...
    State:          Terminated
      Reason:       OOMKilled
      Exit Code:    137
      Started:      Thu, 24 Dec 2026 22:47:38 +0000
      Finished:     Thu, 24 Dec 2026 22:47:39 +0000
    Last State:     Terminated
      Reason:       OOMKilled
      Exit Code:    137
      Started:      Thu, 24 Dec 2026 22:47:08 +0000
      Finished:     Thu, 24 Dec 2026 22:47:09 +0000
    Ready:          False
    Restart Count:  3
    Limits:
      memory:  128Mi
    Requests:
      memory:     64Mi
```

The pod events had no OOM entry at all, only `BackOff` with "Back-off restarting failed container". Alerts that watch events for OOMs miss this; watch `lastState.terminated.reason` instead (`kubectl get pod api -o jsonpath="{.status.containerStatuses[0].lastState}"` printed `"reason": "OOMKilled"` and `"exitCode": 137`).

The kernel log named the pod, not the container:

```text
root@lab:~# journalctl -k --since "-3min" --no-pager | grep -E "constraint=" | tail -1 | grep -oE "oom_memcg=[^,]*"
oom_memcg=/kubepods.slice/kubepods-burstable.slice/kubepods-burstable-podd77dd9f6_7348_448a_a75b_b1f80fa90be7.slice
```

On a running copy of the same pod, the files explain why:

```text
pod slice:       memory.max=134217728
api container:   memory.max=134217728 memory.oom.group=1
pause sandbox:   memory.max=max
```

Pod and container both had 128 MiB, and the pod also holds the small pause container, so the pod's counter reached the limit first. With one container per pod, an `oom_memcg` on the pod slice means the same thing as on the container. With several containers, it means the pod total ran out, and the container that died may not be the one that grew, as in the sidecar test above. The `kubepods-burstable` part of the path is the QoS class.

## Kubernetes kills the whole container, Docker does not

The `memory.oom.group=1` above is a real difference from Docker. With it set, the kernel kills every process in the cgroup when it kills one. We ran the same `sh -c` wrapper as in the Docker test, with a 128Mi limit:

```text
root@lab:~# kubectl apply -f jobs-pod.yaml >/dev/null; sleep 25; kubectl get pod jobs; kubectl logs jobs --previous 2>&1 | tail -2; kubectl get pod jobs -o jsonpath="{.status.containerStatuses[0].lastState.terminated}" | jq -c "{reason, exitCode}"
NAME   READY   STATUS      RESTARTS      AGE
jobs   0/1     OOMKilled   2 (22s ago)   25s
unable to retrieve container logs for containerd://eb0cf95d63d9b85f07f95e3a210e32add198fe2aef3c45024d08293491bf08d7{"reason":"OOMKilled","exitCode":137}

root@lab:~# journalctl -k --since "-2min" --no-pager | grep -E "Tasks in" | tail -1
Dec 24 22:49:02 lab kernel: Tasks in /kubepods.slice/kubepods-burstable.slice/kubepods-burstable-pod81a89576_efa8_4614_8ea8_c0d3695aa6a3.slice/cri-containerd-d6d4d610d452c29db787c98fa5e07db8a0f9cca64c823b93928683d738af349e.scope are going to be killed due to memory.oom.group set
```

The shell never printed "child exited", because the kernel killed it together with the script. The [kubelet configuration reference](https://kubernetes.io/docs/reference/config-api/kubelet-config.v1beta1/) documents the switch: `singleProcessOOMKill`, which defaults to `false` on cgroup v2, so the kubelet sets `memory.oom.group`. Set it to `true` and processes are killed one at a time, as in Docker. Note that the [resource management docs](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/) still describe the kernel "stopping one of the processes in the container"; on our cgroup v2 node, it stopped all of them.

## A liveness probe also exits 137

A failed liveness probe makes the kubelet restart the container: SIGTERM, then SIGKILL after `terminationGracePeriodSeconds`. We used `sleep` as PID 1 again, a probe that always fails, and a 5 second grace period:

```text
root@lab:~# kubectl apply -f probe-pod.yaml >/dev/null; sleep 40; kubectl get pod web; kubectl describe pod web | sed -n "/Last State/,/Restart Count/p"; kubectl get events --field-selector involvedObject.name=web -o custom-columns=REASON:.reason,MESSAGE:.message | grep -E "Unhealthy|Killing" | head -3
NAME   READY   STATUS    RESTARTS      AGE
web    1/1     Running   2 (20s ago)   40s
    Last State:     Terminated
      Reason:       Error
      Exit Code:    137
      Started:      Thu, 24 Dec 2026 22:49:43 +0000
      Finished:     Thu, 24 Dec 2026 22:49:53 +0000
    Ready:          True
    Restart Count:  2
Unhealthy   Liveness probe failed:
Killing     Container web failed liveness probe, will be restarted
```

`Reason: Error` with 137 and an `Unhealthy` event is the probe, not memory. `Finished` minus `Started` was 10 seconds: the 5 second initial delay plus the 5 second grace period. A slow app that is busy collecting garbage under memory pressure can fail its probe, so this one can still be memory related, but no limit was hit.

## Node-pressure eviction is not an OOM kill

When the node runs low on memory, the kubelet evicts pods before the kernel has to step in. The default hard threshold on Linux is `memory.available<100Mi`, per the [node-pressure eviction docs](https://kubernetes.io/docs/concepts/scheduling-eviction/node-pressure-eviction/). On a 4 GB node that is hard to hit cleanly, so we started k3s with `eviction-hard=memory.available<1500Mi` and ran a pod with no requests or limits that allocated 2 GiB:

```text
root@lab:~# kubectl get pod batch; kubectl describe pod batch | sed -n "/^Status:/,/^IP:/p;/^    State:/,/Restart Count/p"
NAME    READY   STATUS                   RESTARTS   AGE
batch   0/1     ContainerStatusUnknown   1          21s
Status:           Failed
Reason:           Evicted
Message:          The node was low on resource: memory. Threshold quantity: 1500Mi, available: 998596Ki. Container batch was using 2056004Ki, request is 0, has larger consumption of memory.
IP:               10.42.0.9
    State:          Terminated
      Reason:       ContainerStatusUnknown
      Message:      The container could not be located when the pod was terminated
      Exit Code:    137
...
```

The kernel logged no OOM kill during this test, and the k3s log showed `Eviction manager: pod is evicted successfully pod="default/batch"`. The node reported `MemoryPressure True`. Three things tell eviction apart from an OOM kill: the pod `Reason: Evicted` with a message naming the threshold, an `Evicted` event, and a pod that is `Failed` instead of restarting. The docs also say hard eviction uses a 0 second grace period, and that pods using more than their requests are evicted first. Setting memory requests close to real usage is what protects a pod here, not limits.

## When the whole node runs out

With no cgroup limit in the way, the kernel's global OOM killer picks a victim across the node. We ran the script on the host with no limit:

```text
root@lab:~# python3 /root/oom/hog.py 8192 | tail -1; echo "exit code: ${PIPESTATUS[0]}"; journalctl -k --since "-1min" --no-pager | grep -E "constraint=|Killed process|Out of memory" | tail -2 | sed -E "s/nodemask=\(null\),//"
allocated 3104 MiB
exit code: 137
Dec 24 22:51:32 lab kernel: oom-kill:constraint=CONSTRAINT_NONE,cpuset=user.slice,mems_allowed=0,global_oom,task_memcg=/user.slice/user-0.slice/session-147.scope,task=python3,pid=16490,uid=0
Dec 24 22:51:32 lab kernel: Out of memory: Killed process 16490 (python3) total-vm:3229732kB, anon-rss:3214328kB, file-rss:2304kB, shmem-rss:0kB, UID:0 pgtables:6360kB oom_score_adj:0
```

`Out of memory:` instead of `Memory cgroup out of memory:`, `CONSTRAINT_NONE`, `global_oom` and no `oom_memcg`. On a Kubernetes node, the victim depends on `oom_score_adj`, which the kubelet sets per QoS class: 1000 for BestEffort and -997 for Guaranteed, per the eviction docs. A container killed this way did nothing wrong against its own limit. The node was overcommitted, usually because limits add up to more than its memory. Our post on [right-sizing with VPA and Karpenter](/posts/right-sizing-kubernetes-resources-vpa-karpenter) covers setting requests from real usage.

## memory.high throttles and never exits 137

cgroup v2 has a second memory setting, `memory.high`, which slows a cgroup down instead of killing it. We set `memory.high` to 128 MiB with no `memory.max` and ran the script for 30 seconds:

```text
root@lab:~# H=/sys/fs/cgroup/lab-high; mkdir $H && echo 128M > $H/memory.high && echo 0 > $H/memory.swap.max && cat $H/memory.max; START=$(date +%s); timeout 30 bash -c "echo \$\$ > $H/cgroup.procs; exec python3 /root/oom/hog.py 256" | tail -2; echo "exit code: ${PIPESTATUS[0]} after $(( $(date +%s) - START )) s"; grep -E "^(high|max|oom_kill) " $H/memory.events
max
allocated 96 MiB
allocated 112 MiB
exit code: 124 after 30 s
high 1112
max 0
oom_kill 0
```

It reached 112 MiB in under a second and then made no progress for the rest of the 30 seconds. The exit code 124 is `timeout` stopping it, not the kernel. A process stuck like this looks hung, not killed. The `high` counter in `memory.events` gives it away. Docker has no flag for `memory.high`, and Kubernetes only writes it with the MemoryQoS feature. Our [memory.high vs memory.max measurements](/posts/cgroup-v2-memory-high-vs-memory-max-measured) have the numbers for how slow it gets.

## Swap moves the kill, it does not remove it

When the host has swap, `docker run --memory=128m` without `--memory-swap` lets the container use 128 MiB of swap on top of its 128 MiB of RAM: Docker writes the same value to `memory.swap.max`. We added a 1 GiB swap file and ran the script to 192 MiB:

```text
root@lab:~# docker run -d --name swapper --memory=128m -v /root/oom/hog.py:/hog.py:ro python:3.13-alpine python /hog.py 192 >/dev/null; sleep 20; docker logs swapper | tail -1; CG=/sys/fs/cgroup/system.slice/docker-$(docker inspect -f "{{.Id}}" swapper).scope; echo "memory.current=$(( $(cat $CG/memory.current) >> 20 )) MiB swap.current=$(( $(cat $CG/memory.swap.current) >> 20 )) MiB"; docker inspect swapper --format "Status={{.State.Status}} OOMKilled={{.State.OOMKilled}}"; docker rm -f swapper >/dev/null
holding
memory.current=111 MiB swap.current=85 MiB
Status=running OOMKilled=false

root@lab:~# docker run --rm --memory=128m --memory-swap=128m -v /root/oom/hog.py:/hog.py:ro python:3.13-alpine python /hog.py 192 | tail -1; echo "exit code: ${PIPESTATUS[0]}"
allocated 96 MiB
exit code: 137
```

With swap allowed, the container survived at 192 MiB with 85 MiB swapped out. With `--memory-swap=128m` (the same value as `--memory`, which means no swap), it died at 96 MiB as before. Asked for 512 MiB with swap allowed, it died after 192 MiB. So the same image can exit 137 on a host without swap and run fine on one with swap, only slower. We did not test swap on Kubernetes.

## Find the limit in five steps

1. Get the exit details: `docker inspect <c> --format "{{json .State}}"`, or `kubectl describe pod` and read `Last State`, `Reason` and `Exit Code`.
2. If the reason is `Evicted`, or the pod is `Failed` with an eviction message, it was kubelet eviction. Fix requests and node capacity.
3. If it is `Error` with 137, check events for `Unhealthy` and compare the run time with the grace period. That points at probes or signal handling.
4. For `OOMKilled`, read the kernel log on the node at `Finished`: `journalctl -k | grep -E "oom-kill|Killed process"`. A container scope in `oom_memcg` is its own limit; a pod slice is the pod total; `global_oom` is the node.
5. Only then compare the limit with real usage, measured over a full run, not a quiet hour.

Our post on [restarting a container in a pod](/posts/how-to-restart-container-within-pod) has a table of the other reasons and exit codes for step 1, and you can practise `kubectl describe` in the [Kubernetes terminal simulator](/games/kubernetes-terminal-simulator).

## What we would do

Treat 137 as "something sent SIGKILL" and find the sender before changing a number. The kernel log is the one source that names the cgroup whose limit ran out; `OOMKilled` and `Reason: OOMKilled` are good hints, and in Docker `OOMKilled` can be set by a child process. In Kubernetes, set memory requests close to real usage and limits with headroom over the peak, and alert on `lastState.terminated.reason` instead of events.

If containers exit 137 on every stop or deploy, fix signal handling first: an init process, `exec` in entrypoint scripts, or a SIGTERM handler. That is cheaper than any memory change and makes shutdowns clean.

## What we did not check

- cgroup v1 hosts. The field names in the kernel line are the same, but Docker's and the kubelet's OOM detection and `memory.oom.group` differ.
- Swap on Kubernetes nodes (the NodeSwap feature), and Docker's `--oom-kill-disable`.
- How Docker and Kubernetes report a container killed by a node-wide OOM; we ran that test on the host, not in a container.
- Managed Kubernetes (EKS, GKE, AKS) and other runtimes such as CRI-O. Node log access and the cgroup paths differ there.
- Java, Go and Node.js runtimes that size their heap from the cgroup limit; see [how much memory a CI build needs](/posts/how-much-memory-does-a-ci-build-need) for builds that hit the limit.
