/**
 * @file ConnectionHeader.tsx
 * Header component hiển thị trạng thái kết nối và toggle connect/disconnect.
 */

import { Button, Switch } from "@heroui/react";
import {
	Coffee,
	Hourglass,
	Loader,
	Loader2,
	Moon,
	PowerOff,
	Sun,
	Trash2,
	WifiOff,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useExtensionStatus } from "../hooks";

const formatTokenAge = (ageMs: number | null): string => {
	if (!ageMs) return "No token";
	const minutes = Math.floor(ageMs / 60000);
	if (minutes < 1) return "Token: Just now";
	if (minutes < 60) return `Token: ${minutes}m ago`;
	return `Token: ${Math.floor(minutes / 60)}h ${minutes % 60}m ago`;
};

/**
 * Header component hiển thị trạng thái kết nối và toggle connect/disconnect.
 * - Dot xanh nhấp nháy khi connected
 * - Switch toggle gửi RECONNECT/DISCONNECT tới background
 */
export function ConnectionHeader() {
	const { connection, refresh } = useExtensionStatus();
	const isConnected = connection.connected;
	const [isDark, setIsDark] = useState(true);

	useEffect(() => {
		const theme = localStorage.getItem("theme") || "dark";
		setIsDark(theme === "dark");
		if (theme === "dark") {
			document.documentElement.classList.add("dark");
		} else {
			document.documentElement.classList.remove("dark");
		}
	}, []);

	const handleToggleTheme = () => {
		const newTheme = isDark ? "light" : "dark";
		setIsDark(!isDark);
		localStorage.setItem("theme", newTheme);
		if (newTheme === "dark") {
			document.documentElement.classList.add("dark");
		} else {
			document.documentElement.classList.remove("dark");
		}
	};

	const handleClearLogs = async () => {
		if (!chrome?.runtime?.sendMessage) return;
		await chrome.runtime.sendMessage({ type: "CLEAR_LOGS" });
		refresh();
	};

	const handleToggle = async (isSelected: boolean) => {
		if (!chrome?.runtime?.sendMessage) return;
		await chrome.runtime.sendMessage({
			type: isSelected ? "RECONNECT" : "DISCONNECT",
		});
		refresh();
	};

	return (
		<div className="flex items-center justify-between px-1">
			<div className="flex items-center gap-2">
				{/* Connection indicator dot */}
				<span
					className={`inline-block h-2.5 w-2.5 rounded-full ${
						isConnected ? "animate-pulse bg-success" : "bg-default-400"
					}`}
				/>
				<span className="text-sm font-semibold">
					{connection.hasToken
						? formatTokenAge(connection.tokenAge)
						: "No token"}
				</span>
			</div>
			<div className="flex items-center gap-3">
				{/* Status Icon */}
				<Button isIconOnly variant="secondary" size="sm">
					{connection.status === "running" && (
						<Loader className="animate-spin text-warning" />
					)}
					{connection.status === "idle" && (
						<Hourglass className="text-success" />
					)}
					{connection.status === "off" && (
						<WifiOff className="text-default-500" />
					)}
				</Button>

				<Button
					isIconOnly
					variant="secondary"
					size="sm"
					onPress={handleClearLogs}
					title="Clear Logs & Metrics"
				>
					<Trash2 size={16} className="text-danger" />
				</Button>

				<Button
					isIconOnly
					variant="secondary"
					size="sm"
					onPress={handleToggleTheme}
					title="Toggle Theme"
				>
					{isDark ? <Sun size={16} /> : <Moon size={16} />}
				</Button>

				<Switch
					aria-label="Kết nối Agent"
					size="sm"
					isSelected={!connection.isManualDisconnect}
					onChange={handleToggle}
				>
					<Switch.Control>
						<Switch.Thumb />
					</Switch.Control>
				</Switch>
			</div>
		</div>
	);
}
