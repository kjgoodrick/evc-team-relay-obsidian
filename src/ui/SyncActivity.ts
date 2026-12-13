import { Modal, type App } from "obsidian";
import type { VaultShare } from "../VaultShare";
import type TeamRelayPlugin from "../main";
import { sharingScope } from "./sharingPaths";
import { action } from "./VaultAccess";

export type Activity = {
	access: boolean;
	conflicts: number;
	paused: boolean;
	online: boolean;
	syncing: boolean;
	uploads: number;
	downloads: number;
	last?: number;
	plugins?: number;
	bases?: number;
	waiting?: number;
};

export function syncStatus(s: Activity) {
	if (s.access) return "Access Issue";
	if (s.conflicts || s.paused || s.bases || s.plugins) return "Needs Attention";
	if (!s.online) return "Offline";
	if (s.syncing || s.uploads || s.downloads || s.waiting) return "Syncing";
	return "Up to Date";
}

export function activity(folder: VaultShare): Activity {
	const index = folder._liveProvider?.managedIndex;
	const queue = folder.transfers;
	const uploads = new Set(
		[...queue.pendingUploads, ...queue.activeUploads.toArray()].filter((t) => t.vaultShare === folder),
	);
	const downloads = new Set(
		[...queue.pendingFetches, ...queue.activeFetches.toArray()].filter((t) => t.vaultShare === folder),
	);
	const last = index?.lastInventorySync;
	return {
		access: folder.accessDenied,
		conflicts: index?.conflicts.length ?? 0,
		paused: !!index?.restoreReview || folder.restoreReviewRequired || folder.isRecoveringStructure,
		online: folder.isOnline && (!last || Date.now() - last < 30000),
		syncing: !folder.isPrepared || (index ? !last || index.awaitingInventory : !folder.isSynced),
		uploads: uploads.size,
		downloads: downloads.size,
		last,
	};
}

export function worstStatus(rows: Activity[]) {
	const states = rows.map(syncStatus);
	return (
		(["Access Issue", "Needs Attention", "Offline", "Syncing", "Up to Date"] as const).find((s) =>
			states.includes(s),
		) ?? "Not Connected"
	);
}

export function syncLabel(el: HTMLElement, label: string) {
	if (el.textContent !== label) el.setText(label);
	el.dataset.relayStatus = label;
}

export function renderActivity(el: HTMLElement, plugin: TeamRelayPlugin, folder: VaultShare) {
	const title = el.createDiv({ cls: "relay-ui-status", attr: { role: "status" } });
	const checked = el.createDiv({ cls: "relay-ui-caption" });
	const transfers = el.createDiv({ cls: "relay-ui-member" });
	const files = el.createDiv({ cls: "relay-ui-member" }),
		fileText = files.createSpan();
	action(files, "Review Conflicts", () => folder.openManagedConflicts(), "files");
	const bases = el.createDiv({ cls: "relay-ui-member" }),
		baseText = bases.createSpan();
	action(bases, "Review Bases", () => folder.basesSync?.open(), "table");
	const extensions = el.createDiv({ cls: "relay-ui-member" }),
		pluginText = extensions.createSpan();
	action(extensions, "Review Plugins", () => plugin.sharedPlugins.open(sharingScope(folder)), "blocks");
	const help = el.createDiv({ cls: "relay-ui-caption" });
	const draw = () => {
		if (folder.isTornDown) {
			el.setText("Not Connected");
			return;
		}
		const s = plugin.sharing.activity(folder);
		syncLabel(title, syncStatus(s));
		checked.setText(
			(s.online ? "Online" : "Offline") +
				" · " +
				(s.last
					? "Last inventory sync " + new Date(s.last).toLocaleString()
					: "Waiting for a confirmed inventory sync"),
		);
		const count = (n: number, label: string) => n + " " + label + (n === 1 ? "" : "s");
		const filesStatus = syncStatus({ ...s, plugins: 0 });
		transfers.setText(
			"Files · " + filesStatus + " · " + count(s.uploads, "Upload") + " · " + count(s.downloads, "Download"),
		);
		fileText.setText(s.paused ? "Recovery Review Required" : count(s.conflicts, "File Conflict"));
		baseText.setText(
			!folder.attachmentSettings.readValue().bases
				? "Bases Sync Off"
				: s.bases === undefined
					? "Bases Status Unavailable"
					: s.bases + " Bases to Review · " + s.waiting + " Pending",
		);
		pluginText.setText(
			s.plugins === undefined
				? "Plugin Status Unavailable"
				: s.plugins
					? count(s.plugins, "Plugin") + " to Review"
					: "Plugins Up to Date",
		);
		help.setText(
			s.access
				? "Sign in again or ask the owner to check access."
				: !s.online
					? "Local edits stay on this device until Relay reconnects."
					: "Status covers known transfers and inventory on this device.",
		);
	};
	draw();
	const timer = window.setInterval(draw, 1500);
	return () => window.clearInterval(timer);
}

export class ActivityModal extends Modal {
	private stops: (() => void)[] = [];
	constructor(
		app: App,
		private plugin: TeamRelayPlugin,
	) {
		super(app);
	}
	onOpen() {
		this.setTitle("Sync Activity");
		for (const folder of this.plugin.shareRegistry.toArray()) {
			if (folder.isTornDown || !folder.config.onpremServerId) continue;
			this.contentEl.createEl("h3", { text: folder.path || this.app.vault.getName() });
			this.stops.push(renderActivity(this.contentEl.createDiv(), this.plugin, folder));
		}
		if (!this.stops.length) this.contentEl.createDiv({ text: "No folders connected." });
		const bar = this.contentEl.createDiv({ cls: "relay-ui-footer" });
		action(
			bar,
			"Vault Sharing",
			() => {
				this.close();
				this.plugin.sharing.open();
			},
			"users",
		);
		action(
			bar,
			"Settings",
			() => {
				this.close();
				void this.plugin.showSettingsTab();
			},
			"settings",
		);
	}
	onClose() {
		for (const stop of this.stops) stop();
		this.stops = [];
		this.contentEl.empty();
	}
}
