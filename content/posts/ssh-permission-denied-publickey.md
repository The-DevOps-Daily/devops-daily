---
title: 'Permission Denied (publickey): Debug SSH and Git Keys With -v'
excerpt: 'We reproduced every common cause of "Permission denied (publickey)" on a lab OpenSSH server and on GitHub, and pasted the ssh -v and sshd log lines that tell each one apart: wrong key, wrong user, file modes, too many agent keys, rejected key types and passphrase keys in CI.'
category:
  name: 'Linux'
  slug: 'linux'
date: '2027-01-07'
publishedAt: '2027-01-07T09:00:00Z'
updatedAt: '2027-01-07T09:00:00Z'
readingTime: '13 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Linux
  - SSH
  - OpenSSH
  - Git
  - GitHub
  - Troubleshooting
  - Security
---

`Permission denied (publickey)` means the server rejected every key your client offered, or your client had no key it could use. The message is the same for every cause, and the server never tells the client why. That is on purpose: a server that explains failed logins helps attackers too.

The reason is still easy to find. `ssh -v` shows which keys the client offered and whether the server accepted any of them, and the server's auth log names the problem when the cause is on the server side. We reproduced seven causes on a lab OpenSSH server and one more against GitHub, and every output below is pasted from those runs.

Our advice: run `ssh -v` first and read three lines (`Authenticating to ... as`, `Offering public key` and `Server accepts key`). They tell you which half of the problem you have in under a minute. Then look at the server log only if the right key was offered and still refused.

## Find your cause from ssh -v

Each row is a case we reproduced. The left column is what `ssh -v` printed on the client; the middle column is what sshd logged at `LogLevel VERBOSE`.

| What `ssh -v` shows                                        | What the server logs                                     | Cause                                                     | Fix                                                      |
| ---------------------------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------- |
| Your key is offered, no `Server accepts key`               | `Failed publickey for deploy ... SHA256:...`             | Key not in `authorized_keys`                              | Add the `.pub` line to the server                        |
| `Authenticating to ... as 'ubuntu'`                        | `Invalid user ubuntu`                                    | Wrong remote user                                         | `ssh user@host` or `User` in `~/.ssh/config`             |
| Your key is offered, no `Server accepts key`               | `Authentication refused: bad ownership or modes for ...` | Group or world writable home, `.ssh` or `authorized_keys` | `chmod go-w ~`, `chmod 700 ~/.ssh`, `chmod 600` the file |
| `Too many authentication failures`, your key never offered | `maximum authentication attempts exceeded`               | The agent offers its keys first                           | `IdentitiesOnly yes` plus `IdentityFile`                 |
| `Skipping ssh-rsa key ... not supported by server`         | Nothing useful                                           | Key or signature type not allowed by the server           | Use an Ed25519 key                                       |
| `Server accepts key`, then denied                          | `Postponed publickey for deploy`                         | Passphrase key with no agent and no terminal              | Load the key into `ssh-agent` first                      |

## Prerequisites

- An OpenSSH client. The lab used OpenSSH 10.0p2 (Alpine 3.22) and the GitHub test used OpenSSH 9.2p1 (Debian 12). The debug lines below exist in both.
- For the server-side checks, a way to read the server's auth log: `journalctl -u ssh` on Debian and Ubuntu, `journalctl -u sshd` on RHEL and Fedora, or `/var/log/auth.log` and `/var/log/secure` on older systems.
- If you cannot reach the host at all, this is the wrong error. See [fixing SSH "Could not resolve hostname"](/posts/ssh-could-not-resolve-hostname-error) for name lookup failures.

## How we reproduced it

We ran OpenSSH 10.0p2 in an Alpine 3.22 container with no network interfaces except loopback, so nothing in the lab was reachable from outside. The server account is `deploy`; the client is a second user, `alice`, connecting to `127.0.0.1`. sshd ran with `PasswordAuthentication no` and `LogLevel VERBOSE`, so publickey was the only way in.

VERBOSE logs the fingerprint of each rejected key. At the default INFO level, expect fewer lines. The OpenSSH 10 server also logged `srclimit_penalise: ... deferred penalty of 5 seconds` after our first failed login; that is the per-source penalty added in OpenSSH 9.8. We exempted `127.0.0.1` from it so the repeated test logins were not slowed down.

