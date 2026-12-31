<p align="center">
    <img width="16" height="16" alt="no_encryption" src="https://github.com/user-attachments/assets/6ff88473-0dd2-4bbc-b1ea-c683d5d7a134" /> unshackle-ui
    <br/>
    <sup><em>Web UI for the unshackle REST API</em></sup>
</p>

<p align="center">
  <a href="#setup">Setup</a> &nbsp;·&nbsp;
  <a href="#configuration">Configuration</a> &nbsp;·&nbsp;
  <a href="https://github.com/unshackle-dl/unshackle">unshackle</a>
</p>

---

A browser client for [unshackle](https://github.com/unshackle-dl/unshackle). Search a service or open a title by ID/URL, pick tracks and options, then start and monitor downloads. Built with TanStack Start + Tailwind.

<img width="1258" height="1006" alt="image" src="https://github.com/user-attachments/assets/28d71fdd-e8dc-4786-a114-b76e268e1129" />

## Setup

```shell
npm install
npm run dev      # http://localhost:5173
```

Point it at a running unshackle API on the **Settings** page. On the unshackle side, `unshackle serve --no-key` for local testing.

> [!NOTE]
> Needs unshackle 8.0.0 or newer for the DRM plugin choice and the download options that 8.0.0 added. The advanced options show the 8.0.0 defaults: on an older build, Adaptive workers shows on but stays off. Builds older than 8.0.0 work for search and downloads; History, queue actions, profiles, and maintenance need a build newer than v5.3.0.

## Running the built app

```shell
npm run build
npm start        # http://127.0.0.1:3000, PORT to change it
```

`npm start` listens on loopback only, so other machines cannot reach it. Run `HOST=0.0.0.0 npm start` (or one interface's address) to expose it, and only on a network you trust: the tracking API has no login and acts with the server's API key.

Title tracking runs a sqlite store and poller inside the Node server, so this needs a **Node runtime, not a static host**, and `data/` must be writable and persist across restarts.

Requires Node 22.13+ or 24+ (`engines` in `package.json`); `.nvmrc` pins 24 for development and CI.

## Configuration

The browser gets its API URL and API key from the **Settings** page. Defaults can be baked in via `.env` (see `.env.example`).

The server keeps its own settings, since the tracking poller cannot read the browser's:

```shell
UNSHACKLE_API_URL=http://localhost:8786
UNSHACKLE_API_KEY=           # sent as X-Secret-Key by the poller
TRACKING_DB_PATH=./data/tracking.db
TRACKING_INTERVAL_MS=21600000  # default check interval, 6h
TRACKING_STAGGER_MS=30000      # gap between checks in a sweep
TRACKING_WEBHOOK_URL=          # optional summary POST per check cycle
```

Everything except `TRACKING_DB_PATH` is also editable live from the Tracking page's Settings dialog, which wins over the env vars. Tracked titles are scoped to the `X-Secret-Key` that created them.

When the server has an API key (env or dialog), reading or changing these settings needs that same key: the dialog sends the browser's key from the **Settings** page, and a script sends it as `X-Secret-Key`. Otherwise the request gets a 401, so nobody who can reach the app can point the poller, and the key it sends, at another host. Replacing the key needs the old one. `UNSHACKLE_API_KEY` is accepted too, even after the dialog replaced it: if the browser's key differs from the server's, or a key was saved by mistake, set that env var, restart, and enter it on the **Settings** page.

With no server key set, the settings stay open, as before: anyone who can reach the app can set the webhook URL, or save a key and lock you out of the dialog until you set `UNSHACKLE_API_KEY`. A `PUBLIC_UNSHACKLE_API_KEY` baked into the build is readable by anyone who can load the app, so it opens this gate too.

The app's own `/api/*` refuses writes (POST, PUT, PATCH, DELETE) that a browser sends from another site, and every POST, PUT or PATCH needs `Content-Type: application/json`. Scripts and curl send neither `Origin` nor `Sec-Fetch-Site`, so they pass as long as they set that header. A reverse proxy in front of it must pass the browser's `Host` header through (nginx: `proxy_set_header Host $host;`), or plain-HTTP browser writes are refused.

`TRACKING_WEBHOOK_URL` gets one JSON POST per cycle that found something: a twelve-episode drop is one notification, not twelve.

## License

[GPL-3.0](LICENSE).
