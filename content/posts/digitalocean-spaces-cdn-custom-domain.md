---
title: 'DigitalOcean Spaces CDN With a Custom Domain, Step by Step'
excerpt: 'Serve images, CSS and user uploads from assets.example.com with HTTPS and edge caching: a Spaces bucket, a scoped access key, uploads with the right ACL and Cache-Control, the CDN, a custom subdomain with or without DigitalOcean DNS, CORS for fonts, and cache purges. Every step and price is checked against the DigitalOcean docs.'
category:
  name: 'Cloud'
  slug: 'cloud'
date: '2027-01-18'
publishedAt: '2027-01-18T15:00:00Z'
updatedAt: '2027-01-18T15:00:00Z'
readingTime: '12 min read'
author:
  name: 'DevOps Daily Team'
  slug: 'devops-daily-team'
featured: false
tags:
  - Cloud
  - DigitalOcean
  - Spaces
  - CDN
  - Object Storage
  - DNS
---

Most web apps end up with files that should not come from the app server: images, CSS and JavaScript bundles, user uploads, PDFs. Serving them from object storage behind a CDN takes that load off the server, and putting them on your own subdomain, such as `assets.example.com`, keeps URLs stable if you ever move providers.

On DigitalOcean that is a Spaces bucket with the built-in CDN turned on and a custom subdomain in front of it. This post sets it up from start to finish: the bucket, a key that can only touch that bucket, uploads with the right permissions and cache headers, the CDN, the certificate for your subdomain, CORS for web fonts, and purging the cache after a deploy.

Our opinion: if your app already runs on DigitalOcean, this is the simplest way to serve static assets and uploads, and the CDN costs nothing extra. For a whole static website, use App Platform instead, for a reason covered below. We did not create a bucket for this post. The steps come from the DigitalOcean docs, read on 30 December 2026; we checked every `doctl` flag against doctl 1.175.0 and looked at the response headers of a public file on another site's Spaces CDN.

## What it costs

