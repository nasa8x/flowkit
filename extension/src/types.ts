export type ExtensionState = 'off' | 'idle' | 'running';

export type ChromeMessageType =
  | 'STATUS' | 'STATUS_PUSH' | 'DISCONNECT' | 'RECONNECT'
  | 'REQUEST_LOG' | 'REQUEST_LOG_UPDATE' | 'OPEN_FLOW_TAB'
  | 'REFRESH_TOKEN' | 'GET_CAPTCHA' | 'CAPTCHA_RESULT'
  | 'TRPC_MEDIA_URLS' | 'TASK_UPDATE' | 'RESET_COOLDOWN';

export type AgentCommandType =
  | 'CREATE_PROJECT' | 'GENERATE_IMAGE' | 'GENERATE_VIDEO'
  | 'UPSCALE_VIDEO' | 'GENERATE_AUDIO' | 'UPLOAD_IMAGE'
  | 'CHECK_VIDEO_STATUS' | 'GET_MEDIA'
  | 'api_request' | 'trpc_request' | 'solve_captcha'
  | 'get_status' | 'callback_secret';

export type VideoActionType =
  | 'TEXT_TO_VIDEO' | 'IMAGE_TO_VIDEO'
  | 'INTERPOLATION_TO_VIDEO' | 'REFERENCE_TO_VIDEO';

export type VideoAspectRatio = 'VIDEO_ASPECT_RATIO_LANDSCAPE' | 'VIDEO_ASPECT_RATIO_PORTRAIT';
export type ImageAspectRatio = 'IMAGE_ASPECT_RATIO_LANDSCAPE' | 'IMAGE_ASPECT_RATIO_PORTRAIT';

export interface RequestLogEntry {
  id: string;
  type: string;
  url: string;
  time: string;
  status: number | 'processing' | 'success' | 'failed';
  httpStatus?: number;
  payloadSummary?: string | null;
  response?: unknown;
  error?: any;
}

export interface ExtensionMetrics {
  request: number;
  success: number;
  failed: number;
  captcha?: number;
  error: string | null;
}

export interface StatusResponse {
  connected: boolean;
  hasToken: boolean;
  manualDisconnect: boolean;
  tokenAge: number | null;
  metrics: ExtensionMetrics;
  status: ExtensionState;
}

// Tạm dừng sau nhiều request liên tiếp
export interface ICooldown {
  count: number;
  time: number | null;
  level: number;
  resumeAt?: number;
  reason?: string;
}

export interface AgentMessage {
  id?: string;
  type: AgentCommandType;
  params?: Record<string, unknown>;
  secret?: string;
}

export interface AgentResponse {
  id?: string;
  type?: string;
  status?: number;
  data?: unknown;
  error?: string;
  result?: unknown;
}

export interface CaptchaRequest {
  type: 'GET_CAPTCHA';
  requestId: string;
  pageAction: string;
}

export interface CaptchaResult {
  token?: string;
  error?: string;
}

export type CaptchaResponse = CaptchaResult;

export interface ChromeMessage {
  type: ChromeMessageType;
  [key: string]: unknown;
}

export interface VideoModelTier {
  IMAGE_TO_VIDEO: Record<VideoAspectRatio, string>;
  INTERPOLATION_TO_VIDEO: Record<VideoAspectRatio, string>;
  REFERENCE_TO_VIDEO: Record<VideoAspectRatio, string>;
  TEXT_TO_VIDEO: Record<VideoAspectRatio, string>;
}

export interface ModelsConfig {
  video_models: Record<string, VideoModelTier>;
  image_models: Record<string, string>;
  upscale_models: Record<string, string>;
}

export interface RatiosConfig {
  IMAGE: { LANDSCAPE: string; PORTRAIT: string };
  VIDEO: { LANDSCAPE: string; PORTRAIT: string };
}

export interface GetCaptchaDetail {
  requestId: string;
  pageAction: string;
}

export interface CaptchaResultDetail {
  requestId: string;
  token?: string;
  error?: string;
}

export interface TrpcMediaUrlsDetail {
  url: string;
  body: string;
}

export interface TrpcMediaUrlsMessage {
  type: 'TRPC_MEDIA_URLS';
  trpcUrl: string;
  body: string;
}
