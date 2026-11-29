import type { App } from "obsidian";
import type { LocalWorkIO } from "../LocalWorkRecovery";
import { trackNativeDocumentWrite } from "../../storage/native-document-writes";

/** Obsidian's public vault API works on desktop and mobile. File creation is
 * exclusive, so an archive never overwrites an existing partial or complete one. */
export function commentArchiveIO(app: App): LocalWorkIO {
	const vault = app.vault;
	return {
		mkdir: async path => {
			const stat = await vault.adapter.stat(path);
			if (stat?.type === "folder") return;
			if (stat) throw new Error("The local recovery folder is unavailable.");
			try { await trackNativeDocumentWrite(vault, path, () => vault.adapter.mkdir(path)); }
			catch (error) { if ((await vault.adapter.stat(path))?.type !== "folder") throw error; }
		},
		write: async (path, text) => { await trackNativeDocumentWrite(vault, path, () => vault.create(path, text)); },
		writeBinary: async (path, bytes) => { await trackNativeDocumentWrite(vault, path, () => vault.createBinary(path, bytes)); },
		read: path => vault.adapter.read(path), readBinary: path => vault.adapter.readBinary(path),
	};
}
