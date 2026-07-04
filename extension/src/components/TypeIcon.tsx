import {
	ArrowUpCircle,
	Bot,
	Coins,
	Download,
	Film,
	FolderPlus,
	Globe,
	Image as ImageIcon,
	Link,
	RefreshCw,
	Upload,
	Video,
	Volume2,
} from "lucide-react";

export function TypeIcon({
	type,
	className = "",
}: {
	type: string;
	className?: string;
}) {
	const iconProps = { size: 16, className: `text-default-500 ${className}` };

	switch (type) {
		case "GENERATE_IMAGE":
		case "IMAGE_GENERATION":
			return (
				<ImageIcon {...iconProps} className={`text-blue-500 ${className}`} />
			);
		case "GENERATE_VIDEO":
		case "VIDEO_GENERATION":
			return <Film {...iconProps} className={`text-purple-500 ${className}`} />;
		case "UPSCALE_VIDEO":
			return (
				<ArrowUpCircle
					{...iconProps}
					className={`text-green-500 ${className}`}
				/>
			);
		case "GENERATE_AUDIO":
		case "AUDIO_GENERATION":
			return (
				<Volume2 {...iconProps} className={`text-orange-500 ${className}`} />
			);
		case "UPLOAD_IMAGE":
			return <Upload {...iconProps} className={`text-zinc-500 ${className}`} />;
		case "CHECK_VIDEO_STATUS":
			return (
				<RefreshCw {...iconProps} className={`text-teal-500 ${className}`} />
			);
		case "GET_MEDIA":
			return (
				<Download {...iconProps} className={`text-cyan-500 ${className}`} />
			);
		case "CREATE_PROJECT":
			return (
				<FolderPlus {...iconProps} className={`text-yellow-500 ${className}`} />
			);
		case "solve_captcha":
			return <Bot {...iconProps} className={`text-rose-500 ${className}`} />;
		case "trpc_request":
			return <Link {...iconProps} className={`text-indigo-500 ${className}`} />;
		case "CREDITS":
			return (
				<Coins {...iconProps} className={`text-yellow-400 ${className}`} />
			);
		default:
			return (
				<Globe {...iconProps} className={`text-default-500 ${className}`} />
			);
	}
}
