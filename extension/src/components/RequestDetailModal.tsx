import { Button, Modal } from "@heroui/react";
import type { RequestLogEntry } from "../types";
import { TypeIcon } from "./TypeIcon";

export function RequestDetailModal({
	entry,
	onClose,
}: {
	entry: RequestLogEntry;
	onClose: () => void;
}) {
	const fields = [
		{ label: "ID", value: entry.id },
		{ label: "Type", value: <div className="flex items-center gap-2"><TypeIcon type={entry.type} /><span>{entry.type}</span></div> },
		{ label: "Time", value: entry.time },
		{ label: "Status", value: String(entry.status) },
		{ label: "HTTP", value: entry.httpStatus ? String(entry.httpStatus) : "—" },
		{ label: "URL", value: entry.url },
	];

	return (
		<Modal isOpen onOpenChange={(open) => !open && onClose()}>
			<Modal.Backdrop>
				<Modal.Container size="lg">
					<Modal.Dialog>
						<Modal.Header>
							<Modal.Heading>Request Detail</Modal.Heading>
						</Modal.Header>
						<Modal.Body className="space-y-3">
							<dl className="grid grid-cols-[80px_1fr] gap-x-3 gap-y-2 text-sm">
								{fields.map((f) => (
									<div key={f.label} className="contents">
										<dt className="font-medium text-default-500">{f.label}</dt>
										<dd className="break-all font-mono text-foreground">
											{f.value}
										</dd>
									</div>
								))}
							</dl>
							{entry.payloadSummary && (
								<div>
									<h4 className="mb-1 text-xs font-medium text-default-500">
										Payload
									</h4>
									<pre className="max-h-32 overflow-auto rounded bg-content2 p-2 text-xs text-default-600">
										{entry.payloadSummary}
									</pre>
								</div>
							)}
							{entry.error && (
								<div>
									<h4 className="mb-1 text-xs font-medium text-danger">
										Error
									</h4>
									<pre className="overflow-auto rounded bg-danger-50 p-2 text-xs text-danger-500 whitespace-pre-wrap">
										{typeof entry.error === 'string' ? entry.error : JSON.stringify(entry.error, null, 2)}
									</pre>
								</div>
							)}
						</Modal.Body>
						<Modal.Footer>
							<Button variant="outline" size="sm" onPress={onClose}>
								Close
							</Button>
						</Modal.Footer>
					</Modal.Dialog>
				</Modal.Container>
			</Modal.Backdrop>
		</Modal>
	);
}
