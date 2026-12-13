import type { VaultShare } from "../VaultShare";
import type { AccessTarget } from "./VaultAccess";
import { permissionPath } from "../collaboration/PermissionPolicy";
import { isConflictCopyPath } from "../conflictCopyPath";

export function sharingScope(folder: VaultShare) {
	return {
		serverId: folder.config.onpremServerId!,
		id: folder.entityGuid,
		name: folder.path || "Whole Vault",
	};
}

export function relativeTarget(root: string, path: string, recursive: boolean): AccessTarget | undefined {
	if (!path || path === root || (root && !path.startsWith(root + "/")) || isConflictCopyPath(path)) return;
	const relative = root ? path.slice(root.length + 1) : path;
	if (permissionPath(relative, recursive)) return { path: relative, recursive };
}
