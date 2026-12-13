# Vault Sharing — 0.4.7 Preview

Open **Vault Sharing** from the ribbon or command palette. For a connected
managed vault, right-click a folder or file and choose **Manage Access**.
Access management requires an authorized policy read from the server.

- **Folders** shows where each person's access comes from. **Use Parent Access**
  removes the overrides at this path. **Show Exceptions** lists more specific
  rules. Changes remain a draft until **Review Changes → Save Changes**.
- **People** lists top-level folders and explicit exceptions for each member.
  It never opens notes as that person. Add or invite members in **Share Settings**.
- **Plugins** compares this device with the shared requirements.
- **Activity** shows the last confirmed inventory sync, transfers, conflicts,
  Bases awaiting review and plugin differences. Open **Sync Activity** from
  the status bar or command palette to check all connected shares.

In a whole-vault share without broad grants, membership alone gives no file
access. New top-level folders stay hidden from ordinary members until explicitly
shared. When connected as the owner, choose **Manage Access** or **Keep Private**
at creation. Dismissing the notice leaves permissions unchanged. Subfolders
inherit their parent’s rules. Existing rules for a reused path or the whole
vault still apply. Owners and administrators retain full access. Revocation
cannot remove copies that have already been downloaded.

## Shared Plugins

Owners can open **Plugins → Manage Requirements** and add individual installed
plugins verified against public releases or select a GitHub release under
**Advanced**. Review the source, version and optional portable Time & Line
settings before choosing **Publish Requirements**.

On each device, open **Shared Plugins** from the share settings or the
**Team Relay Sync: Shared plugins and configuration** command. Review the
sources and versions before choosing **Apply Vault Configuration**. Leave
**Keep in Sync** off for a one-time installation. Automatic updates may
install older or newer pinned versions from previously approved sources.
Relay checks for revisions at startup and every five minutes. New plugins or
changed repositories require fresh approval. Removing a requirement leaves
installed copies in place.

Runtime downloads are pinned by SHA-256. Personal plugin settings, credentials,
markers, local preferences, workspaces, and unrelated plugins are not uploaded.
The first portable-settings adapter supports the Time & Line planning fork's
week start, dependency/lock property names, and badge display/width. All other
settings remain local. Other public plugins can be installed as dependencies,
but sharing their settings requires a future explicit adapter.

Conflicting requirements from connected shares block application. Desktop-only
plugins are reported as incompatible on mobile. Relay itself must already be
installed and continues to use its own updater. This does not mirror .obsidian
or distribute unpublished/private/local plugin builds. Requires the matching
0.4.0 server API and migration. See [shared setup design and validation](docs/shared-plugin-sync.md).

---

# Cursors and comments MVP — 0.3.0

Install this fork through **Settings → Team Relay Sync → Plugin updates**, then
restart Obsidian. Requires **Obsidian 1.13.7 or newer** and the matching server
collaboration capabilities. Preserve `data.json` when installing manually.

