import { Component, Notice, TFolder, type TAbstractFile, type Menu } from "obsidian";
import type TeamRelayPlugin from "../main";
import type { VaultShare } from "../VaultShare";
import type { BaseSyncHost } from "../bases/BaseSyncHost";
import type { PermissionPolicy } from "../collaboration/PermissionPolicy";
import { openPermissionEditor, permissionEditorBinding } from "./openPermissionEditor";
import { accessBadge, type AccessTarget, type SharingPanel } from "./VaultAccess";
import { activity, renderActivity, type Activity } from "./SyncActivity";
import { ShareManagementModal } from "./ShareManagementModal";
import { toSharePath } from "../vaultRootPath";

import { relativeTarget, sharingScope } from "./sharingPaths";

/** Keep administrative reads scoped to the current session. Explorer rows only
 * receive derived labels, never a member's inventory or another user's login. */
export class SharingController extends Component {
	private closed = false;
	private labels = new WeakMap<VaultShare, Map<string, ReturnType<typeof accessBadge>>>();
	private measured = new WeakMap<VaultShare, { bases: number; waiting: number }>();
	private reading = new WeakSet<VaultShare>();
	private generation = 0;
	private lastRead = new WeakMap<VaultShare, number>();
	private checkingBases = false;
	private timers = new Set<number>();
	constructor(
		private plugin: TeamRelayPlugin,
		private bases: BaseSyncHost,
	) {
		super();
	}
	onload() {
		const reset = () => {
			this.generation++;
			this.labels = new WeakMap();
			this.measured = new WeakMap();
			this.lastRead = new WeakMap();
			this.plugin.explorerDecorations?.refreshAllRows();
		};
		this.register(this.plugin.authSession.on(reset));
		this.register(this.plugin.relayOnPremSettings.on(reset));
		this.register(this.plugin.shareRegistry.on(reset));
		this.registerInterval(window.setInterval(() => this.refresh(), 5000));
		this.plugin.app.workspace.onLayoutReady(() => {
			if (this.closed) return;
			this.refresh();
			this.registerEvent(
				this.plugin.app.vault.on("create", (file) => {
					if (!(file instanceof TFolder)) return;
					const share = this.plugin.shareRegistry.shareFor(file.path);
					if (!share || share.path !== "" || file.path.includes("/") || !this.manages(share)) return;
					const timer = window.setTimeout(() => {
						this.timers.delete(timer);
						if (
							this.closed ||
							!this.manages(share) ||
							file.path.includes("/") ||
							this.plugin.app.vault.getAbstractFileByPath(file.path) !== file ||
							!relativeTarget("", file.path, true)
						)
							return;
						void this.offerAccess(share, file);
					}, 1800);
					this.timers.add(timer);
				}),
			);
		});
	}
	onunload() {
		this.closed = true;
		this.generation++;
		for (const timer of this.timers) window.clearTimeout(timer);
		this.timers.clear();
	}
	private manages(folder: VaultShare) {
		return (
			!folder.isTornDown &&
			!!folder.config.onpremServerId &&
			folder.isOnline &&
			!!folder._liveProvider?.managedIndex?.owner &&
			!folder.accessDenied
		);
	}
	private refresh() {
		if (this.closed) return;
		const shares = this.plugin.shareRegistry
			.toArray()
			.filter((f) => !f.isTornDown && f.config.onpremServerId && f._liveProvider?.managedIndex);
		for (const folder of shares) {
			if (!this.manages(folder)) {
				if (this.labels.delete(folder)) {
					this.lastRead.delete(folder);
					this.plugin.explorerDecorations?.refreshAllRows();
				}
				continue;
			}
			if (!this.reading.has(folder) && Date.now() - (this.lastRead.get(folder) ?? 0) > 60000)
				void this.loadBadges(folder);
		}
		if (!this.checkingBases) void this.measureBases(shares);
	}
	private async measureBases(shares: VaultShare[]) {
		this.checkingBases = true;
		const generation = this.generation;
		try {
			for (const folder of shares) {
				if (this.closed || generation !== this.generation) return;
				if (!folder.attachmentSettings.readValue().bases) {
					this.measured.delete(folder);
					continue;
				}
				try {
					const rows = await this.bases.rows(folder);
					if (generation !== this.generation) return;
					let bases = 0,
						waiting = 0;
					for (const { record: r } of rows) {
						if (
							r.conflict ||
							r.reviewRequired ||
							(r.retirement && r.retirement.move?.state !== "complete") ||
							(r.restore && r.restore.state !== "created")
						)
							bases++;
						else if (r.pending || r.download) waiting++;
					}
					this.measured.set(folder, { bases, waiting });
				} catch {
					this.measured.delete(folder);
				}
			}
		} finally {
			this.checkingBases = false;
		}
	}
	activity(folder: VaultShare): Activity {
		return {
			...activity(folder),
			...this.measured.get(folder),
			plugins: folder.config.onpremServerId
				? this.plugin.sharedPlugins?.changes(sharingScope(folder))
				: undefined,
		};
	}
	badge(folder: VaultShare, path: string) {
		return this.manages(folder) ? this.labels.get(folder)?.get(path) : undefined;
	}
	private folders(folder: VaultShare) {
		if (folder.isTornDown) return [];
		return this.plugin.app.vault.getAllLoadedFiles().flatMap((file) => {
			if (!(file instanceof TFolder)) return [];
			const t = relativeTarget(folder.path, toSharePath(file.path), true);
			return t ? [t.path] : [];
		});
	}
	private update(folder: VaultShare, policy: PermissionPolicy) {
		if (!this.manages(folder) || this.closed) return;
		const labels = new Map<string, ReturnType<typeof accessBadge>>();
		for (const path of this.folders(folder)) labels.set(path, accessBadge(policy, path));
		this.labels.set(folder, labels);
		this.lastRead.set(folder, Date.now());
		this.plugin.explorerDecorations?.refreshAllRows();
	}
	private async loadBadges(folder: VaultShare) {
		const scope = sharingScope(folder),
			generation = this.generation;
		const binding = permissionEditorBinding(this.plugin, scope.serverId, scope.id);
		if (!binding) return;
		this.reading.add(folder);
		this.lastRead.set(folder, Date.now());
		try {
			const policy = await binding.client.read();
			if (binding.current() && generation === this.generation) this.update(folder, policy);
		} catch {
			if (generation === this.generation && this.labels.delete(folder))
				this.plugin.explorerDecorations?.refreshAllRows();
		} finally {
			binding.dispose();
			this.reading.delete(folder);
		}
	}
	private async offerAccess(folder: VaultShare, file: TFolder) {
		const scope = sharingScope(folder);
		const binding = permissionEditorBinding(this.plugin, scope.serverId, scope.id);
		if (!binding) return;
		try {
			const policy = await binding.client.read();
			const path = file.path;
			if (
				!binding.current() ||
				this.closed ||
				!this.manages(folder) ||
				path.includes("/") ||
				this.plugin.app.vault.getAbstractFileByPath(path) !== file ||
				!relativeTarget("", path, true)
			)
				return;
			this.update(folder, policy);
			const badge = this.badge(folder, path);
			if (!badge) return;
			const fragment = document.createDocumentFragment();
			fragment.append(
				path +
					" · " +
					(badge.icon === "lock-keyhole" ? "Private to Owners and Administrators" : badge.label) +
					" ",
			);
			const button = document.createElement("button");
			button.textContent = "Manage Access";
			button.onclick = () => {
				notice.hide();
				const target = relativeTarget("", file.path, true);
				if (
					!this.closed &&
					this.manages(folder) &&
					target &&
					!file.path.includes("/") &&
					this.plugin.app.vault.getAbstractFileByPath(file.path) === file
				)
					this.open(folder, target);
			};
			fragment.append(button);
			if (badge.icon === "lock-keyhole") {
				const keep = document.createElement("button");
				keep.textContent = "Keep Private";
				keep.onclick = () => notice.hide();
				fragment.append(keep);
			}
			const notice = new Notice(fragment, 15000);
		} catch {
			/* The default is always the server policy. Never auto-grant. */
		} finally {
			binding.dispose();
		}
	}
	menu(menu: Menu, file: TAbstractFile) {
		const folder = this.plugin.shareRegistry.shareFor(file.path);
		if (!folder || !this.manages(folder)) return;
		const target = relativeTarget(folder.path, file.path, file instanceof TFolder);
		if (target)
			menu.addItem((item) =>
				item
					.setTitle("Manage Access")
					.setIcon("users")
					.onClick(() => this.open(folder, target)),
			);
	}
	open(folder?: VaultShare, initial?: AccessTarget) {
		const connected = this.plugin.shareRegistry
			.toArray()
			.filter((f) => !f.isTornDown && f.config.onpremServerId);
		const chosen = folder ?? (connected.length === 1 ? connected[0] : undefined);
		if (chosen && this.manages(chosen)) {
			const scope = sharingScope(chosen);
			const parent = this.plugin.app.workspace.getActiveFile()?.parent;
			const current = parent ? relativeTarget(chosen.path, toSharePath(parent.path), true) : undefined;
			openPermissionEditor(this.plugin, scope.serverId, scope.id, [], initial ?? current);
		} else
			new ShareManagementModal(
				this.plugin.app,
				this.plugin,
				chosen?.config.onpremServerId,
				undefined,
				chosen?.entityGuid,
			).open();
	}
	panel(folder: VaultShare, initial?: AccessTarget): SharingPanel {
		const scope = sharingScope(folder);
		return {
			title: folder.path || this.plugin.app.vault.getName(),
			initial,
			pluginChanges: () => this.plugin.sharedPlugins.changes(scope),
			folders: () => this.folders(folder),
			plugins: (el) => this.plugin.sharedPlugins.mount(el, scope),
			activity: (el) => renderActivity(el, this.plugin, folder),
			onRead: (policy) => this.update(folder, policy),
		};
	}
}