For GitHub we generated a fresh key that is not registered with any account. We did not test with a key that GitHub knows; where the post describes that case, it says so and links to GitHub's docs.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "Pick user", "sub": "user@ or User", "icon": "gear", "tone": "slate" },
    { "label": "Offer keys", "sub": "agent, then files", "icon": "lock", "tone": "blue" },
    { "label": "Check file", "sub": "authorized_keys + modes", "icon": "server", "tone": "violet" },
    { "label": "Sign", "sub": "needs the private key", "icon": "shield", "tone": "amber" },
    { "label": "Logged in", "icon": "check", "tone": "green" }
  ]
}
```

Every cause in this post breaks one of those five steps. `ssh -v` tells you which one.

## The three lines to read in ssh -v

The client prints its whole decision in `-v` output, and three kinds of lines carry the answer. This is the full successful case after we fixed the key:

```text
alice@sshlab:~$ ssh -v deploy@127.0.0.1 "echo logged in as \$(whoami)" 2>&1 | grep -E "Offering|Server accepts|Authenticated|logged in"
debug1: Offering public key: /home/alice/.ssh/id_ed25519 ED25519 SHA256:04KJQZloAPvEaXvJPyAt2GbqLhpdnvknfoTnTTbsQzw
debug1: Server accepts key: /home/alice/.ssh/id_ed25519 ED25519 SHA256:04KJQZloAPvEaXvJPyAt2GbqLhpdnvknfoTnTTbsQzw
Authenticated to 127.0.0.1 ([127.0.0.1]:22) using "publickey".
debug1: Sending command: echo logged in as $(whoami)
logged in as deploy
```

`Offering public key` is the client asking "would you take this key?". `Server accepts key` is the server saying yes, the key is in `authorized_keys` and the file passed its checks. After that the client still has to sign with the private key, which is where passphrase problems show up.

The third line is earlier in the output: `Authenticating to 127.0.0.1:22 as 'deploy'`. If that user name is wrong, nothing else matters. Use `-vvv` only when `-v` is not enough; it adds packet-level detail that rarely helps with key problems.

## The key is not in authorized_keys

This is the most common cause. Here `deploy`'s `authorized_keys` holds alice's old laptop key, and alice connects with her new one:

```text
alice@sshlab:~$ ssh -v deploy@127.0.0.1 true
...
debug1: Authenticating to 127.0.0.1:22 as 'deploy'
...
debug1: Will attempt key: /home/alice/.ssh/id_rsa
debug1: Will attempt key: /home/alice/.ssh/id_ecdsa
debug1: Will attempt key: /home/alice/.ssh/id_ecdsa_sk
debug1: Will attempt key: /home/alice/.ssh/id_ed25519 ED25519 SHA256:04KJQZloAPvEaXvJPyAt2GbqLhpdnvknfoTnTTbsQzw
debug1: Will attempt key: /home/alice/.ssh/id_ed25519_sk
debug1: Will attempt key: /home/alice/.ssh/id_xmss
debug1: Trying private key: /home/alice/.ssh/id_rsa
debug1: Trying private key: /home/alice/.ssh/id_ecdsa
debug1: Trying private key: /home/alice/.ssh/id_ecdsa_sk
debug1: Offering public key: /home/alice/.ssh/id_ed25519 ED25519 SHA256:04KJQZloAPvEaXvJPyAt2GbqLhpdnvknfoTnTTbsQzw
debug1: Authentications that can continue: publickey
debug1: Trying private key: /home/alice/.ssh/id_ed25519_sk
debug1: Trying private key: /home/alice/.ssh/id_xmss
debug1: No more authentication methods to try.
deploy@127.0.0.1: Permission denied (publickey).
```

The client offered `id_ed25519` and the server answered `Authentications that can continue: publickey`, which means "no, try another". The `Trying private key` lines for files that do not exist are normal; the client walks the default list.

The server log names the fingerprint it refused:

```text
Failed publickey for deploy from 127.0.0.1 port 54424 ssh2: ED25519 SHA256:04KJQZloAPvEaXvJPyAt2GbqLhpdnvknfoTnTTbsQzw
Connection closed by authenticating user deploy 127.0.0.1 port 54424 [preauth]
```

To prove the mismatch, compare fingerprints on both sides with `ssh-keygen -lf`. It reads both a single `.pub` file and a whole `authorized_keys` file:

```text
alice@sshlab:~$ ssh-keygen -lf .ssh/id_ed25519.pub; ssh-keygen -lf .ssh/old_ed25519.pub
256 SHA256:04KJQZloAPvEaXvJPyAt2GbqLhpdnvknfoTnTTbsQzw alice@laptop (ED25519)
256 SHA256:jfefprNOvbxnHSF17f837kaQDWUXEeJcPCXMbP72seA alice@old-laptop (ED25519)

