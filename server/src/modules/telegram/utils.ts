export function escapeHtml(text?: string): string {
	if (!text) return "";
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

export function truncateText(text?: string, limit = 200): string {
	if (!text) return "";
	return text.length > limit ? `${text.substring(0, limit)}...` : text;
}
