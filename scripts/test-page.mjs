// Runs Pi Roam real-Chromium component tests (`test/*.test.tsx`) in a clean temp copy with
// `node_modules` symlinked beside it (Pi Roam 1.12 refuses to build a plugin when `@earendil-works/pi-roam`
// lives inside the plugin's own `node_modules`).

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const from = resolve(import.meta.dirname, "..");
const tempRoot = mkdtempSync(join(tmpdir(), "anw-genui-test-"));
const copy = join(tempRoot, "pi-roam-genui");

const macChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const env = { ...process.env };
if (!env.CHROMIUM_BIN && existsSync(macChrome)) {
	env.CHROMIUM_BIN = macChrome;
}

try {
	cpSync(from, copy, {
		recursive: true,
		filter: (p) => !/\/(node_modules|\.git)$/.test(p),
	});
	symlinkSync(join(from, "node_modules"), join(tempRoot, "node_modules"));
	const patterns = process.argv.slice(2);
	const { status } = spawnSync(
		process.execPath,
		[
			"--disable-warning=ExperimentalWarning",
			"--import",
			"@earendil-works/pi-roam/v1/testing/register",
			"--test",
			"--test-timeout=120000",
			"--test-force-exit",
			...(patterns.length > 0 ? patterns : ["test/*.test.tsx"]),
		],
		{ cwd: copy, env, stdio: "inherit" },
	);
	process.exitCode = status ?? 1;
} finally {
	rmSync(tempRoot, { recursive: true, force: true });
}
