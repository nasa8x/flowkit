const originalGetBuiltinModule = process.getBuiltinModule;
process.getBuiltinModule = function (name: string, ...rest: any[]) {
	const mod = originalGetBuiltinModule?.apply(this, [name, ...rest] as any);
	if (name === "v8" || name === "node:v8") {
		return {
			...mod,
			startupSnapshot: { isBuildingSnapshot: () => false },
		};
	}
	return mod;
};

// Also polyfill the v8 module directly just in case it's imported via ES modules
import v8 from "node:v8";

if (!(v8 as any).startupSnapshot) {
	(v8 as any).startupSnapshot = { isBuildingSnapshot: () => false };
}
