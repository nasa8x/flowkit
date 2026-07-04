/**
 * @file MetricsGrid.tsx
 * Grid hiển thị 3 metric cards: Total requests, Success, Failed.
 */

import { Card } from "@heroui/react";
import { useAppStore } from "../store";

/**
 * Grid hiển thị 3 metric cards: Total requests, Success, Failed.
 * Đọc dữ liệu từ Zustand connection state.
 */
export function MetricsGrid() {
	const metrics = useAppStore((s) => s.connection.metrics);
	const total = metrics.request;
	const success = metrics.success;
	const failed = metrics.failed;

	const cards = [
		{ label: "Total", value: total, color: "text-primary" },
		{ label: "Success", value: success, color: "text-success" },
		{ label: "Failed", value: failed, color: "text-danger" },
	];

	return (
		<div className="grid grid-cols-3 gap-2">
			{cards.map((card) => (
				<Card
					key={card.label}
					className="bg-content1 dark:bg-content2 border border-default-200 dark:border-white/10 shadow-sm p-2 text-center rounded-md"
				>
					<dt className="text-xs font-medium text-default-500">{card.label}</dt>
					<dd className={`mt-1 text-lg font-bold tabular-nums ${card.color}`}>
						{card.value}
					</dd>
				</Card>
			))}
		</div>
	);
}
