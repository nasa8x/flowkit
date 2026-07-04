import { Chip, Table, Tooltip } from "@heroui/react";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { useState } from "react";
import { useRequestLog } from "../hooks";
import type { RequestLogEntry } from "../types";
import { RequestDetailModal } from "./RequestDetailModal";
import { TypeIcon } from "./TypeIcon";

function formatTime(iso: string): string {
	try {
		return new Date(iso).toLocaleTimeString("en-US", { hour12: false });
	} catch {
		return iso;
	}
}

const STATUS_CONFIG: Record<
	string,
	{ icon: React.ReactNode; className: string }
> = {
	success: {
		icon: <CheckCircle2 size={14} />,
		className: "bg-success/20 text-success",
	},
	failed: {
		icon: <XCircle size={14} />,
		className: "bg-danger/20 text-danger",
	},
	processing: {
		icon: <Loader2 size={14} className="animate-spin" />,
		className: "bg-warning/20 text-warning",
	},
};

function StatusBadge({ status }: { status: RequestLogEntry["status"] }) {
	const key =
		typeof status === "number"
			? status < 400
				? "success"
				: "failed"
			: String(status);
	const c = STATUS_CONFIG[key] || STATUS_CONFIG.processing;
	return (
		<Chip size="sm" className={`px-0 min-w-0 ${c.className}`}>
			{c.icon}
		</Chip>
	);
}

export function RequestLogTable() {
	const { entries, isLoading } = useRequestLog();
	const [selectedEntry, setSelectedEntry] = useState<RequestLogEntry | null>(
		null,
	);

	if (isLoading)
		return (
			<div className="py-8 text-center text-sm text-default-500">
				Loading...
			</div>
		);
	if (entries.length === 0)
		return (
			<div className="py-8 text-center text-sm text-default-500">
				No request yet
			</div>
		);

	return (
		<>
			<Table>
				<Table.ScrollContainer>
					<Table.Content
						aria-label="Request log"
						selectionMode="single"
						onRowAction={(key) => {
							const entry = entries.find((e) => e.id === key);
							if (entry) setSelectedEntry(entry);
						}}
					>
						<Table.Header>
							<Table.Column>Time</Table.Column>
							<Table.Column>Status</Table.Column>
							<Table.Column isRowHeader>Type</Table.Column>
							<Table.Column>Error</Table.Column>
						</Table.Header>
						<Table.Body>
							{entries.map((entry) => (
								<Table.Row
									key={entry.id}
									id={entry.id}
									className="cursor-pointer text-xs transition-colors even:bg-default-50/50 hover:bg-default-100"
								>
									<Table.Cell className="text-xs text-default-400">
										{formatTime(entry.time)}
									</Table.Cell>
									<Table.Cell className="text-center text-xs">
										<StatusBadge status={entry.status} />
									</Table.Cell>
									<Table.Cell className="text-xs">
										<Tooltip delay={0}>
											<Tooltip.Trigger>
												<div className="flex w-6 justify-center">
													<TypeIcon type={entry.type} />
												</div>
											</Tooltip.Trigger>
											<Tooltip.Content placement="right">
												<p>{entry.type}</p>
											</Tooltip.Content>
										</Tooltip>
									</Table.Cell>

									<Table.Cell className="max-w-[120px] truncate text-xs text-danger/80">
										{entry.error
											? typeof entry.error === "string"
												? entry.error
												: entry.error.message || JSON.stringify(entry.error)
											: "—"}
									</Table.Cell>
								</Table.Row>
							))}
						</Table.Body>
					</Table.Content>
				</Table.ScrollContainer>
			</Table>

			{selectedEntry && (
				<RequestDetailModal
					entry={selectedEntry}
					onClose={() => setSelectedEntry(null)}
				/>
			)}
		</>
	);
}
