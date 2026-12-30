// Derives positional OpenUI Lang argument indices directly from OPENUI_SCHEMA.$defs
// so label extraction, secret detection, and semantic checks never drift from the catalog schema.

import { OPENUI_SCHEMA } from "../generated/openui-schema.ts";
import type { ComponentCall } from "./source-scan.ts";

type SchemaComponentDef = {
	readonly properties?: Readonly<Record<string, unknown>>;
	readonly required?: readonly string[];
};

const SCHEMA_DEFS: Readonly<Record<string, SchemaComponentDef>> =
	(OPENUI_SCHEMA as unknown as { readonly $defs?: Record<string, SchemaComponentDef> }).$defs ?? {};

const propIndexCache = new Map<string, ReadonlyMap<string, number>>();

function getPropMap(componentName: string): ReadonlyMap<string, number> {
	let map = propIndexCache.get(componentName);
	if (!map) {
		const def = SCHEMA_DEFS[componentName];
		const keys = def?.properties ? Object.keys(def.properties) : [];
		const next = new Map<string, number>();
		for (let i = 0; i < keys.length; i++) {
			next.set(keys[i]!, i);
		}
		propIndexCache.set(componentName, next);
		map = next;
	}
	return map;
}

/** Return the 0-based positional argument index of `propName` for `componentName` in OPENUI_SCHEMA. */
export function getComponentPropIndex(componentName: string, propName: string): number | undefined {
	return getPropMap(componentName).get(propName);
}

/** Read a named positional argument from a parsed ComponentCall using OPENUI_SCHEMA's prop order. */
export function getComponentArg(call: ComponentCall, propName: string): string | undefined {
	const idx = getComponentPropIndex(call.name, propName);
	if (idx === undefined) return undefined;
	return call.args[idx];
}

/** Return the required property names for `componentName` from OPENUI_SCHEMA. */
export function getComponentRequiredProps(componentName: string): readonly string[] | undefined {
	const def = SCHEMA_DEFS[componentName];
	return def ? (def.required ?? []) : undefined;
}
