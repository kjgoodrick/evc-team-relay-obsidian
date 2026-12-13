import { setIcon } from "obsidian";
import {
	applyPermissionOverrides,
	effectivePermission,
	narrowerPermissionScope,
	type PermissionOverrides,
} from "../collaboration/PermissionEditor";
import {
	permissionRuleKey,
	type PermissionPolicy,
	type PermissionRules,
} from "../collaboration/PermissionPolicy";

export type AccessTarget = { path: string; recursive: boolean };
export type SharingPanel = {
	title: string;
	initial?: AccessTarget;
	pluginChanges?: () => number | undefined;
	folders: () => string[];
	plugins: (el: HTMLElement) => () => void;
	activity: (el: HTMLElement) => () => void;
	onRead?: (policy: PermissionPolicy) => void;
};

const presets = {
	hidden: ["Hidden", "none", "deny"],
	view: ["View", "read", "deny"],
	review: ["View and Comment", "read", "allow"],
	edit: ["Edit and Comment", "write", "allow"],
	inherit: ["Use Parent Access", "inherit", "inherit"],
} as const;

export function updateAccess(rules: PermissionRules, scope: AccessTarget, user: string, preset: string) {
	if (!Object.prototype.hasOwnProperty.call(presets, preset)) throw Error("Choose an access level.");
	const [, file, comment] = presets[preset as keyof typeof presets];
	return applyPermissionOverrides(rules, { ...scope, user_id: user, file, comment });
}

export function describeAccess(
	policy: PermissionPolicy,
	rules: PermissionRules,
	user: string,
	target: AccessTarget,
) {
	const scope = { ...target, user_id: user };
	const key = permissionRuleKey(scope);
	const all = [...rules.file_rules, ...rules.comment_rules];
	const direct = all.some((r) => permissionRuleKey(r) === key);
	const exceptions = new Set(all.filter((r) => narrowerPermissionScope(r, scope)).map(permissionRuleKey))
		.size;
	const permission = effectivePermission(policy, rules, user, target.path, target.recursive);
	const level = !permission.read
		? "hidden"
		: permission.edit
			? permission.comment
				? "edit"
				: "custom"
			: permission.comment
				? "review"
				: "view";
	const label = level === "custom" ? "Edit Without Comments" : presets[level][0];
	const source = (path: string | undefined) =>
		path === undefined ? "Default" : path === target.path ? "Direct" : path || "Vault";
	const files = source(permission.fileSource),
		comments = source(permission.commentSource);
	const reason =
		permission.commentSource !== undefined && comments !== files
			? "Files · " + files + " / Comments · " + comments
			: files === "Direct"
				? "Set Here"
				: files === "Default"
					? "Hidden by Default"
					: "From " + files;
	return { ...permission, label, level, direct, exceptions, reason };
}

export function accessBadge(policy: PermissionPolicy, path: string) {
	const members = policy.members.filter((m) => m.active && !m.administrator && m.user_id !== policy.owner_id);
	const rows = members.map((m) => describeAccess(policy, policy, m.user_id, { path, recursive: true }));
	const count = rows.filter((r) => r.read).length;
	if (rows.some((r) => r.exceptions))
		return { icon: "split", label: "Access Varies Below This Folder", count };
	if (path.includes("/") && rows.some((r) => r.direct))
		return { icon: "git-branch", label: "Custom Folder Access", count };
	if (count)
		return { icon: "users", count, label: "Shared With " + count + (count === 1 ? " Member" : " Members") };
	return { icon: "lock-keyhole", label: "No Regular Member Access", count };
}

export function icon(el: HTMLElement, name: string) {
	const spot = el.createSpan({ cls: "relay-ui-icon", attr: { "aria-hidden": "true" } });
	setIcon(spot, name);
}

export function action(el: HTMLElement, name: string, click: () => void, symbol?: string) {
	const b = el.createEl("button", { cls: "relay-ui-action", attr: { type: "button" } });
	if (symbol) icon(b, symbol);
	b.createSpan({ text: name });
	b.onclick = click;
	return b;
}

