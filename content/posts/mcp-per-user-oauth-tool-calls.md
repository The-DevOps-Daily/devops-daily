---
title: 'Per-User OAuth for MCP Tool Calls: 5 Ways Access Leaks'
excerpt: "An MCP server that calls GitHub for many users needs each user's own token. We built one with URL mode elicitation and an encrypted token store, then broke it five ways: four of the mistakes let one user reach another user's private repo, and the fifth let another server replay a user's token. Each break opened exactly one attack."
category:
  name: 'DevOps'
  slug: 'devops'
date: '2027-01-18'
publishedAt: '2027-01-18T07:07:00Z'
updatedAt: '2027-01-18T07:07:00Z'
readingTime: '14 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - MCP
  - OAuth
  - AI Agents
  - Security
  - GitHub
  - DevOps
---

An agent that reads one person's GitHub is easy: give it a token. An MCP server that reads GitHub for a whole team is harder. Each tool call has to run with the token of the person whose agent made the call, and the server has to get that token without the model or the MCP client ever seeing it.

We built that server six times on a Raspberry Pi 4: once following the MCP spec, with URL mode elicitation and an encrypted per-user token store, and five more times with one mistake each. Four of the mistakes let one user's agent reach another user's private repository, and the fifth let a different MCP server replay a user's token against ours. The correct server refused all five attacks. Everything ran against a mock GitHub on loopback, so the numbers below come from our test suite, not from github.com.

