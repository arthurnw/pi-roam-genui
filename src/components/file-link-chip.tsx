// Clickable workspace file:line chip shared across dev-native GenUI components.

import { FileCode2 } from "lucide-react";
import { useGenuiHost } from "../web/host-context.tsx";

export function FileLinkChip({ file, line, label }: { file: string; line?: number; label?: string }) {
	const host = useGenuiHost();
	const display = label ?? (line ? `${file}:${line}` : file);
	return (
		<button
			className="anw-genui-file-chip"
			onClick={(e) => host.openFile(file, line, e.currentTarget)}
			title={`Open ${display} in Files`}
			type="button"
		>
			<FileCode2 size={12} />
			<span>{display}</span>
		</button>
	);
}