Includes live cursors and selections, Jump/Follow, threaded comments, replies,
reactions, mentions, edit history, inbox/search, queued offline comments, pictures,
image pins/regions, and view-scoped Bases targets. Timeline collaboration uses
[Time & Line (Planning)](https://github.com/kjgoodrick/obsidian-time-and-line-planning/releases).
Comments and identity metadata remain outside Markdown.

Desktop and desktop mobile-layout workflows were checked; physical iOS/Android
acceptance remains outstanding. Full-note mouse pointers, suggested edits,
OS-native notifications, and server-backup restore activation are not in this MVP.

The historical installation and release notes below describe earlier previews.

---

# Team Relay permissions preview

Experimental self-hosted fork of EVC Team Relay. It adds server-enforced file/folder permissions and a browser-based Pocket ID sign-in flow for Obsidian desktop/mobile APIs. It also recovers safe inventory conflicts automatically and provides a persisted conflict queue with verified local backups for decisions. Physical mobile validation is still pending.

Download the tested [0.2.5 plugin ZIP](https://github.com/kjgoodrick/evc-team-relay-obsidian/releases/download/0.2.5/team-relay-sync-permissions-preview-0.2.5.zip) from the [GitHub prerelease](https://github.com/kjgoodrick/evc-team-relay-obsidian/releases/tag/0.2.5). It contains the exact tested bundle, with published SHA-256 checksums and installation notes.

Preview 0.2.3 fixes spurious conflict copies while creating and typing in a note. It checks the share's own server session and prevents background reconciliation or delayed editor tasks from replacing newer edits. See the [diagnosis and regression verification](tests/regressions/new-note-0.2.3.md). Existing conflict copies are retained for manual review.

Preview 0.2.5 adds automatic checks for this fork’s GitHub releases and an
**Update** button in plugin settings. Installation verifies checksums and keeps
a rollback copy; save your edits and restart Obsidian afterwards. See the
[updater behavior and verification](tests/updates/README.md).

Preview 0.2.4 adds Pocket ID profile pictures to file presence and the
active-user list, with initials as a fallback. It requires the matching server
profile API update. See [implementation, coverage and the picture harness](tests/presence/README.md).

Use the matching [server fork and setup guide](https://github.com/kjgoodrick/evc-team-relay/blob/main/docs/permissions-preview.md). To build from source, run `npm ci --ignore-scripts` followed by `npm run build:preview`. Start in a disposable vault. This retains the upstream plugin ID, so it replaces the original plugin within that vault.

The guide records the security model, test coverage, and known preview limitations. The upstream documentation follows; legacy publishing and agent-key features are unavailable for managed shares.

Preview 0.2.2 includes mobile layout/draft fixes and stable Yjs inventory client IDs. See the [mobile verification report and screenshots](tests/mobile/results/2026-11-03/README.md) and [reusable Simulator harness](tests/mobile/README.md). Desktop Obsidian mobile emulation and iOS Simulator Safari passed the documented checks; native Obsidian on a physical phone remains unverified.

---

# Team Relay Sync

[**Download the permissions-preview prerelease →**](https://github.com/kjgoodrick/evc-team-relay-obsidian/releases/tag/0.2.5)

**Real-time collaboration and web publishing for Obsidian.**

> Edit notes together. Share folders with your team. Publish to the web. Self-hosted or hosted — your choice.

---

## The Problem

You love Obsidian, but your team needs more:
- **Sharing a note** means exporting, copy/pasting, or screenshotting
- **Collaborating** means switching to Notion or Google Docs
- **Publishing** means paying $8/month for Obsidian Publish with limited control
- **Git sync** works until two people edit the same file

## The Solution

**Team Relay** adds multiplayer mode to Obsidian. CRDT-based real-time sync — no merge conflicts, works offline, your data stays on your server (or ours).

---

## What You Get

### 🔄 Real-time Collaboration
- Edit the same note simultaneously — changes merge automatically
- Share entire folders with viewer or editor permissions
- Works offline — edits sync when you reconnect

### 🌐 Web Publishing
- Publish notes as a website with one click
- Three modes: **public**, **protected** (link + token), **private** (login required)
- Custom domains supported
- Perfect for: internal wikis, client portals, project docs, personal sites
- [Live example →](https://docs.entire.vc/team-relay/Demo)

### 🔒 Your Data, Your Server
- **Self-hosted:** deploy on your VPS with Docker Compose ([server repo](https://github.com/entire-vc/evc-team-relay))
- **Hosted:** zero ops, connect and go ([entire.vc](https://entire.vc))

---

## Install

1. Download the [tested 0.2.5 ZIP](https://github.com/kjgoodrick/evc-team-relay-obsidian/releases/download/0.2.5/team-relay-sync-permissions-preview-0.2.5.zip).
2. Unzip it and copy the included `team-relay-sync` folder into
   `<your vault>/.obsidian/plugins/`. The plugin folder must contain `main.js`,
   `manifest.json` and `styles.css`.
3. Restart Obsidian and enable **Team Relay Sync (permissions preview)** under
   *Settings → Community plugins*.
4. Add your control-plane URL in the plugin settings, leave the optional relay
   URL blank, and sign in. To join an existing share, choose **Shares → select
   share → Connect to local folder** and select the local vault root (`/`).

**From 0.2.5 onward:** open *Settings → Team Relay Sync → Plugin updates*.
Automatic checks are on by default; click **Update to …**, save your edits, and
restart Obsidian. Releases are installed from this fork's GitHub repository.

**One-time upgrade from 0.2.4 or earlier:** quit Obsidian, then replace only
`main.js`, `manifest.json` and `styles.css` inside the existing
`<your vault>/.obsidian/plugins/team-relay-sync/` folder. Preserve `data.json`,
the vault and Obsidian's local storage. Restart and confirm version **0.2.5**.
Keep existing conflict-copy notes until you have checked them for newer text;
upgrading does not merge or remove them. Pictures require the server profile API update linked above; the plugin retains initials with older servers.

The [release page](https://github.com/kjgoodrick/evc-team-relay-obsidian/releases/tag/0.2.5)
also provides the three individual installation files and `SHA256SUMS`.
The community-directory version is the upstream plugin and does not contain
this fork's permissions and recovery changes. Keep automatic upstream updates
off for this pilot.

---

## Quickstart

1. **Connect:** Plugin settings → Add server → enter your relay URL (or sign up at [entire.vc](https://entire.vc))
2. **Share:** Right-click a folder → Share → invite by email
3. **Collaborate:** Open a shared note — edits sync in real-time
4. **Publish:** Right-click a note or folder → Publish to web

---

## Who Is This For?

### Small Teams (5-20 people)
Replace Notion/Confluence. Keep Obsidian. Real-time collaboration without $8/user/month.

### Consultants & Freelancers
Share deliverables with clients via protected web publish. No "can you export that as PDF?"

### Dev Teams
Documentation that lives in Obsidian, accessible to the whole team. Pair with [Local Sync](https://github.com/entire-vc/evc-local-sync-plugin) for repo `/docs` ↔ vault sync.

### Content Creators
Publish your vault as a beautiful website. Better than Obsidian Publish — custom domains, access control, flat pricing.

---

## Comparison

| | Obsidian Sync | Notion | Google Docs | **Team Relay** |
|---|---|---|---|---|
| Real-time collab | ✗ | ✅ | ✅ | ✅ |
| Works in Obsidian | ✅ | ✗ | ✗ | ✅ |
| Web publish | via Publish | ✅ | ✅ | ✅ |
| Self-hosted option | ✗ | ✗ | ✗ | ✅ |
| Offline editing | ✅ | ✗ | ✗ | ✅ |
| Your data, your server | ✗ | ✗ | ✗ | ✅ |

---

## Feedback

- [Report a bug →](https://github.com/entire-vc/evc-team-relay-obsidian/issues/new?template=bug-report.yml)
- [Request a feature →](https://github.com/entire-vc/evc-team-relay-obsidian/issues/new?template=feature-request.yml)
- [Report a web publish issue →](https://github.com/entire-vc/evc-team-relay-obsidian/issues/new?template=web-publish.yml)

---

## Solo Workflow? No Server Needed

→ [**EVC Local Sync**](https://github.com/entire-vc/evc-local-sync-plugin) — bidirectional vault ↔ local folder sync for AI-assisted coding workflows.

---



## Network Usage

This plugin makes network requests to **user-configured servers only**. No data is sent to third parties.

| Connection | Protocol | Purpose | When |
|------------|----------|---------|------|
| Control plane server | HTTPS | Authentication (login, token refresh), share management (list, create, invite), server info, billing | On login, share operations, periodic token refresh |
| Relay server | WebSocket (WSS) | Real-time CRDT document synchronization between collaborators | While editing shared documents |
| Control plane server | HTTPS | Relay token issuance (Ed25519-signed) | Before opening a WebSocket connection |
| OAuth callback (localhost) | HTTP | Receives OAuth redirect on `127.0.0.1` (desktop only) | During OAuth login flow |

**All server URLs are configured by the user** in plugin settings. The default configuration includes `https://cp.tr.entire.vc` (Team Relay hosted), but the user can add, remove, or change servers.

**No telemetry or analytics data is collected.** The plugin does not phone home, track usage, or send any data to third-party services.

## Community

- 🌐 [entire.vc](https://entire.vc)
- 💬 [Discussions](https://github.com/entire-vc/.github/discussions)
- 📧 <support@entire.vc>
- 🛟 [Where to get help and what to expect](https://github.com/entire-vc/evc-team-relay-obsidian/blob/main/SUPPORT.md)

## License

MIT — Copyright (c) 2024-2026 Entire VC. See [LICENSE](LICENSE).

This plugin bundles third-party components that keep their own licences.
Each ships its own `LICENSE` next to the code, and [NOTICE](NOTICE) lists them.
Those files are reproduced as received and are not edited.
