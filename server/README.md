# Pairing server

A letterbox for paired devices. It takes in encrypted parts and hands them on to devices that know the code. It cannot read them. If everything here is lost, no card goes missing: every device has the whole collection and uploads it again the next time it is opened.

## Set it up on Cloudflare

1. Create an account at [Cloudflare](https://dash.cloudflare.com/sign-up); the free plan is enough. Open **Workers & Pages** once in the dashboard, so that your own `….workers.dev` address is created.
2. In your profile, under **API Tokens**, create a token of your own (**Create Custom Token**) with nothing but the permission **Account, Workers Scripts, Edit**, for this account only and with an expiry date. If that is not enough, use the template **Edit Cloudflare Workers**, which is allowed to do more. The account ID is shown on the Workers & Pages page.
3. In the GitHub repository, under **Settings, Environments**, create the environment `letterbox`, allow only `main` under **Deployment branches and tags**, and add three **Environment secrets** there:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
   - `LETTERBOX_ADMIN`: password for the overview, ideally 30 random characters from a password manager and used nowhere else
4. Under **Actions**, start the workflow **Publish the pairing server**. Its summary states the address.
5. Under **Settings, Secrets and variables, Actions**, enter the address as the **variable** `RELAY_URL` and start the workflow **Test and publish**. Only now does pairing appear in the app.
6. Delete the API token at Cloudflare again. The server keeps running without it; it is only needed the next time you publish.

**What is visible in the public repository:** the code, the logs of the workflows and the address of the server, which is in the app anyway. Secrets are not: GitHub stores them encrypted, masks them in logs and does not pass them to pull requests from forks.

## Run it

The overview is at `/admin`. It shows only totals: pairings, active pairings, devices, storage, requests. The page itself is in German, so its labels are given in brackets here.

| State | Effect |
|---|---|
| Open (“Offen”) | everything is possible |
| No new pairings (“Keine neuen Kopplungen”) | existing ones keep running |
| Paused (“Pausiert”) | nobody syncs, the app tries again later |
| Ended (“Eingestellt”) | the app stops and tells the user; can be reversed |

**For testing only:** pair your own devices, then choose “Keine neuen Kopplungen” (no new pairings).

**Limits:** 8 MB per pairing, 20 devices, 10 new pairings a day per address, 2,000 pairings and 900 MB in total. From half of the allowed daily requests on, the apps ask less often by themselves. After a year without use, a pairing is deleted.

## Switch it off and remove it

1. In the overview, choose **Eingestellt** (ended) and delete the data. Leave it like that for a few months, so that rarely used devices learn of it too.
2. Delete the variable `RELAY_URL` and publish the app again. Pairing is then no longer visible anywhere; folder and file keep working.
3. Delete the Worker at Cloudflare.
4. If the code is to go as well: delete `server/`, `src/data/link.ts`, `src/domain/link.ts`, `src/domain/frames.ts`, `src/ui/Link.tsx`, the two tests and the workflow. The compiler then names the remaining places.

## On a server of your own

The same code runs on Node 22.18 or newer with SQLite, without further packages. From the repository it only needs `server/` and `src/domain/`:

```sh
ADMIN='…' ORIGINS='https://phiona92.github.io' DATA=/var/lib/letterbox/data.sqlite PROXY=1 PORT=8787 node server/node.ts
```

Put HTTPS in front of it, for example with Caddy (`reverse_proxy 127.0.0.1:8787`). Set `PROXY=1` only if there really is a proxy in front. The privacy texts in `src/i18n.ts` (`privacyPair`) name Cloudflare and would then have to be changed.

To move, it is enough to change `RELAY_URL` and publish the app again. Nobody has to pair again.

## Protocol

From the code (128 bits), the app derives three things by HKDF: the name of the letterbox, the access token and the key (AES-256-GCM). Only the first two go to the server, and of the token it stores only the hash.

| Request | Purpose |
|---|---|
| `GET /v1/box/:id` with `X-Have` | 204 if nothing is new, otherwise the new parts or (`X-Full: 1`) all of them |
| `PUT` with `X-Base` | write everything anew, `new` creates the letterbox |
| `POST` with `X-Base` | append parts |
| `DELETE` | end it for everyone; `/me` signs off only this device |

If `X-Base` does not match the latest state, the server answers with 409. The app then fetches what is new, merges and sends again.