function avatar(el: HTMLElement, name: string, owner = false) {
	const initial = Array.from(name.trim())[0]?.toUpperCase() || "?";
	const mark = el.createSpan({ cls: "relay-ui-avatar", text: initial, attr: { "aria-hidden": "true" } });
	if (owner) mark.addClass("relay-ui-owner");
}

export class VaultAccess {
	private tab: "Folders" | "People" | "Plugins" | "Activity" = "Folders";
	private target?: AccessTarget;
	private member = "";
	private expanded = new Set<string>();
	private cleanup?: () => void;
	private focusKey = "";
	constructor(private panel: SharingPanel) {
		this.target = panel.initial;
		if (this.target) this.expandParents(this.target.path);
	}
	private expandParents(path: string) {
		for (let i = path.indexOf("/"); i >= 0; i = path.indexOf("/", i + 1)) this.expanded.add(path.slice(0, i));
	}
	dispose() {
		this.cleanup?.();
		this.cleanup = undefined;
	}

	render(
		el: HTMLElement,
		policy: PermissionPolicy,
		rules: PermissionRules,
		dirty: boolean,
		change: (rules: PermissionRules) => void,
		redraw: () => void,
		advanced: (draft: PermissionOverrides) => void,
		review: () => void,
	) {
		const nav = el.createDiv({ cls: "relay-ui-nav", attr: { role: "group", "aria-label": "Vault Sharing" } });
		const select = (key: string, b: HTMLButtonElement, picked: boolean) => {
			b.setAttribute("aria-pressed", String(picked));
			if (key === this.focusKey) {
				b.focus({ preventScroll: true });
				this.focusKey = "";
			}
		};
		for (const tab of ["Folders", "People", "Plugins", "Activity"] as const) {
			const button = action(nav, tab, () => {
				if (this.tab === tab) return;
				this.tab = tab;
				this.focusKey = tab;
				redraw();
			});
			select(tab, button, this.tab === tab);
			if (tab === "Plugins") {
				const count = this.panel.pluginChanges?.();
				if (count)
					button.createSpan({
						cls: "relay-ui-count",
						text: String(count),
						attr: { "aria-label": count + " to review" },
					});
			}
			if (dirty && (tab === "Plugins" || tab === "Activity")) button.disabled = true;
		}
		const body = el.createDiv({ cls: "relay-ui-body" });
		if (this.tab === "Plugins") {
			this.cleanup = this.panel.plugins(body);
			return;
		}
		if (this.tab === "Activity") {
			this.cleanup = this.panel.activity(body);
			return;
		}

		const folders = [...new Set(this.panel.folders())].sort((a, b) =>
			a.localeCompare(b, undefined, { numeric: true }),
		);
		if (!this.target && folders.length) this.target = { path: folders[0], recursive: true };
		const people = policy.members.filter((m) => m.user_id !== policy.owner_id);
		const ownerName = policy.owner_id === policy.actor_id ? "You" : "Vault Owner";
		const ownerEntry = { user_id: policy.owner_id, email: ownerName, active: true, administrator: true };
		const accounts = [...people, ownerEntry];
		const selected =
			accounts.find((m) => m.user_id === this.member) ??
			people.find((m) => m.active && !m.administrator) ??
			people[0] ??
			ownerEntry;
		const topFolders = folders.filter((f) => !f.includes("/"));
		const split = body.createDiv({ cls: "relay-ui-split" });
		const tree = split.createDiv({ cls: "relay-ui-tree" });
		const detail = split.createDiv({ cls: "relay-ui-details" });
		const go = (target: AccessTarget) => {
			this.tab = "Folders";
			this.target = target;
			this.expandParents(target.path);
			this.focusKey = "f" + target.path;
			redraw();
		};
		if (this.tab === "Folders") {
			tree.createDiv({ cls: "relay-ui-caption", text: "Vault Folders" });
			if (!folders.length) tree.createDiv({ text: "No connected folders available." });
			const parents = new Set(folders.map((f) => f.slice(0, Math.max(0, f.lastIndexOf("/")))));
			for (const path of folders) {
				const parts = path.split("/");
				if (parts.slice(0, -1).some((_, i) => !this.expanded.has(parts.slice(0, i + 1).join("/")))) continue;
				const line = tree.createDiv({ cls: "relay-ui-tree-line" });
				line.addClass("relay-depth-" + Math.min(5, parts.length - 1));
				if (parents.has(path)) {
					const disclosure = action(
						line,
						"",
						() => {
							if (this.expanded.has(path)) this.expanded.delete(path);
							else this.expanded.add(path);
							this.focusKey = "d" + path;
							redraw();
						},
						this.expanded.has(path) ? "chevron-down" : "chevron-right",
					);
					disclosure.setAttribute("aria-label", "Subfolders of " + path);
					disclosure.setAttribute("aria-expanded", String(this.expanded.has(path)));
					disclosure.addClass("relay-ui-disclosure");
					if (this.focusKey === "d" + path) {
						disclosure.focus({ preventScroll: true });
						this.focusKey = "";
					}
				} else line.createSpan({ cls: "relay-ui-spacer" });
				const b = action(
					line,
					parts[parts.length - 1],
					() => go({ path, recursive: true }),
					this.expanded.has(path) ? "folder-open" : "folder",
				);
				b.addClass("relay-ui-folder");
				const badge = accessBadge({ ...policy, ...rules }, path);
				icon(b, badge.icon);
				if (badge.count) b.createSpan({ cls: "relay-ui-caption", text: String(badge.count) });
				b.setAttribute("aria-label", path + " · " + badge.label);
				b.title = badge.label;
				select("f" + path, b, !!this.target?.recursive && this.target.path === path);
			}
			const target = this.target;
			if (target) {
				detail.createEl("h3", { text: target.path || "Whole Vault" });
				detail.createDiv({
					cls: "relay-ui-caption",
					text: target.recursive ? "Includes Subfolders · Exceptions Preserved" : "This File Only",
				});
				const owner = detail.createDiv({ cls: "relay-ui-member" });
				avatar(owner, ownerName, true);
				const ownerLabel = owner.createDiv();
				ownerLabel.createDiv({ text: ownerName });
				ownerLabel.createDiv({ cls: "relay-ui-caption", text: "Owner · Full Access" });
				for (const m of people) {
					const row = detail.createDiv({ cls: "relay-ui-member" });
					avatar(row, m.email || m.user_id);
					const name = row.createDiv();
					name.createDiv({ text: m.email || m.user_id });
					if (!m.active || m.administrator) {
						row.createSpan({ text: m.active ? "Administrator · Full Access" : "Inactive" });
						continue;
					}
					const info = describeAccess(policy, rules, m.user_id, target);
					name.createDiv({
						cls: "relay-ui-caption",
						text:
							info.reason +
							(info.exceptions
								? " · " + info.exceptions + " Exception" + (info.exceptions === 1 ? "" : "s")
								: ""),
					});
					const picker = row.createEl("select", {
						cls: "dropdown",
						attr: { "aria-label": "Access for " + m.email + " to " + target.path },
					});
					if (info.level === "custom")
						picker.createEl("option", { text: info.label, attr: { value: "custom", disabled: "" } });
					for (const [key, [label]] of Object.entries(presets)) {
						if (key === "inherit" && !info.direct) continue;
						picker.createEl("option", { text: label, attr: { value: key } });
					}
					picker.value = info.level;
					if (this.focusKey === "m" + m.user_id) {
						picker.focus({ preventScroll: true });
						this.focusKey = "";
					}
					picker.onchange = () => {
						this.focusKey = "m" + m.user_id;
						try {
							change(updateAccess(rules, target, m.user_id, picker.value));
						} catch {
							picker.value = info.level;
							row.createDiv({
								text: "Unable to add this rule. Check the path and rule limits.",
								attr: { role: "alert" },
							});
						}
					};
					if (info.exceptions) {
						const exceptions = row.createEl("details");
						exceptions.createEl("summary", { text: "Show Exceptions" });
						const paths = new Map(
							[...rules.file_rules, ...rules.comment_rules]
								.filter((r) => narrowerPermissionScope(r, { ...target, user_id: m.user_id }))
								.map((r) => [permissionRuleKey(r), r]),
						);
						for (const r of paths.values())
							action(exceptions, r.path + " · " + describeAccess(policy, rules, m.user_id, r).label, () =>
								go({ path: r.path, recursive: r.recursive }),
							);
					}
				}
				if (!people.length) detail.createDiv({ text: "Add a member in Share Settings to grant access." });
			}
		} else {
			tree.createDiv({ text: "People", cls: "relay-ui-caption" });
			for (const m of accounts) {
				const b = action(
					tree,
					m.email || m.user_id,
					() => {
						this.member = m.user_id;
						this.focusKey = "p" + m.user_id;
						redraw();
					},
					m === ownerEntry ? "key-round" : "user",
				);
				select("p" + m.user_id, b, selected === m);
			}
			if (selected === ownerEntry) {
				detail.createEl("h3", { text: "Full Access" });
				detail.createDiv({ cls: "relay-ui-caption", text: "Owner · All Current and Future Folders" });
				for (const path of topFolders) {
					const row = detail.createDiv({ cls: "relay-ui-member" });
					action(row, path, () => go({ path, recursive: true }), "folder");
					row.createSpan({ text: "Full Access", cls: "relay-ui-granted" });
				}
			} else {
				detail.createEl("h3", { text: selected.email || selected.user_id });
				if (!selected.active || selected.administrator)
					detail.createDiv({ text: selected.active ? "Administrator · Full Access" : "Inactive" });
				else {
					const paths = new Map<string, AccessTarget>();
					const shared = topFolders.filter(
						(path) => describeAccess(policy, rules, selected.user_id, { path, recursive: true }).read,
					).length;
					detail.createDiv({
						cls: "relay-ui-caption",
						text: shared + " of " + topFolders.length + " Top-Level Folders Shared",
					});
					for (const path of topFolders)
						paths.set(permissionRuleKey({ user_id: selected.user_id, path, recursive: true }), {
							path,
							recursive: true,
						});
					for (const r of [...rules.file_rules, ...rules.comment_rules])
						if (r.user_id === selected.user_id)
							paths.set(permissionRuleKey(r), { path: r.path, recursive: r.recursive });
					for (const t of [...paths.values()].sort((a, b) => a.path.localeCompare(b.path))) {
						const info = describeAccess(policy, rules, selected.user_id, t);
						const row = detail.createDiv({ cls: "relay-ui-member" });
						action(row, t.path || "Whole Vault", () => go(t), t.recursive ? "folder" : "file");
						row.createSpan({ text: info.label, cls: info.read ? "relay-ui-granted" : "relay-ui-caption" });
					}
					if (!paths.size) detail.createDiv({ text: "No Folder Access" });
				}
			}
		}
		const selectedRow =
			tree.querySelector<HTMLElement>(":focus") ?? tree.querySelector<HTMLElement>('[aria-pressed="true"]');
		selectedRow?.scrollIntoView?.({ block: "nearest" });
		const footer = body.createDiv({ cls: "relay-ui-footer" });
		const defaultAccess = rules.file_rules.some(
			(r) =>
				r.path === "" &&
				r.permission !== "none" &&
				people.some((m) => m.active && !m.administrator && m.user_id === r.user_id),
		);
		footer.createDiv({
			text: dirty
				? "Unsaved Changes · Review Before Saving"
				: defaultAccess
					? "Whole-vault rules also apply to new folders."
					: "New top-level folders are hidden from members by default.",
			attr: { role: "status" },
		});
		action(footer, "Advanced", () => {
			const eligible = people.filter((m) => m.active && !m.administrator);
			const member = eligible.find((m) => m === selected) ?? eligible[0];
			const scope = {
				user_id: member?.user_id ?? "",
				path: this.target?.path ?? "",
				recursive: this.target?.recursive ?? true,
			};
			const matches = (r: typeof scope) => permissionRuleKey(r) === permissionRuleKey(scope);
			const file = rules.file_rules.find(matches);
			const comment = rules.comment_rules.find(matches);
			advanced({
				...scope,
				file: file?.permission ?? "inherit",
				comment: comment ? (comment.allowed ? "allow" : "deny") : "inherit",
			});
		});
		if (dirty) action(footer, "Review Changes", review).addClass("mod-cta");
	}
}