root@sshlab:~# ssh-keygen -lf /home/deploy/.ssh/authorized_keys
256 SHA256:jfefprNOvbxnHSF17f837kaQDWUXEeJcPCXMbP72seA alice@old-laptop (ED25519)
```

The fix is to append the right public key, one key per line. `ssh-copy-id -i ~/.ssh/id_ed25519.pub deploy@host` does it for you if you still have another way in. If not, add the line through the console of your cloud provider or whoever runs the server.

```bash
# On the server, as the target user (or as root, then fix ownership)
cat id_ed25519.pub >> ~/.ssh/authorized_keys
```

## You are logging in as the wrong user

The client shows the same denial for a user that does not exist and for a user that exists but does not have your key. Only the server log tells them apart:

```text
alice@sshlab:~$ ssh ubuntu@127.0.0.1 true; ssh root@127.0.0.1 true
ubuntu@127.0.0.1: Permission denied (publickey).
root@127.0.0.1: Permission denied (publickey).

root@sshlab:~# tail -6 /var/log/sshd.log | grep -vE "^Connection from"
Invalid user ubuntu from 127.0.0.1 port 41902
Connection closed by invalid user ubuntu 127.0.0.1 port 41902 [preauth]
Failed publickey for root from 127.0.0.1 port 41912 ssh2: ED25519 SHA256:04KJQZloAPvEaXvJPyAt2GbqLhpdnvknfoTnTTbsQzw
Connection closed by authenticating user root 127.0.0.1 port 41912 [preauth]
```

The quiet version of this mistake is leaving the user out. `ssh host` logs in with your local user name, and `-v` shows it:

```text
alice@sshlab:~$ ssh -v 127.0.0.1 true 2>&1 | grep -E "Authenticating to|Permission denied"
debug1: Authenticating to 127.0.0.1:22 as 'alice'
alice@127.0.0.1: Permission denied (publickey).
```

Cloud images each have their own default user (`ubuntu`, `ec2-user`, `debian`, `root` and others), so check the image docs. Put the user in `~/.ssh/config` once, and check what the client will really use with `ssh -G`, which prints the final config without connecting:

```text
alice@sshlab:~$ ssh -G lab | grep -E "^(user|hostname|port|identityfile|identitiesonly) "
user deploy
hostname 127.0.0.1
port 22
identitiesonly yes
identityfile ~/.ssh/id_ed25519
```

## sshd refuses group-writable files (StrictModes)

With `StrictModes yes`, the default, sshd ignores `authorized_keys` if another user could have changed it. That covers the file, the `.ssh` directory and the home directory above it. The client sees a normal denial; the server log says exactly which path is wrong.

We broke each one in turn. A group-writable `.ssh` directory (`chmod 775`):

```text
alice@sshlab:~$ ssh -v deploy@127.0.0.1 true 2>&1 | grep -E "Offering|Server accepts|Authenticated|denied"
debug1: Offering public key: /home/alice/.ssh/id_ed25519 ED25519 SHA256:04KJQZloAPvEaXvJPyAt2GbqLhpdnvknfoTnTTbsQzw
deploy@127.0.0.1: Permission denied (publickey).