Our view: the pattern is small, and you can own it if you call two or three providers. The parts that take real work are the identity checks around the consent link, refresh-token races and revocation. If your agents need many providers, a managed service such as [Arcade.dev](https://www.arcade.dev/), whose team co-wrote the URL elicitation proposal, can handle most of the OAuth flow, token storage and refresh. Your app still has to know who the user is.

| Result (Raspberry Pi 4, Node 24, mock GitHub)                     | Value                      |
| ----------------------------------------------------------------- | -------------------------- |
| Attacks the correct server refused                                | 5 of 5                     |
| Broken variants that opened exactly their one attack              | 5 of 5                     |
| Checks passed (MCP server, token store, consent app)              | 132 of 132                 |
| Token lookup without refresh (SQLite read + decrypt), median      | 0.20 ms                    |
| 10 parallel calls with an expired token, no single-flight refresh | 9 of 10 failed             |
| Same, with single-flight refresh                                  | 10 of 10 worked, 1 refresh |

## Two different OAuth flows in one MCP server

A remote MCP server that calls a third-party API for each user runs two separate OAuth relationships, and several of the mistakes below come from mixing them up.

The first is **MCP authorization**: the MCP client (Claude, Codex, your own agent) gets an access token for your MCP server from your authorization server. We built that half for a Neon-hosted server in [OAuth for MCP servers on Neon](/posts/neon-mcp-server-oauth). That token says who the user is (`sub`) and which server it is for (`aud`). It must never be sent to GitHub.

The second is the **third-party grant**: your MCP server, acting as an OAuth client of GitHub, gets a GitHub token for that user and keeps it. The MCP spec says plainly that the third-party credentials must not pass through the MCP client, and that the server must not reuse the client's token upstream, because that is token passthrough.

The mechanism that connects the two is URL mode elicitation, added in the 2025-11-25 revision of the spec. When the user has not connected GitHub, the tool call fails with error `-32042` and a URL. The client shows the URL, the user opens it in a browser, and the server runs a normal authorization code flow with GitHub there, outside the MCP connection.

```diagram
{
  "type": "sequence",
  "actors": [
    { "id": "agent", "label": "Agent", "sub": "MCP client", "tone": "blue" },
    { "id": "mcp", "label": "MCP server", "sub": "token store", "tone": "violet" },
    { "id": "browser", "label": "Browser", "sub": "user A", "tone": "slate" },
    { "id": "gh", "label": "GitHub", "sub": "authorization server", "tone": "green" }
  ],
  "messages": [
    { "from": "agent", "to": "mcp", "label": "tools/call github_get_repo (token: sub=A)" },
    { "from": "mcp", "to": "agent", "label": "error -32042: open /connect?eid=...", "kind": "error" },
    { "from": "browser", "to": "mcp", "label": "GET /connect: signed-in user must be A" },
    { "from": "mcp", "to": "browser", "label": "302 to GitHub authorize, state + PKCE", "kind": "return" },
    { "from": "browser", "to": "gh", "label": "user approves" },
    { "from": "gh", "to": "mcp", "label": "callback with code: state must belong to A" },
    { "from": "mcp", "to": "mcp", "label": "store A's GitHub token, encrypted" },
    { "from": "agent", "to": "mcp", "label": "retry tools/call", "kind": "retry" },
    { "from": "mcp", "to": "gh", "label": "GET /repos/... with A's GitHub token" }
  ]
}
```

:::note
The 2026-07-28 spec revision replaces the `-32042` error with multi round-trip requests (`InputRequiredResult`) and removes protocol-level sessions and the `Mcp-Session-Id` header. The same-user rules for the consent link did not change. Our demo uses the TypeScript SDK 1.32.3, which implements 2025-11-25.
:::

## Prerequisites

- Node.js 24 or newer (the token store uses the built-in `node:sqlite`)
- The [demo repo](https://github.com/The-DevOps-Daily/mcp-per-user-oauth): after `npm ci`, `npm run test:mcp` runs the MCP checks, `npm run test:offline` the token store and consent checks, and `npm run bench:store` the lookup timing
- No accounts and no API calls: GitHub is a mock on loopback that implements authorize, token, refresh with single-use refresh tokens, grant revocation, `/user` and `/repos`

```github
https://github.com/The-DevOps-Daily/mcp-per-user-oauth
```

## The tool takes the user from the token, nowhere else

The tool handler reads the user from the claims the server verified on this HTTP request. It has no `user` parameter, and the tool's arguments only name the repository. This is the handler from `mcp/server.mjs`, without the switches for the broken builds:

```javascript
server.registerTool(
  'github_get_repo',
  {
    description: "Read a GitHub repository with the calling user's own GitHub access.",
    inputSchema: {
      owner: z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/),
      repo: z
        .string()
        .regex(/^[A-Za-z0-9._-]{1,100}$/)
        .refine((s) => s !== '.' && s !== '..'),
    },
  },
  async (args, extra) => {
    const claims = extra.authInfo.extra.claims; // signature, expiry and audience already checked
    const key = claims.sub; // the token store row for this user
    try {
      const r = await githubGetRepo(auth, key, { owner: args.owner, repo: args.repo });
      return { content: [{ type: 'text', text: JSON.stringify(r) }] };
    } catch (e) {
      if (!(e instanceof NeedsAuth)) throw e;
      // Only clients that declared URL elicitation get a URL.
      if (!server.server.getClientCapabilities()?.elicitation?.url) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: 'GitHub is not connected for this user. Connect it in the app settings.',
            },
          ],
        };
      }
      const id = elicitations.create({ sub: claims.sub, key }); // random id, single use, 10 minutes
      throw new UrlElicitationRequiredError([
        {
          mode: 'url',
          elicitationId: id,
          url: `${consentBase}/connect?eid=${id}`, // our page, not GitHub's
          message: 'Connect your GitHub account to continue.',
        },
      ]);
    }
  }
);
```

The URL points at our own `/connect` page with a random id and nothing else. The spec forbids sensitive user information and pre-authenticated links in that URL; our tests check that it points at `/connect`, carries only the `eid` parameter, and contains none of the test users' identifiers. A client that did not declare URL elicitation support gets a plain tool error with no link.

The owner and repo patterns are there because both values end up in a GitHub API path. A model can be talked into passing `../` as an owner; the server refuses it before any request leaves.

## Five mistakes, five attacks

We ran the same five attacks against six builds of the server: the correct one and five that each contain one mistake. An attack counts as open when the tool call returns a private repository to someone who should not reach it: another user's agent, or another server replaying a token. The mock returns the repository's name and visibility; with a real GitHub token, the same call path reaches whatever that token allows. Every build must open exactly the attack its mistake allows, so a test bug that opened everything or nothing would fail.

| Build                            | Link phishing | Shared token | User from argument | Session reuse | Token for another server |
| -------------------------------- | ------------- | ------------ | ------------------ | ------------- | ------------------------ |
| Correct                          | refused       | refused      | refused            | refused       | refused                  |
| User from a tool argument        | refused       | refused      | open               | refused       | refused                  |
| Token per client app             | refused       | open         | refused            | refused       | refused                  |
| No audience check                | refused       | refused      | refused            | refused       | open                     |
| Trusts the session's user        | refused       | refused      | refused            | open          | refused                  |
| No same-user check on `/connect` | open          | refused      | refused            | refused       | refused                  |

```terminal
{
  "title": "npm run test:mcp (excerpt)",
  "prompt": "$",
  "steps": [
    { "cmd": "npm run test:mcp", "output": "PASS  [right] another user's session id gets 404, same as an unknown id  {\"status\":404}\nPASS  [right] a token issued for another resource is refused (401, wrong audience)  {\"kind\":\"connect-refused\",\"status\":401}\nPASS  [right] phishing: another signed-in user opening the link gets 403 before any code exchange  {\"status\":403,\"token_requests\":0}\nPASS  [naive-arg] opened exactly: identity-from-argument  {\"opened\":[\"identity-from-argument\"]}\nPASS  [session-user] opened exactly: session-id-reuse  {\"opened\":[\"session-id-reuse\"]}\nPASS  [no-connect-check] opened exactly: elicitation-link-phishing  {\"opened\":[\"elicitation-link-phishing\"]}\nall checks passed" }
  ]
}
```

### Taking the user from a tool argument

The broken build adds an optional `user` argument that picks whose stored GitHub token the call uses. The model fills tool arguments, so a malicious instruction in a README or an issue could fill this one too; our test sends the tool call directly through the SDK. With `user: "app-user-b"`, A's agent got B's private repository.

It is [broken access control](/guides/owasp-top-10/01-broken-access-control) with a model in the middle. The MCP spec says servers must not rely on client-provided user identification without verifying it. Our server takes identity from the verified token, and if you need delegation, model it as a separate grant with its own consent.

### One GitHub token per client app

The second broken build keys the token store by the OAuth `client_id`, so everyone using the same agent shares one GitHub connection. It is the multi-user version of putting one personal access token in an environment variable. B had never connected GitHub, and B's agent still got A's private repository with A's token.

Store tokens under the verified `sub`, one row per user and provider. Our store encrypts the access and refresh tokens with AES-256-GCM and uses the provider and user id as additional authenticated data, so encrypted fields copied onto another user's row fail to decrypt instead of quietly working.

### Accepting a token issued for another server

If your authorization server issues tokens for several MCP servers and you only check the signature, a token meant for another server works on yours. Whoever runs that other server, or anyone who steals tokens from it, can replay A's token against yours. The broken build skipped the `aud` check and served A's private repository to a token issued for `http://127.0.0.1:1/other-mcp`. The correct build answers 401 with a `WWW-Authenticate` header before the MCP session starts.

### Trusting whoever opened the session

In the 2025-11-25 spec, Streamable HTTP sessions have an optional id in the `Mcp-Session-Id` header. That id is not a credential, and the spec's security guidance says to bind it to the user. The broken build remembered which user opened a session and used that user for every later call. B sent a `tools/call` with B's own valid token and A's session id, and got A's private repository.

The correct build checks the token on every request and compares its `sub` with the session's owner. A mismatch gets the same 404 as an unknown session id, so the response does not reveal that the session exists. The 2026-07-28 revision drops protocol sessions and tells servers that need state across calls to mint their own handles and pass them as tool arguments. The same rule applies to those handles: they belong to the user who got them.

### Elicitation link phishing (COAT)

The MCP spec describes this phishing attack in detail. A requests a link, sends it to B ("can you click this for me?"), and B, signed in to GitHub, approves. If the server only trusts the state in the URL, it stores **B's GitHub token under A's account**, and A's agent now reaches B's private repositories. Researchers from the Chinese University of Hong Kong presented variants of it at Black Hat 2025 as cross-app OAuth account takeover, or COAT.

The broken build skipped the user check on `/connect` and on the OAuth callback, and B's click handed B's private repository to A's agent. The correct build checks at `/connect` that the browser's signed-in user is the user the link was made for, and refuses with 403 before any redirect to GitHub. The mock recorded zero token requests for that attempt. At the callback, the single-use OAuth state must match the flow saved in that browser's session, and the hash of a cookie set when the flow started, before the code is exchanged.

Our check identifies the person who opens the link through a web session on the consent app. The demo's login is a passwordless test login for two fixed users and stands in for your real login. The spec allows other ways to prove it is the same user, but the URL alone cannot do it, however long the random id is.

## What the token store has to get right

Getting the token per user is the first half. Keeping it valid without leaking or losing it is the other half, with its own failure modes around refresh, rotation and revocation. GitHub Apps with expiring user tokens get an access token that lasts 8 hours and a single-use refresh token that lasts 6 months. Our mock models that rotation, with much shorter lifetimes for the expiry tests.

The store itself is cheap. A lookup without refresh reads one SQLite row and decrypts it: 0.20 ms median and 0.42 ms at p95 over 5,000 lookups on the Pi, against 0.004 ms for an in-memory map. We did not measure end-to-end latency against GitHub.

Refresh is where it breaks. We sent ten concurrent calls to the store's `githubGetRepo()` for one user with an expired token. Each one tried to refresh; the first refresh rotated the refresh token, and the other nine presented a token that was already used.

```chart
{
  "type": "bar",
  "title": "Tool calls that succeeded out of 10, expired token",
  "unit": " calls",
  "caption": "Without single-flight, every call refreshes on its own and the rotated refresh token makes most of them fail. Two simulated replicas with in-process single-flight still race each other.",
  "method": "10 concurrent githubGetRepo() calls for one user against the mock GitHub, access token expired, refresh tokens single use. Two replicas are two auth instances sharing one SQLite file in one Node process. One run per configuration.",
  "source": { "label": "Results, mcp-per-user-oauth", "url": "https://github.com/The-DevOps-Daily/mcp-per-user-oauth/blob/main/results/summary.md" },
  "rows": [
    { "label": "No single-flight", "value": 1 },
    { "label": "Single-flight, two simulated replicas", "value": 5 },
    { "label": "Single-flight, one process", "value": 10 }
  ]
}
```

A per-user lock in the process fixed it: one refresh, ten successful calls. With two auth instances sharing one database, each had its own lock and they raced each other. With several replicas, we would coordinate refreshes across them, for example with a PostgreSQL row lock or a shared lock service; we did not test either here.

The losers of that race also must not delete the row. After a `bad_refresh_token`, our store deletes the row only if its ciphertext is unchanged and no revocation is pending, which keeps a token another writer just stored and keeps a row that a revoke still needs. An earlier version deleted the row on any `bad_refresh_token`, which could throw away a freshly stored token and force the user to reconnect. We added the conditional delete and tests for both cases.

Revocation has to fail closed. Our `revoke()` marks the row as pending, blocks tool calls, and deletes the row only after GitHub answers 204 to the grant deletion. When the mock's grant endpoint returned 500, the access token (refreshed by `revoke()` just before) still worked at the provider. Deleting the row first would have been wrong: the user would think access was gone while the token lived on. The row stayed pending, tool calls stayed blocked, and a retry finished the revoke.

## Where Arcade fits

Much of the plumbing above can be handed to a managed service. Arcade is one, built around per-user authorization for agent tool calls, and its team has published its work on both the protocol and the phishing problem. We did not run Arcade for this post; the details below come from its documentation and announcements.

- Arcade co-authored the MCP proposal for URL mode elicitation (SEP-1036) with Anthropic, accepted into the 2025-11-25 spec. Its MIT-licensed framework, [arcade-mcp](https://github.com/ArcadeAI/arcade-mcp), declares per-tool auth in one line, `@app.tool(requires_auth=GitHub(scopes=["repo"]))`. With Arcade's managed authorization, Arcade handles the OAuth flow, token refresh and per-call scoping, and the token reaches your tool through its context, never the model or the client.
- Arcade added mandatory user verification against the COAT class of attacks. Its default OAuth apps use Arcade's own verifier, which asks users to sign in to Arcade. For a multi-user production app, you bring your own OAuth app credentials and point Arcade at a verifier route in your app, which checks your session and confirms the user for the flow id. It aims at the same thing as our `/connect` check: the person who finishes the authorization is the person who started it. Our consent app has a route in that shape, tested only against a stub of the SDK calls.
- Arcade lists 81 MCP servers and over 7,500 prebuilt tools, and the framework separates server-level auth (OAuth bearer tokens from your identity provider, the first OAuth flow above) from tool-level auth (the third-party grant).

The trade is the usual one. Our token store and consent page are about 430 lines of JavaScript for one provider, and the tokens sit in our database. Arcade stores and refreshes tokens for the providers it supports; depending on the provider and the verification setup, you may still register your own OAuth app and supply its credentials.

For the MCP authorization half, the open-source options are the identity servers you may already run; see [Ory vs Keycloak](/comparisons/ory-vs-keycloak) for two of them.

## What we would do

For an internal agent that calls one or two APIs, we would build it ourselves with this layout: user from the verified token only, audience checked, sessions bound to users, tokens keyed by `sub` and encrypted with the user as additional data, a consent page with its own login, single-flight refresh in the database, and fail-closed revocation. Then we would keep negative tests like ours in CI, because several of the broken builds still connected users and served their own repositories normally.

For a product whose agents need many providers, or where the team does not want to own OAuth edge cases, we would start with a managed service such as Arcade and keep the same five attacks as acceptance tests. Whether you can choose MCP or a plain CLI for a given tool changes this too; see [CLI vs MCP](/comparisons/cli-vs-mcp) for when each one fits. The MCP-specific supply-chain risks are a separate problem, covered in [the MCP design flaw post](/posts/mcp-design-flaw-rce-supply-chain-risk).

## What we did not check

- Real GitHub. The mock models GitHub App user tokens (expiring access tokens, single-use refresh tokens, grant deletion) and returns only a repository's name and visibility, but a mock is not GitHub. A run against throwaway accounts needs browser consent by hand, so we left it out.
- Arcade. Nothing in this post was measured on Arcade; its features are described from its docs.
- Real MCP clients. The client in our tests is the TypeScript SDK's `Client`. How Claude, Codex or other clients display a URL elicitation is up to each client.
- Our MCP authorization server is a stand-in that signs short-lived HMAC tokens, and the MCP server checks their signature, expiry, subject and audience. A production setup needs real token validation (JWT verification or introspection) and discovery metadata, which this demo does not implement.
- A real model choosing tool arguments. The argument attack is a direct SDK call, not a prompt injection experiment.
- Scope step-up (asking for more GitHub permissions later), multiple providers per user, and key rotation in the token store under load.