Spaces has one subscription price for all your buckets, and the CDN is included. These numbers come from the [Spaces pricing docs](https://docs.digitalocean.com/products/spaces/details/pricing/), last verified by DigitalOcean on 17 November 2026.

| Item                                                     | Price                         |
| -------------------------------------------------------- | ----------------------------- |
| Spaces Standard Storage subscription                     | $5.00 a month                 |
| Included storage (all buckets)                           | 250 GiB, then $0.02 per GiB   |
| Included outbound transfer (all buckets, CDN and origin) | 1,024 GiB, then $0.01 per GiB |
| Spaces CDN                                               | $0                            |
| Let's Encrypt certificate for the custom subdomain       | $0                            |

Billing starts when you create your first bucket and stops when you delete the last one. Transfer through the CDN counts against the same 1,024 GiB as transfer from the bucket directly. Cold Storage buckets are cheaper per GiB but cannot use the CDN or a custom subdomain, so this setup needs a Standard Storage bucket.

## How the pieces fit

The browser asks for `assets.example.com`, which is a CNAME to the bucket's CDN hostname. The CDN edge answers from its cache, or fetches the file from the bucket (the origin) when its copy is missing or older than the edge cache TTL.

```diagram
{
  "type": "flow",
  "nodes": [
    { "label": "Browser", "sub": "GET /img/logo.png", "icon": "globe", "tone": "slate" },
    { "label": "assets.example.com", "sub": "CNAME + TLS cert", "icon": "lock", "tone": "green" },
    { "label": "Spaces CDN edge", "sub": "cache, TTL 1 h default", "icon": "cloud", "tone": "blue" },
    { "label": "Bucket origin", "sub": "my-assets.nyc3", "icon": "database", "tone": "violet" }
  ]
}
```

Three hostnames are involved, and mixing them up causes most of the confusion:

| Hostname                                    | What it is                                      |
| ------------------------------------------- | ----------------------------------------------- |
| `my-assets.nyc3.digitaloceanspaces.com`     | The origin. Uploads and API calls go here.      |
| `my-assets.nyc3.cdn.digitaloceanspaces.com` | The default CDN endpoint, created with the CDN. |
| `assets.example.com`                        | Your custom subdomain, a CNAME to the CDN one.  |

Uploads always go to the origin. Pages should link to the custom subdomain.

## Prerequisites

- A DigitalOcean account. If you do not have one, this [sign-up link](https://m.do.co/c/2a9bba940f39) is a referral link: new accounts get DigitalOcean's standard [sign-up credit](https://docs.digitalocean.com/platform/billing/signup-credit/) ($5, valid for 90 days), and if you later spend and pay for $25 of usage there, DevOps Daily gets $25 in credit.
- A domain you control. The Let's Encrypt path below needs its DNS hosted on DigitalOcean; any other DNS provider works with your own certificate.
- [`doctl`](https://docs.digitalocean.com/reference/doctl/how-to/install/) with an API token (`doctl auth init`).
- The AWS CLI for uploads. Spaces implements most of the S3 API, so S3 tools that accept a custom endpoint work; s3cmd and rclone are fine too.

The examples use a bucket called `my-assets` in `nyc3` and the subdomain `assets.example.com`. Replace all three.

## Step 1: Create the bucket

Create the bucket in the control panel under Spaces Object Storage: pick a region close to most of your users and choose Standard Storage. You can enable the CDN in the same form; we do it separately in Step 4 so the automation is visible.

Leave the files private by default. Spaces makes every new file private, and you mark files as public only when you upload them. Upload only from folders that hold nothing but public files, such as your build output, because every file the upload command picks up becomes public.

## Step 2: Create a key that can only touch this bucket

Give the upload job its own key. This limited access key can read, write and delete objects in `my-assets` and nothing else, so a key leaked from CI cannot touch your other buckets. Per the [Spaces API permissions table](https://docs.digitalocean.com/reference/api/spaces/), that Read/Write/Delete grant includes setting object ACLs, which the uploads below need.

```bash
doctl spaces keys create assets-ci \
  --grants 'bucket=my-assets;permission=readwrite'
```

The output includes the access key and the secret. DigitalOcean shows the secret only once, so put it straight into your CI secrets store. The [access docs](https://docs.digitalocean.com/products/spaces/how-to/manage-access/) list two limits worth knowing: a limited key cannot be turned into a full access key or back, and a bucket with a limited key cannot use an S3 bucket policy. Bucket settings such as CORS need a full access key or the control panel.

Now point the AWS CLI at Spaces. The endpoint is the region's origin hostname, not the bucket's:

```bash
export AWS_ACCESS_KEY_ID='DO00EXAMPLEKEY'          # the access key from doctl
export AWS_SECRET_ACCESS_KEY='example-secret'      # the secret from doctl
export SPACES_ENDPOINT='https://nyc3.digitaloceanspaces.com'

aws s3 ls s3://my-assets --endpoint-url "$SPACES_ENDPOINT"
```

An empty listing with no error means the key works. The [SDK docs](https://docs.digitalocean.com/products/spaces/reference/aws-sdks/) add one quirk for application code: most AWS SDKs need an AWS region name such as `us-east-1` in the client config to create buckets, and the real region comes from the endpoint.

## Step 3: Upload with the right ACL and cache headers

Each upload needs two things set: the `public-read` ACL, so the CDN and browsers can fetch the file, and a `Cache-Control` header, so browsers keep it. Spaces supports only two canned ACLs, `private` and `public-read`, per the [S3 compatibility reference](https://docs.digitalocean.com/products/spaces/reference/s3-compatibility/).

Split the upload in two. Files with a content hash in the name (`app.3f9a1c.js`) never change, so they can be cached for a year. Files with stable names (`logo.png`, `manifest.json`) change in place, so give them a short lifetime.

```bash
# Hashed build output: cache for a year, never overwritten
aws s3 sync ./dist/assets s3://my-assets/assets \
  --endpoint-url "$SPACES_ENDPOINT" \
  --acl public-read \
  --cache-control 'public, max-age=31536000, immutable'

# Files that keep their name between deploys: fresh for up to 5 minutes
aws s3 sync ./public s3://my-assets \
  --endpoint-url "$SPACES_ENDPOINT" \
  --acl public-read \
  --cache-control 'public, max-age=300' \
  --exclude 'assets/*'
```

The AWS CLI guesses `Content-Type` from the file extension. For files without one, pass `--content-type` on a separate upload, or browsers may download a file you meant to display.

Leave out `--delete` on the hashed assets. Pages that are still open in someone's browser, or cached HTML, may ask for last week's bundle, and a 404 there breaks the page. Clean up old hashed files with a script that keeps the files referenced by the last few deploys and deletes the rest. An age-based lifecycle rule is the wrong tool here: `sync` skips unchanged files, so a bundle that has not changed in a month looks old and would be deleted while it is still in use.

## Step 4: Turn on the CDN

The CDN is an endpoint whose origin is the bucket. In the control panel it is the bucket's Settings tab, CDN, Edit, Enable CDN. With `doctl`:

```bash
doctl compute cdn create my-assets.nyc3.digitaloceanspaces.com --ttl 3600
doctl compute cdn list --format ID,Origin,Endpoint,TTL

# Keep the ID; the custom domain and purges need it
CDN_ID='19f06b6a-3ace-4315-b086-499a0e521b76' # yours from the list
```

The origin is the bucket's hostname, as in the API reference's examples. The bucket is now also served from `https://my-assets.nyc3.cdn.digitaloceanspaces.com`.

The TTL is the edge cache TTL: how long an edge server keeps its copy before it asks the bucket again. The [CDN endpoint API](https://docs.digitalocean.com/reference/api/reference/cdn-endpoints/) accepts only five values:

| TTL value (seconds) | Means      |
| ------------------- | ---------- |
| 60                  | 1 minute   |
| 600                 | 10 minutes |
| 3600 (default)      | 1 hour     |
| 86400               | 1 day      |
| 604800              | 7 days     |

DigitalOcean's [cache docs](https://docs.digitalocean.com/products/spaces/how-to/manage-cdn-cache/) describe two ways to control the edge: this bucket-wide TTL, and a per-file metadata key named `max-age` that sets a different TTL for one file. They do not say whether the edge also follows the `Cache-Control` header you set in Step 3. So we treat `Cache-Control` as the browser's setting and the TTL as the edge's, and plan for a purge whenever a file with a stable name changes.

## Step 5: Put your own subdomain in front

Every custom subdomain on the Spaces CDN needs a TLS certificate. Which path you take depends on where your domain's DNS is hosted.

### DNS on DigitalOcean: Let's Encrypt

This is the easy path. In the bucket's CDN settings, choose Add a New Subdomain, then the Use Let's Encrypt tab, and pick `assets` under `example.com`. DigitalOcean issues the certificate, renews it, and creates the CNAME record.

The same steps with `doctl`:

```bash
# 1. A managed Let's Encrypt certificate (the domain must use DigitalOcean DNS)
doctl compute certificate create --name assets-example-com \
  --type lets_encrypt --dns-names assets.example.com
doctl compute certificate list --format ID,Name,DNSNames,State
CERT_ID='892071a0-bb95-49bc-8021-3afd67a210bf' # yours from the list

# 2. Attach the subdomain and the certificate to the CDN endpoint
doctl compute cdn update "$CDN_ID" \
  --domain assets.example.com --certificate-id "$CERT_ID"

# 3. The CNAME, if it does not exist yet (note the trailing dot)
doctl compute domain records create example.com \
  --record-type CNAME --record-name assets \
  --record-data my-assets.nyc3.cdn.digitaloceanspaces.com.
```

Wait until the certificate's state is `verified` before step 2. The control panel creates the CNAME for you when it is needed; through the API, check the domain's records with `doctl compute domain records list example.com` and add it only if it is missing.

### DNS somewhere else: bring your own certificate

If your DNS stays with another provider, you upload a certificate yourself. Get one for `assets.example.com` from any CA, for example Let's Encrypt with a DNS challenge through your DNS provider's certbot plugin. Then, in the bucket's CDN settings, choose Add a New Subdomain, the Bring your own certificate tab, and paste the certificate, private key and chain. Finally, create the CNAME at your DNS provider:

```text
assets.example.com.  CNAME  my-assets.nyc3.cdn.digitaloceanspaces.com.
```

You now own the renewals. Let's Encrypt's default lifetime is 90 days today and [64 days for certificates issued from 10 February 2027](/posts/lets-encrypt-64-day-certificates-renewal-check), and lifetimes are getting shorter across the industry, as our post on [47-day TLS certificates](/posts/tls-certificates-47-days-what-breaks-first) explains. Put a renewal and re-upload in a scheduled job, or the subdomain breaks on expiry day. The limits page also lists a known issue where a CDN subdomain certificate fails to upload during renewal; the workaround it gives is updating the certificate through the API.

The [Spaces limits page](https://docs.digitalocean.com/products/spaces/details/limits/) rules out two certificates: a Cloudflare Origin CA certificate, and a custom wildcard certificate that is already in use elsewhere in your account.

## Step 6: Check that the edge is serving it

Ask for a public file twice and read the headers. The output below is what a public file on another site's Spaces CDN returned on 30 December 2026, with the hostname replaced by ours and the IDs shortened:

```terminal
{
  "title": "check the CDN",
  "steps": [
    { "comment": "fetch the headers only; the second request should be a cache hit" },
    { "cmd": "curl -sI https://assets.example.com/img/badge.svg", "output": "HTTP/2 200\ncontent-type: image/svg+xml\ncontent-length: 16735\netag: \"7e8383c572187f12c2dc24acec618017\"\nx-do-cdn-uuid: c79f74ec-...\ncache-control: max-age=3600\nage: 3497\ncf-cache-status: HIT\nserver: cloudflare" }
  ]
}
```

`cf-cache-status: HIT` means the edge answered from its cache, and `age` is how many seconds its copy has been there. The `server: cloudflare` and `cf-` headers show which network the Spaces CDN runs on; DigitalOcean's docs do not name it. A `MISS` on the first request for a file is normal.

If you get a `403` instead, the most common cause is a private file, uploaded without `--acl public-read`. Check the same path on the origin hostname to confirm before you change anything. Fix one file in the control panel (Files tab, the file's menu, Manage Permissions, Public) or upload it again with the ACL.

## Step 7: Add CORS for fonts and fetch requests

Images, CSS and classic `<script>` tags load across origins without CORS. Web fonts, `fetch()` calls, `<script type="module">` and anything loaded with `crossorigin` do not: the browser blocks them unless the response carries an `Access-Control-Allow-Origin` header for your site's origin.

Set the rule on the bucket. In the control panel it is the Settings tab, CORS Configurations, Add. From the command line, the [CORS docs](https://docs.digitalocean.com/products/spaces/how-to/configure-cors/) use s3cmd and an XML file. Run `s3cmd --configure -c ~/.s3cfg-spaces` first with a full access key, endpoint `nyc3.digitaloceanspaces.com` and bucket template `%(bucket)s.nyc3.digitaloceanspaces.com`, as the [s3cmd setup page](https://docs.digitalocean.com/products/spaces/reference/s3cmd/) describes, because s3cmd talks to Amazon S3 by default.

```xml
<CORSConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
  <CORSRule>
    <AllowedOrigin>https://www.example.com</AllowedOrigin>
    <AllowedMethod>GET</AllowedMethod>
    <AllowedMethod>HEAD</AllowedMethod>
    <AllowedHeader>*</AllowedHeader>
    <MaxAgeSeconds>3000</MaxAgeSeconds>
  </CORSRule>
</CORSConfiguration>
```

```bash
s3cmd -c ~/.s3cfg-spaces setcors cors.xml s3://my-assets
```

Then purge the CDN cache. The CORS docs warn that edge servers may still hold responses from before the change, and those cached responses do not include the CORS headers. Skipping the purge is why a CORS fix sometimes seems to do nothing for an hour.

## Step 8: Purge after a deploy, or avoid needing to

A purge tells every edge server to drop its copy and fetch the current file from the bucket on the next request:

```bash
# One file, a folder, or everything
doctl compute cdn flush "$CDN_ID" --files /logo.png
doctl compute cdn flush "$CDN_ID" --files '/img/*'
doctl compute cdn flush "$CDN_ID" --files '*'
```

Quote the wildcards so your shell does not expand them. The API reference sets three limits on purges: 5 requests per 10 seconds per CDN endpoint, 50 purged files per 20 seconds, and no two identical purge requests at the same time. A wildcard path counts as one request, so a deploy script should purge a folder rather than loop over hundreds of files.

The better habit is not to need purges. Hashed filenames from Step 3 never change, so a new deploy uploads new names and the HTML points to them. Only the few files with stable names need a purge, and a short TTL covers them if you forget.

If you want to practise the difference between a TTL expiring, a purge and a revalidation before touching production, the [CDN edge cache lab](/games/cdn-edge-cache-lab) runs the same scenarios in the browser.

## Private files and presigned URLs

The CDN is for public files. To hand a private file, such as an invoice, to someone without bucket credentials, you give them a presigned URL, and the [CDN docs](https://docs.digitalocean.com/products/spaces/how-to/enable-cdn/) are clear about what that gets you: requests made with presigned URLs are not cached, so every one goes to the bucket. Swapping the hostname for the CDN or custom one only keeps your URLs consistent, and the limits page warns that it may double the bandwidth charge without any speed benefit.

If you do that swap, generate virtual-hosted-style URLs (`https://my-assets.nyc3.digitaloceanspaces.com/key`). Path-style presigned URLs, which you get with `forcePathStyle: true` in the JavaScript SDK, do not work with the CDN hostname. For most apps, the simpler choice is to serve private files from the origin and keep the CDN for public ones.

## When Spaces CDN is the wrong tool

Spaces can host a static website at a `-static.digitaloceanspaces.com` address, but the [S3 compatibility reference](https://docs.digitalocean.com/products/spaces/reference/s3-compatibility/) says the CDN is not supported for bucket websites. For a static site, use App Platform: its [free tier](https://docs.digitalocean.com/products/app-platform/details/pricing/) runs up to three static-site apps, each adding 1 GiB to a transfer allowance pooled across your team, then $0.02 per GiB. If you are choosing a static host from scratch, our [Vercel vs Netlify vs Cloudflare Pages comparison](/comparisons/vercel-vs-netlify-vs-cloudflare-pages) covers the usual alternatives.

The other case is heavy egress. Spaces includes 1,024 GiB a month and then charges $0.01 per GiB, which is cheap compared with the large clouds, but some providers charge nothing for egress at all. Our post on [the fine print behind free egress](/posts/object-storage-free-egress-fine-print) prices the same workload on several of them.

## What we would do

For an app on DigitalOcean, we would put assets and public uploads in one Standard Storage bucket, upload them from CI with a key limited to that bucket, and use hashed filenames for everything the build produces. We would keep DNS on DigitalOcean so the Let's Encrypt certificate renews itself; uploading our own certificate every few weeks is a chore that eventually gets missed.

We would leave the edge TTL at one hour, set long `Cache-Control` lifetimes only on hashed files, and purge a folder only when a file with a stable name changes. If you are moving an app over from Heroku, the [Heroku to DigitalOcean migration guide](/posts/migrating-from-heroku-to-digitalocean) covers the rest of the stack.

## What we did not check

- We did not create a bucket, a CDN endpoint or a certificate for this post, to keep it free of spend. Steps, prices and limits come from the DigitalOcean docs and API reference, all read on 30 December 2026. We checked the `doctl` commands and flags against doctl 1.175.0's help.
- The response headers in Step 6 come from one public file on another site's Spaces CDN, not from a bucket of ours.
- We did not run the uploads with a limited key. The Spaces API permissions table says its Read/Write/Delete grant includes `PutObjectAcl`, which `--acl public-read` needs.
- We did not measure CDN latency or cache hit rates.
