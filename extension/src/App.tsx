/**
 * @file App.tsx
 * Main Side Panel application.
 * Layout: Header → Metrics → StateBar → RequestLog → Actions → Footer
 */

import { Surface } from "@heroui/react";
import {
	ActionButtons,
	ConnectionHeader,
	CooldownTimer,
	MetricsGrid,
	RequestLogTable,
} from "./components";

/**
 * Main Side Panel application.
 * Layout: Header → Metrics → StateBar → RequestLog → Actions → Footer
 */
export default function App() {
	return (
		<Surface
			className="flex min-h-screen w-full max-w-md flex-col gap-4 p-4"
			variant="default"
		>
			{/* Header with connection toggle */}
			<ConnectionHeader />

			{/* Cooldown Timer Alert */}
			<CooldownTimer />

			{/* Metrics dashboard */}
			<MetricsGrid />

			{/* Request log table */}
			<div className="flex-1">
				<RequestLogTable />
			</div>

			{/* Action buttons - sticky at bottom */}
			{/* <div className="sticky bottom-0 z-10 bg-background pb-2 pt-1">
				<ActionButtons />
			</div> */}

			{/* Footer */}
			{/* <footer className="text-center text-[10px] text-default-600">
				Flow Kit Extension v1.0 — Built with React + HeroUI
			</footer> */}
		</Surface>
	);
}
