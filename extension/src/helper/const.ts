/**
 * @file const.ts
 * Hằng số dùng chung trong extension — API config, model definitions, CSS selectors.
 * Các giá trị cấu hình được chia thành nhóm rõ ràng.
 */

import type { ModelsConfig, RatiosConfig } from '../types';

// ─── Storage & URL Patterns ───────────────────────────────────

export const CONFIG_STORAGE_KEY = 'config';
export const TAB_URL_PATTERN = 'https://labs.google/fx/*';

// ─── API Configuration (from env vars) ────────────────────────

/** WebSocket URL tới agent server */
export const AGENT_WS_URL = process.env.AGENT_WS_URL || 'ws://127.0.0.1:8080/ws/flow';

/** Google Flow API key */
export const API_KEY = 'AIzaSyBtrm0o5ab1c-Ec8ZuLcGt3oJAA5VWt3pY';

/** Base URL cho Flow API */
export const BASE_API_URL = 'https://aisandbox-pa.googleapis.com/v1';

/** HTTP callback URL cho agent server — dùng để gửi response nhanh hơn WebSocket */
export const CALLBACK_URL = process.env.CALLBACK_URL || 'http://127.0.0.1:8080/api/ext/callback';

/** reCAPTCHA Enterprise site key — dùng trong content script */
export const RECAPTCHA_SITE_KEY = '6LdsFiUsAAAAAIjVDZcuLhaHiDn5nnHVXVRQGeMV';

/** Centralized API endpoint map */
export const API = {
  GENERATE_AUDIO: `${BASE_API_URL}/flow:batchGenerateAudio?key=${API_KEY}`,
  UPLOAD_IMAGE: `${BASE_API_URL}/flow/uploadImage?key=${API_KEY}`,
  UPSCALE_VIDEO: `${BASE_API_URL}/video:batchAsyncGenerateVideoUpsampleVideo?key=${API_KEY}`,
  CHECK_VIDEO_STATUS: `${BASE_API_URL}/video:batchCheckAsyncVideoGenerationStatus?key=${API_KEY}`,
  CREDITS: `${BASE_API_URL}/credits?key=${API_KEY}`,
  USER_INFO: 'https://www.googleapis.com/oauth2/v2/userinfo',
  CREATE_PROJECT: 'https://labs.google/fx/api/trpc/project.createProject',

  GENERATE_IMAGE: (pid: string) => `${BASE_API_URL}/projects/${pid}/flowMedia:batchGenerateImages?key=${API_KEY}`,
  GENERATE_VIDEO: (ep: string) => `${BASE_API_URL}/video:${ep}?key=${API_KEY}`,
  GET_MEDIA: (id: string) => `${BASE_API_URL}/media/${id}?key=${API_KEY}`,
};

// ─── Model Definitions ────────────────────────────────────────

/** Cấu hình toàn bộ model: video (theo tier), image, upscale */
export const MODELS: ModelsConfig = {
  video_models: {
    LITE_LOW_PRIORITY: {
      IMAGE_TO_VIDEO: {
        VIDEO_ASPECT_RATIO_LANDSCAPE: 'veo_3_1_i2v_lite_low_priority',
        VIDEO_ASPECT_RATIO_PORTRAIT: 'veo_3_1_i2v_lite_low_priority',
      },
      INTERPOLATION_TO_VIDEO: {
        VIDEO_ASPECT_RATIO_LANDSCAPE: 'veo_3_1_interpolation_lite_low_priority',
        VIDEO_ASPECT_RATIO_PORTRAIT: 'veo_3_1_interpolation_lite_low_priority',
      },
      REFERENCE_TO_VIDEO: {
        VIDEO_ASPECT_RATIO_LANDSCAPE: 'veo_3_1_r2v_lite_low_priority',
        VIDEO_ASPECT_RATIO_PORTRAIT: 'veo_3_1_r2v_lite_low_priority',
      },
      TEXT_TO_VIDEO: {
        VIDEO_ASPECT_RATIO_LANDSCAPE: 'veo_3_1_t2v_lite_low_priority',
        VIDEO_ASPECT_RATIO_PORTRAIT: 'veo_3_1_t2v_lite_low_priority',
      },
    },
    fast: {
      IMAGE_TO_VIDEO: {
        VIDEO_ASPECT_RATIO_LANDSCAPE: 'veo_3_1_i2v_s_fast',
        VIDEO_ASPECT_RATIO_PORTRAIT: 'veo_3_1_i2v_s_fast_portrait',
      },
      INTERPOLATION_TO_VIDEO: {
        VIDEO_ASPECT_RATIO_LANDSCAPE: 'veo_3_1_interpolation_s_fast',
        VIDEO_ASPECT_RATIO_PORTRAIT: 'veo_3_1_interpolation_s_fast',
      },
      REFERENCE_TO_VIDEO: {
        VIDEO_ASPECT_RATIO_LANDSCAPE: 'veo_3_1_r2v_fast',
        VIDEO_ASPECT_RATIO_PORTRAIT: 'veo_3_1_r2v_fast_portrait',
      },
      TEXT_TO_VIDEO: {
        VIDEO_ASPECT_RATIO_LANDSCAPE: 'veo_3_1_t2v_fast',
        VIDEO_ASPECT_RATIO_PORTRAIT: 'veo_3_1_t2v_fast_portrait',
      },
    },
  },
  image_models: {
    NANO_BANANA_PRO: 'GEM_PIX_2',
    NANO_BANANA_2: 'NARWHAL',
  },
  upscale_models: {
    VIDEO_RESOLUTION_4K: 'veo_3_1_upsampler_4k',
    VIDEO_RESOLUTION_1080P: 'veo_3_1_upsampler_1080p',
  },
};

/** Aspect ratio mapping — chuyển đổi từ tên ngắn sang API enum */
export const RATIOS: RatiosConfig = {
  IMAGE: {
    LANDSCAPE: 'IMAGE_ASPECT_RATIO_LANDSCAPE',
    PORTRAIT: 'IMAGE_ASPECT_RATIO_PORTRAIT',
  },
  VIDEO: {
    LANDSCAPE: 'VIDEO_ASPECT_RATIO_LANDSCAPE',
    PORTRAIT: 'VIDEO_ASPECT_RATIO_PORTRAIT',
  },
};