root@sshlab:~# tail -3 /var/log/sshd.log | grep -v "^Connection from"
Authentication refused: bad ownership or modes for directory /home/deploy/.ssh
Failed publickey for deploy from 127.0.0.1 port 48918 ssh2: ED25519 SHA256:04KJQZloAPvEaXvJPyAt2GbqLhpdnvknfoTnTTbsQzw
Connection closed by authenticating user deploy 127.0.0.1 port 48918 [preauth]
```

A world-writable `authorized_keys` (`chmod 666`) and a group-writable home directory (`chmod 775 /home/deploy`) gave the same client output and these server lines:

```text
Authentication refused: bad ownership or modes for file /home/deploy/.ssh/authorized_keys
Authentication refused: bad ownership or modes for directory /home/deploy
```

The home directory case catches people most often, because nobody thinks of `~` as part of SSH. A shared group setup or a careless `chmod -R g+w` on a home directory is enough. The fix:

```bash
chmod go-w ~                       # home: not writable by group or others
chmod 700 ~/.ssh
chmod 600 ~/.ssh/authorized_keys
chown -R "$USER:$USER" ~/.ssh      # owned by the user, not root
```

Do not turn `StrictModes` off to make the error go away. It protects you from another local user adding their key to your account.

The client has its own version of this check. A private key that others can read is skipped, and the client says so without needing `-v`:

```text
alice@sshlab:~$ chmod 644 .ssh/id_ed25519; ssh deploy@127.0.0.1 true
@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@
@         WARNING: UNPROTECTED PRIVATE KEY FILE!          @
@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@
Permissions 0644 for '/home/alice/.ssh/id_ed25519' are too open.
It is required that your private key files are NOT accessible by others.
This private key will be ignored.
Load key "/home/alice/.ssh/id_ed25519": bad permissions
deploy@127.0.0.1: Permission denied (publickey).
```

`chmod 600` on the private key fixes it. This one shows up often after copying keys from a USB stick or a Windows machine.

## Too many authentication failures: the agent offers its keys first

sshd allows six attempts per connection by default (`MaxAuthTries 6`), and every key the client offers counts as one. The client offers agent keys before key files. With six unrelated keys in the agent, the right key never gets a turn:

```text
alice@sshlab:~$ ssh-add -l
256 SHA256:Uu3XlbCJhf9Y0afHMZtIqSA4MgNRhINNH97xsH0T4S8 github (ED25519)
256 SHA256:efdxpKaY8ZkrtJxj8jelaUOPeZxoamYrVT0dSum8Diw gitlab (ED25519)
256 SHA256:K20Z1GAHtqS5TgwhbZ+kWdRWCgwHBZeq0h46ulps9qM work-vpn (ED25519)
256 SHA256:wN6fz7MnU/5+p7xBbKk6LD5kZpXU4v7MF+N8EPoTA/M staging (ED25519)
256 SHA256:CbJEJ+7R0S69tnoHO1Uxmh1LfiJ+CQdrQzMfICoIlfQ prod-old (ED25519)
256 SHA256:12peibM0IbkIP22TN/8EsNPCK8xwhfqR9b1aw7bNYgI client-a (ED25519)

