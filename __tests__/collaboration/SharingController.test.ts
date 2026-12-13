/** @jest-environment jsdom */
import { TFolder } from "obsidian";
import type { VaultShare } from "../../src/VaultShare";
import type TeamRelayPlugin from "../../src/main";
import type { BaseSyncHost } from "../../src/bases/BaseSyncHost";
import { SharingController } from "../../src/ui/SharingController";
import { openPermissionEditor, permissionEditorBinding } from "../../src/ui/openPermissionEditor";

const mockNotices: DocumentFragment[] = [];
jest.mock("obsidian", () => ({
	Component: class {
		register() {}
		registerEvent() {}
		registerInterval() {}
	},
	TFolder: class {},
	Modal: class {},
	Notice: class {
		constructor(fragment: DocumentFragment) {
			mockNotices.push(fragment);
		}
		hide() {}
	},
}));
jest.mock("../../src/platformFetch", () => ({ platformFetch: jest.fn() }));
jest.mock("../../src/ui/openPermissionEditor", () => ({
	openPermissionEditor: jest.fn(),
	permissionEditorBinding: jest.fn(),
}));
jest.mock("../../src/ui/ShareManagementModal", () => ({ ShareManagementModal: jest.fn() }));
function fixture() {
	const share = {
		config: { onpremServerId: "server" },
		path: "",
		entityGuid: "share",
		isOnline: true,
		_liveProvider: { managedIndex: { owner: true } },
		attachmentSettings: { readValue: () => ({ bases: false }) },
	};
	const policy = {
		members: [{ active: true, user_id: "member" }],
		owner_id: "owner",
		file_rules: [],
		comment_rules: [],
	};
	const save = jest.fn(),
		read = jest.fn(async () => policy);
	(permissionEditorBinding as jest.Mock).mockReturnValue({
		client: { read, save },
		current: () => true,
		dispose: jest.fn(),
	});
	let create!: (f: TFolder) => void;
	const file = Object.assign(new TFolder(), { path: "Untitled" });
	const on = () => () => {};
	const plugin = {
		app: {
			workspace: { onLayoutReady: (fn: () => void) => fn(), getActiveFile: () => null },
			vault: {
				on: (_: string, fn: typeof create) => {
					create = fn;
				},
				getAbstractFileByPath: (s: string) => (s === file.path ? file : null),
				getAllLoadedFiles: () => [file],
			},
		},
		shareRegistry: { shareFor: () => share, toArray: () => [share], on },
		authSession: { on },
		relayOnPremSettings: { on },
	};
	const controller = new SharingController(plugin as unknown as TeamRelayPlugin, {} as BaseSyncHost);
	controller.onload();
	return { controller, file, create, share, read, save, plugin };
}
beforeEach(() => {
	jest.useFakeTimers();
	mockNotices.length = 0;
	jest.clearAllMocks();
});
afterEach(() => {
	jest.clearAllTimers();
	jest.useRealTimers();
});

test("new top-level folders offer an explicit decision on the final path, with no permission writes", async () => {
	const f = fixture();
	f.create(f.file);
	f.file.path = "New Folder";
	await jest.advanceTimersByTimeAsync(2000);
	expect(mockNotices).toHaveLength(1);
	expect(mockNotices[0].textContent).toContain("New Folder");
	const buttons = mockNotices[0].querySelectorAll("button");
	expect(buttons[1].textContent).toBe("Keep Private");
	buttons[1].click();
	expect(openPermissionEditor).not.toHaveBeenCalled();
	buttons[0].click();
	expect(openPermissionEditor).toHaveBeenCalledWith(f.plugin, "server", "share", [], {
		path: "New Folder",
		recursive: true,
	});
	expect(f.save).not.toHaveBeenCalled();
	f.controller.onunload();
});
test("ignore children, hidden paths and folders created after losing management rights", async () => {
	const f = fixture();
	for (const name of ["Parent/Child", ".obsidian"]) {
		f.file.path = name;
		f.create(f.file);
		await jest.advanceTimersByTimeAsync(1900);
	}
	f.file.path = "New Folder";
	f.create(f.file);
	f.share._liveProvider.managedIndex.owner = false;
	await jest.advanceTimersByTimeAsync(1900);
	expect(mockNotices).toHaveLength(0);
	expect(f.controller.badge(f.share as unknown as VaultShare, "New Folder")).toBeUndefined();
	expect(f.save).not.toHaveBeenCalled();
	f.controller.onunload();
});
