/** @jest-environment jsdom */
import type { App } from "obsidian";
import { accessBadge, describeAccess, updateAccess } from "../../src/ui/VaultAccess";
import { relativeTarget } from "../../src/ui/sharingPaths";
import { syncStatus, worstStatus, type Activity } from "../../src/ui/SyncActivity";
import { PermissionPolicyModal } from "../../src/ui/PermissionPolicyModal";
import type { PermissionPolicy, PermissionRules } from "../../src/collaboration/PermissionPolicy";

jest.mock("../../src/platformFetch", () => ({ platformFetch: jest.fn() }));
jest.mock("obsidian", () => ({
	Modal: class {
		modalEl = document.createElement("div");
		contentEl = document.createElement("div");
		setTitle() {}
		close() {
			(this as unknown as { onClose(): void }).onClose();
		}
	},
	setIcon: (el: HTMLElement, icon: string) => {
		el.dataset.icon = icon;
	},
}));

Object.assign(HTMLElement.prototype, {
	addClass(this: HTMLElement, name: string) {
		this.classList.add(name);
	},
	empty(this: HTMLElement) {
		this.replaceChildren();
	},
	setText(this: HTMLElement, value: string) {
		this.textContent = value;
	},
});
const id = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const member = id(3);
const top = { path: "Trips", recursive: true },
	child = { path: "Trips/North", recursive: true };
const initial: PermissionPolicy = {
	version: 1,
	actor_id: id(1),
	owner_id: id(1),
	share_id: id(2),
	revision: "a".repeat(64),
	comment_revision: 0,
	members: [{ user_id: member, active: true, administrator: false, email: "traveler@example.test" }],
	file_rules: [],
	comment_rules: [],
};
const saved = { ...initial, ...updateAccess(initial, top, member, "edit") };
test("grant for a top-level folder has no effect on siblings or future top-level folders", () => {
	expect(describeAccess(saved, saved, member, child)).toMatchObject({
		level: "edit",
		reason: "From Trips",
		direct: false,
	});
	expect(describeAccess(saved, saved, member, { path: "Trips Later", recursive: true })).toMatchObject({
		level: "hidden",
		direct: false,
	});
	expect(accessBadge(saved, "New")).toMatchObject({ icon: "lock-keyhole" });
	expect(saved.file_rules).toHaveLength(1);
});
test("folder and exact file exceptions stay separate, paired rules count once", () => {
	const first = updateAccess(saved, child, member, "view");
	const exact = { path: "Trips/North", recursive: false };
	const next = updateAccess(first, exact, member, "hidden");
	const changed = updateAccess(next, top, member, "review");
	expect(describeAccess(saved, first, member, top).exceptions).toBe(1);
	expect(describeAccess(saved, changed, member, top).exceptions).toBe(2);
	expect(describeAccess(saved, changed, member, child).level).toBe("view");
	expect(describeAccess(saved, changed, member, exact).level).toBe("hidden");
	const inherited = updateAccess(changed, child, member, "inherit");
	expect(describeAccess(saved, inherited, member, child).level).toBe("review");
	expect(describeAccess(saved, inherited, member, exact).level).toBe("hidden");
});
test("read does not imply comments and a comment allowance cannot reveal a file", () => {
	const s = { file_rules: [], comment_rules: saved.comment_rules };
	expect(describeAccess(saved, s, member, top)).toMatchObject({ read: false, comment: false });
	expect(
		describeAccess(
			saved,
			{ ...saved, comment_rules: [{ user_id: member, ...child, allowed: false }] },
			member,
			child,
		).label,
	).toBe("Edit Without Comments");
});
test("only paths inside the selected share can be targeted", () => {
	expect(relativeTarget("", "Trips", true)).toEqual(top);
	expect(relativeTarget("Work", "Work/Trips", true)).toEqual(top);
	for (const path of [
		"Work",
		".obsidian",
		"Work/.trash",
		"Work/../Trips",
		"Workplace/Trips",
		"Work/Relay Recovery (local only)/backup",
	])
		expect(relativeTarget("Work", path, true)).toBeUndefined();
});
test("sync status uses transfers, access, inventory and conflict state", () => {
	const s: Activity = {
		access: false,
		conflicts: 0,
		paused: false,
		online: true,
		syncing: false,
		uploads: 0,
		downloads: 0,
	};
	expect(syncStatus(s)).toBe("Up to Date");
	expect(syncStatus({ ...s, online: false })).toBe("Offline");
	expect(syncStatus({ ...s, downloads: 1 })).toBe("Syncing");
	expect(syncStatus({ ...s, plugins: 1 })).toBe("Needs Attention");
	expect(syncStatus({ ...s, bases: 1 })).toBe("Needs Attention");
	expect(worstStatus([s, { ...s, conflicts: 1 }, { ...s, access: true }])).toBe("Access Issue");
	expect(worstStatus([])).toBe("Not Connected");
});

test("opens on saved access, reviews before saving, and cleans up embedded tabs", async () => {
	const stop = jest.fn(),
		save = jest.fn(async (base: PermissionPolicy, rules: PermissionRules) => ({ ...base, ...rules }));
	const modal = new PermissionPolicyModal(
		{} as App,
		{ read: async () => saved, save },
		{
			current: () => true,
			watch: () => () => {},
			panel: {
				title: "Vault",
				initial: child,
				folders: () => ["Trips", "Trips/North", "Private"],
				activity: () => () => {},
				plugins: (el) => {
					el.textContent = "Demo Setup";
					return stop;
				},
			},
		},
	);
	const el = modal.contentEl;
	const click = (label: string) =>
		[...el.querySelectorAll("button")].find((b) => b.textContent === label)!.click();
	await modal.onOpen();
	expect(el.textContent).toContain("From Trips");
	expect(el.textContent).not.toContain("Rule draft");
	click("Plugins");
	expect(el.textContent).toContain("Demo Setup");
	click("People");
	expect(stop).toHaveBeenCalledTimes(1);
	expect(el.textContent).toContain("Edit and Comment");
	click("You");
	expect(el.textContent).toContain("All Current and Future Folders");
	click("Folders");
	click("Advanced");
	expect(el.querySelector<HTMLInputElement>('[aria-label="Rule path"]')?.value).toBe("Trips/North");
	expect(el.querySelector<HTMLSelectElement>('[aria-label="File override"]')?.value).toBe("inherit");
	click("Back to Sharing");
	const select = el.querySelector("select")!;
	expect(select.value).toBe("edit");
	select.value = "view";
	select.dispatchEvent(new Event("change"));
	click("Review Changes");
	expect(el.textContent).toContain("Edit and Comment → View");
	expect(save).not.toHaveBeenCalled();
	click("Save Changes");
	await Promise.resolve();
	await Promise.resolve();
	expect(save).toHaveBeenCalledTimes(1);
	expect(save.mock.calls[0][1].file_rules).toHaveLength(2);
	modal.close();
});