alice@sshlab:~$ ssh -v deploy@127.0.0.1 true 2>&1 | grep -E "Will attempt|Offering|Server accepts|Authenticated|denied|disconnect|Too many"
debug1: Will attempt key: github ED25519 SHA256:Uu3XlbCJhf9Y0afHMZtIqSA4MgNRhINNH97xsH0T4S8 agent
debug1: Will attempt key: gitlab ED25519 SHA256:efdxpKaY8ZkrtJxj8jelaUOPeZxoamYrVT0dSum8Diw agent
debug1: Will attempt key: work-vpn ED25519 SHA256:K20Z1GAHtqS5TgwhbZ+kWdRWCgwHBZeq0h46ulps9qM agent
debug1: Will attempt key: staging ED25519 SHA256:wN6fz7MnU/5+p7xBbKk6LD5kZpXU4v7MF+N8EPoTA/M agent
debug1: Will attempt key: prod-old ED25519 SHA256:CbJEJ+7R0S69tnoHO1Uxmh1LfiJ+CQdrQzMfICoIlfQ agent
debug1: Will attempt key: client-a ED25519 SHA256:12peibM0IbkIP22TN/8EsNPCK8xwhfqR9b1aw7bNYgI agent
debug1: Will attempt key: /home/alice/.ssh/id_rsa
debug1: Will attempt key: /home/alice/.ssh/id_ecdsa
debug1: Will attempt key: /home/alice/.ssh/id_ecdsa_sk
debug1: Will attempt key: /home/alice/.ssh/id_ed25519 ED25519 SHA256:04KJQZloAPvEaXvJPyAt2GbqLhpdnvknfoTnTTbsQzw
debug1: Will attempt key: /home/alice/.ssh/id_ed25519_sk
debug1: Will attempt key: /home/alice/.ssh/id_xmss
debug1: Offering public key: github ED25519 SHA256:Uu3XlbCJhf9Y0afHMZtIqSA4MgNRhINNH97xsH0T4S8 agent
debug1: Offering public key: gitlab ED25519 SHA256:efdxpKaY8ZkrtJxj8jelaUOPeZxoamYrVT0dSum8Diw agent
debug1: Offering public key: work-vpn ED25519 SHA256:K20Z1GAHtqS5TgwhbZ+kWdRWCgwHBZeq0h46ulps9qM agent
debug1: Offering public key: staging ED25519 SHA256:wN6fz7MnU/5+p7xBbKk6LD5kZpXU4v7MF+N8EPoTA/M agent
debug1: Offering public key: prod-old ED25519 SHA256:CbJEJ+7R0S69tnoHO1Uxmh1LfiJ+CQdrQzMfICoIlfQ agent
debug1: Offering public key: client-a ED25519 SHA256:12peibM0IbkIP22TN/8EsNPCK8xwhfqR9b1aw7bNYgI agent
Received disconnect from 127.0.0.1 port 22:2: Too many authentication failures
```

The client lined up `id_ed25519` as the tenth key, after the six agent keys and three files that do not exist, and the server hung up after the sixth offer. The server log ends with `maximum authentication attempts exceeded for deploy` and `Too many authentication failures [preauth]`. Depending on how many keys you have, you may get this message or a plain `Permission denied (publickey)`.

The trap is that `-i` alone does not help. The client still offers the agent keys first, and the result was the same:

```text
alice@sshlab:~$ ssh -i ~/.ssh/id_ed25519 deploy@127.0.0.1 true
Received disconnect from 127.0.0.1 port 22:2: Too many authentication failures
Disconnected from 127.0.0.1 port 22
```

`IdentitiesOnly yes` tells the client to offer only the keys you name. With it, the right key went first and was accepted:

```text
alice@sshlab:~$ ssh -v -o IdentitiesOnly=yes -i ~/.ssh/id_ed25519 deploy@127.0.0.1 "echo ok" 2>&1 | grep -E "Will attempt|Offering|Server accepts|Authenticated|^ok"
debug1: Will attempt key: /home/alice/.ssh/id_ed25519 ED25519 SHA256:04KJQZloAPvEaXvJPyAt2GbqLhpdnvknfoTnTTbsQzw explicit
debug1: Offering public key: /home/alice/.ssh/id_ed25519 ED25519 SHA256:04KJQZloAPvEaXvJPyAt2GbqLhpdnvknfoTnTTbsQzw explicit
debug1: Server accepts key: /home/alice/.ssh/id_ed25519 ED25519 SHA256:04KJQZloAPvEaXvJPyAt2GbqLhpdnvknfoTnTTbsQzw explicit
Authenticated to 127.0.0.1 ([127.0.0.1]:22) using "publickey".
ok
```

Make it permanent with a host block. This is the config we used, and it also worked with all six agent keys loaded:

```text
Host lab
  HostName 127.0.0.1
  User deploy
  IdentityFile ~/.ssh/id_ed25519
  IdentitiesOnly yes
```

Raising `MaxAuthTries` on the server hides the problem and gives password guessers more tries. Fix the client instead. The same pattern for Git, with `core.sshCommand` and per-repository keys, is in [how to specify a private SSH key for Git](/posts/specify-private-ssh-key-for-git-commands).

## The server rejects the key type

Servers can limit which key and signature types they accept with `PubkeyAcceptedAlgorithms`. When your key's type is not on the list, the server log stays quiet and the answer is on the client side. We set the lab server to accept Ed25519 only and connected with an RSA key that was in `authorized_keys`:

```text
alice@sshlab:~$ ssh -v -o IdentitiesOnly=yes -i .ssh/build_rsa deploy@127.0.0.1 echo ok 2>&1 | grep -E "server-sig-algs|Will attempt|Offering|Server accepts|Authenticated|^ok|denied|mutual|Skipping" | sort -u
debug1: Skipping ssh-rsa key .ssh/build_rsa - corresponding algorithm not supported by server
debug1: kex_ext_info_client_parse: server-sig-algs=<ssh-ed25519,sk-ssh-ed25519@openssh.com>
deploy@127.0.0.1: Permission denied (publickey).
```

The client read the server's `server-sig-algs` list, saw no RSA algorithm and did not even offer the key. The server only logged `Connection closed by authenticating user deploy ... [preauth]`. If you have shell access, `sshd -T | grep pubkeyacceptedalgorithms` shows the server's effective list.

The more common version is the old SHA-1 `ssh-rsa` signature. OpenSSH 7.2 added `rsa-sha2-256` and `rsa-sha2-512` signatures for the same RSA keys, and OpenSSH 8.8 turned `ssh-rsa` (SHA-1) off by default. On the lab server's default config, the same RSA key logged in fine. Forcing the client to sign the old way failed with the same skip message:

```text
alice@sshlab:~$ ssh -v -o IdentitiesOnly=yes -o PubkeyAcceptedAlgorithms=ssh-rsa -i .ssh/build_rsa deploy@127.0.0.1 echo ok 2>&1 | grep -E "Will attempt|Offering|Server accepts|Authenticated|^ok|denied|mutual|sign|Skipping"
debug1: Skipping ssh-rsa key .ssh/build_rsa - corresponding algorithm not supported by server
deploy@127.0.0.1: Permission denied (publickey).
```

You hit this with old clients and libraries that can only sign with `ssh-rsa`, or with a client config that someone pinned to `ssh-rsa` years ago. The fix that lasts is a new Ed25519 key: `ssh-keygen -t ed25519`. GitHub is removing `ssh-rsa` signatures on January 13, 2027; our post on [the GitHub ssh-rsa removal](/posts/github-ssh-algorithm-removal) shows how to test each client before then.

## Passphrase key in CI: "Server accepts key", then denied

This is the case where the debug output looks like success. We added a passphrase-protected key to `authorized_keys` and connected without an agent and without a terminal, the way a CI job does:

```text
alice@sshlab:~$ ssh -v -o BatchMode=yes -o IdentitiesOnly=yes -i .ssh/ci_ed25519 deploy@127.0.0.1 echo ok 2>&1 | sed -n "/Next authentication method/,\$p"
debug1: Next authentication method: publickey
debug1: Will attempt key: .ssh/ci_ed25519 ED25519 SHA256:FXaPEWXH0CZbHNcYKvB0hJn6iu32yXgiZ0iXMp1DF4c explicit
debug1: Offering public key: .ssh/ci_ed25519 ED25519 SHA256:FXaPEWXH0CZbHNcYKvB0hJn6iu32yXgiZ0iXMp1DF4c explicit
debug1: Server accepts key: .ssh/ci_ed25519 ED25519 SHA256:FXaPEWXH0CZbHNcYKvB0hJn6iu32yXgiZ0iXMp1DF4c explicit
debug1: No more authentication methods to try.
deploy@127.0.0.1: Permission denied (publickey).
```

The server accepted the public key, so the server side is fine. The client then needed the private key to sign, could not decrypt it without the passphrase, and gave up. The server logged `Postponed publickey for deploy`, which means "waiting for a signature that never came". Without `BatchMode`, the client tried to prompt and the debug output said `read_passphrase: can't open /dev/tty: No such device or address`.

The fix is to load the key into an agent before the SSH or Git step. With the passphrase in a CI secret, `SSH_ASKPASS` feeds it to `ssh-add` without a terminal:

```text
alice@sshlab:~$ eval $(ssh-agent) >/dev/null
alice@sshlab:~$ printf '#!/bin/sh\necho "$KEY_PASSPHRASE"\n' > askpass.sh; chmod 700 askpass.sh
alice@sshlab:~$ KEY_PASSPHRASE="correct horse" SSH_ASKPASS=./askpass.sh SSH_ASKPASS_REQUIRE=force ssh-add .ssh/ci_ed25519 </dev/null
Identity added: .ssh/ci_ed25519 (alice@ci)
alice@sshlab:~$ ssh -o BatchMode=yes -o IdentitiesOnly=yes -i .ssh/ci_ed25519 deploy@127.0.0.1 echo ok
ok
```

Many teams skip the passphrase on a dedicated, narrowly scoped deploy key and protect it as a CI secret instead. Either way, the key must be in the agent or unencrypted by the time `ssh` runs.

## git@github.com: Permission denied (publickey)

On GitHub the server side is GitHub's, so you only have the client view. GitHub's SSH user is always `git`; your account is picked by which key you present. We tested with a fresh Ed25519 key that is not registered with any GitHub account. So that no other key could be offered, every GitHub command ran with `-F /dev/null -o IdentitiesOnly=yes -o IdentityAgent=none -i id_ed25519` (through `GIT_SSH_COMMAND` for Git); we leave those options out below to keep the commands readable.

```text
$ ssh -T git@github.com
Warning: Permanently added 'github.com' (ED25519) to the list of known hosts.
git@github.com: Permission denied (publickey).
```

The `-v` output has the same shape as in the lab: one key offered, no `Server accepts key`. The host key fingerprint matches the one [GitHub publishes](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints), which is worth checking the first time you connect:

```text
$ ssh -vT git@github.com 2>&1 | grep -E "OpenSSH_|Server host key|Authenticating to|Will attempt|Offering|Server accepts|Authentications that can|denied|No more"
OpenSSH_9.2p1 Debian-2+deb12u10, OpenSSL 3.0.22 25 Aug 2026
debug1: Local version string SSH-2.0-OpenSSH_9.2p1 Debian-2+deb12u10
debug1: Authenticating to github.com:22 as 'git'
debug1: Server host key: ssh-ed25519 SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU
debug1: Will attempt key: id_ed25519 ED25519 SHA256:YdcTULW3cb+Pf6gmxbRwM3SJg8HeN0JM1eyGN19UpkU explicit
debug1: Authentications that can continue: publickey
debug1: Offering public key: id_ed25519 ED25519 SHA256:YdcTULW3cb+Pf6gmxbRwM3SJg8HeN0JM1eyGN19UpkU explicit
debug1: Authentications that can continue: publickey
debug1: No more authentication methods to try.
git@github.com: Permission denied (publickey).
```

Through Git, the same failure adds two lines. This is `git ls-remote` against a public repository, which still needs a valid key over SSH:

```text
$ git ls-remote git@github.com:The-DevOps-Daily/devops-daily.git
git@github.com: Permission denied (publickey).
fatal: Could not read from remote repository.

Please make sure you have the correct access rights
and the repository exists.
```

To see which key Git offers, run the Git command with SSH debug output: `GIT_SSH_COMMAND="ssh -v" git fetch`. Then compare the offered fingerprint with the keys in your GitHub settings. GitHub's settings page shows SHA256 fingerprints in the same format as `ssh-keygen -lf`.

We did not log in with a registered key, so the next part comes from GitHub's docs and is not from our runs. On success, [`ssh -T git@github.com`](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/testing-your-ssh-connection) prints `Hi USERNAME! You've successfully authenticated, but GitHub does not provide shell access.` If the name in that line is not the account you expected, your agent offered another account's key first; the `IdentitiesOnly` fix above applies. GitHub's [troubleshooting page for this error](https://docs.github.com/en/authentication/troubleshooting-ssh/error-permission-denied-publickey) also says not to run Git with `sudo`: keys you made as your own user are not the keys `sudo git push` uses. Our [Git remotes guide chapter](/guides/introduction-to-git/06-remote-repositories) covers switching a remote between HTTPS and SSH.

## What we would do

Start with `ssh -v` every time, not with changes. Read the user in `Authenticating to ... as`, check that your key appears in an `Offering public key` line, and look for `Server accepts key`. Those three checks split the problem in two: client side (wrong user, key not offered, key skipped, key not usable) or server side (key not authorized or not trusted).

If the right key was offered and refused, go to the server log next. `Failed publickey` with your fingerprint means the line is missing from `authorized_keys`. `Authentication refused: bad ownership or modes` gives you the path to fix. `Invalid user` means the name is wrong.

For machines you connect to often, write a `Host` block with `User`, `IdentityFile` and `IdentitiesOnly yes`. That one habit removes the wrong-user and too-many-keys cases. Use Ed25519 for new keys. When you harden the server side, keep `StrictModes` on and `MaxAuthTries` low, and work through the [SSH hardening checklist](/checklists/ssh-hardening) for the rest of the sshd config.

## What we did not check

- Windows OpenSSH and PuTTY. The causes are the same, but file permission checks work differently on Windows and the debug output differs.
- Hardware keys (`sk-` key types), SSH certificates and `AuthorizedKeysCommand` setups, which add their own failure modes.
- SELinux contexts on `authorized_keys` (for example after restoring a home directory from backup), which can block sshd from reading the file on RHEL-family systems.
- A login to GitHub with a registered key, deploy keys and GitHub Enterprise Server.
- Server log output at the default `LogLevel INFO`; all server lines above are from `VERBOSE`.
