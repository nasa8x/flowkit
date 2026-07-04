// Command handlers — matches original background.js handlers exactly

import { API, MODELS, RATIOS } from "../helper/const";
import type { AgentMessage } from "../types";
import { solveCaptcha } from "./captcha";
import { buildContext, execFetch } from "./fetch-executor";
import { logRequest, updateLog } from "./logger";
import { endTask, startTask, state } from "./state";
import { sendWebSocketMessage } from "./websocket";

const p = (msg: AgentMessage) => msg.params || {};

/** Image generation — POST flowMedia:batchGenerateImages */
async function handleGenerateImage(msg: AgentMessage): Promise<void> {
  const {
    prompt,
    projectId,
    ratio = "PORTRAIT",
    model = "NANO_BANANA_2",
    refs = [],
    seed = Math.floor(Math.random() * 1000000),
  } = p(msg) as Record<string, unknown>;

  const ctx = buildContext(projectId as string);
  const imageAspectRatio =
    RATIOS.IMAGE[ratio as string as keyof typeof RATIOS.IMAGE] ||
    RATIOS.IMAGE.PORTRAIT;
  const imageModelName = MODELS.image_models[model as string] || model;

  await execFetch(
    msg,
    API.GENERATE_IMAGE(projectId as string),
    {
      clientContext: ctx,
      mediaGenerationContext: { batchId: self.crypto.randomUUID() },
      useNewMedia: true,
      requests: [
        {
          clientContext: ctx,
          seed,
          structuredPrompt: { parts: [{ text: prompt }] },
          imageAspectRatio,
          imageModelName,
          imageInputs: (refs as string[]).map((id) => ({
            name: id,
            imageInputType: "IMAGE_INPUT_TYPE_REFERENCE",
          })),
        },
      ],
    },
    "IMAGE_GENERATION",
  );
}

/** Video generation — dynamic endpoint per action type */
async function handleGenerateVideo(msg: AgentMessage): Promise<void> {
  const {
    prompt,
    projectId,
    refs = [],
    ratio = "PORTRAIT",
    model = "low",
    mode,
    seed = Math.floor(Math.random() * 100000),
    narrator,
  } = p(msg) as Record<string, unknown>;

  const refArr = refs as string[];
  const hasRefs = refArr.length > 0;

  // Determine action type
  let actionType = "TEXT_TO_VIDEO";
  if (hasRefs) {
    if (mode === "IMAGE_TO_VIDEO") {
      actionType =
        refArr.length > 1 ? "INTERPOLATION_TO_VIDEO" : "IMAGE_TO_VIDEO";
    } else {
      actionType = "REFERENCE_TO_VIDEO";
    }
  }

  const aspectRatio =
    RATIOS.VIDEO[ratio as string as keyof typeof RATIOS.VIDEO] ||
    RATIOS.VIDEO.PORTRAIT;

  // Select endpoint and image payload
  let endpoint = "batchAsyncGenerateVideoText";
  let imagePayload: Record<string, unknown> = {};

  if (
    actionType === "IMAGE_TO_VIDEO" ||
    actionType === "INTERPOLATION_TO_VIDEO"
  ) {
    endpoint = "batchAsyncGenerateVideoStartImage";
    imagePayload = { startImage: { mediaId: refArr[0] } };
    if (actionType === "INTERPOLATION_TO_VIDEO") {
      endpoint = "batchAsyncGenerateVideoStartAndEndImage";
      imagePayload.endImage = { mediaId: refArr[1] };
    }
  } else if (actionType === "REFERENCE_TO_VIDEO") {
    endpoint = "batchAsyncGenerateVideoReferenceImages";
    imagePayload = {
      referenceImages: refArr.map((mid) => ({
        mediaId: mid,
        imageUsageType: "IMAGE_USAGE_TYPE_ASSET",
      })),
    };
  }

  // Resolve model key
  const fallbackModels: Record<string, string> = {
    IMAGE_TO_VIDEO: "veo_3_1_i2v_lite_low_priority",
    INTERPOLATION_TO_VIDEO: "veo_3_1_interpolation_lite_low_priority",
    REFERENCE_TO_VIDEO: "veo_3_1_r2v_lite_low_priority",
    TEXT_TO_VIDEO: "veo_3_1_t2v_lite_low_priority",
  };
  const videoModelKey =
    MODELS.video_models[model as string]?.[
    actionType as keyof typeof MODELS.video_models.fast
    ]?.[aspectRatio as keyof typeof RATIOS.VIDEO] || fallbackModels[actionType];

  // Build request
  const requestObj: Record<string, unknown> = {
    aspectRatio,
    seed,
    textInput: { structuredPrompt: { parts: [{ text: prompt }] } },
    videoModelKey,
    metadata: {},
    ...imagePayload,
  };
  if (hasRefs && narrator) {
    requestObj.referenceAudio = [
      { mediaId: (narrator as string).toLowerCase() },
    ];
  }

  const body = {
    clientContext: buildContext(projectId as string),
    mediaGenerationContext: { batchId: self.crypto.randomUUID() },
    requests: [requestObj],
    useV2ModelConfig: true,
  };

  // Route through handleApiRequest (matches original pattern)
  const url = API.GENERATE_VIDEO(endpoint);
  await execFetch(
    {
      id: msg.id,
      type: msg.type,
      params: {
        url,
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body,
        captchaAction: "VIDEO_GENERATION",
      },
    },
    url,
    body,
    "VIDEO_GENERATION",
  );
}

/** Video upscale — POST video:batchAsyncGenerateVideoUpsampleVideo */
async function handleUpscaleVideo(msg: AgentMessage): Promise<void> {
  const {
    mediaId,
    projectId,
    sceneId,
    ratio = "PORTRAIT",
    resolution = "VIDEO_RESOLUTION_1080P",
    seed = Math.floor(Math.random() * 100000),
  } = p(msg) as Record<string, unknown>;

  const aspectRatio =
    RATIOS.VIDEO[ratio as string as keyof typeof RATIOS.VIDEO] ||
    RATIOS.VIDEO.PORTRAIT;
  const videoModelKey =
    MODELS.upscale_models[resolution as string] ||
    MODELS.upscale_models.VIDEO_RESOLUTION_1080P;

  await execFetch(
    msg,
    API.UPSCALE_VIDEO,
    {
      clientContext: buildContext(projectId as string),
      requests: [
        {
          aspectRatio,
          resolution,
          seed,
          metadata: { sceneId },
          videoInput: { mediaId },
          videoModelKey,
        },
      ],
    },
    "VIDEO_GENERATION",
  );
}

/** Audio generation — POST flow:batchGenerateAudio */
async function handleGenerateAudio(msg: AgentMessage): Promise<void> {
  const {
    dialog,
    voice,
    reference,
    projectId = "41878884-480e-498b-ade6-e65f426abaf9",
    modelKey = "gemini_v4s_tts_flow",
    generationType = "PREVIEW",
    speaker = "Bong",
  } = p(msg) as Record<string, unknown>;

  await execFetch(
    msg,
    API.GENERATE_AUDIO,
    {
      clientContext: buildContext(projectId as string),
      requests: [
        {
          dialog,
          voicePerformance: voice,
          modelKey,
          voiceConfigs: [{ speaker, voice: reference }],
          generationType,
        },
      ],
    },
    "AUDIO_GENERATION",
  );
}

/** Upload image — delegates to handleApiRequest */
async function handleUploadImage(msg: AgentMessage): Promise<void> {
  const { base64Data, projectId, mimeType, fileName } = p(msg) as Record<
    string,
    unknown
  >;
  await handleApiRequest({
    id: msg.id,
    type: msg.type,
    params: {
      url: API.UPLOAD_IMAGE,
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: {
        clientContext: { projectId, tool: "PINHOLE" },
        imageBytes: base64Data,
        isUserUploaded: true,
        isHidden: false,
        mimeType,
        fileName,
      },
    },
  } as AgentMessage);
}

/** Check video status — POST video:batchCheckAsyncVideoGenerationStatus */
async function handleCheckVideoStatus(msg: AgentMessage): Promise<void> {
  const { operations, media } = p(msg) as Record<string, unknown>;
  const body: Record<string, unknown> = {};
  if (operations) body.operations = operations;
  if (media) body.media = media;

  await handleApiRequest({
    id: msg.id,
    type: msg.type,
    params: {
      url: API.CHECK_VIDEO_STATUS,
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body,
    },
  } as AgentMessage);
}

/** Get media — GET media/{mediaId} */
async function handleGetMedia(msg: AgentMessage): Promise<void> {
  const { mediaId } = p(msg) as Record<string, unknown>;
  await handleApiRequest({
    id: msg.id,
    type: msg.type,
    params: {
      url: API.GET_MEDIA(mediaId as string),
      method: "GET",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
    },
  } as AgentMessage);
}

/** Create project — delegates to handleTrpcRequest */
async function handleCreateProject(msg: AgentMessage): Promise<void> {
  const { projectTitle, toolName = "PINHOLE" } = p(msg) as Record<
    string,
    unknown
  >;
  await handleTrpcRequest({
    id: msg.id,
    type: msg.type,
    params: {
      url: API.CREATE_PROJECT,
      method: "POST",
      body: { json: { projectTitle, toolName } },
    },
  } as AgentMessage);
}

/** Generic API request — proxied through execFetch */
async function handleApiRequest(msg: AgentMessage): Promise<void> {
  await execFetch(
    msg,
    (msg.params?.url as string) || "",
    (msg.params?.body as Record<string, unknown>) || null,
    msg.params?.captchaAction as string,
  );
}

/** TRPC request — fetch with credentials: include, Bearer auth */
async function handleTrpcRequest(msg: AgentMessage): Promise<void> {
  const { id, params = {} } = msg;
  const { url, method = "POST", body } = params as Record<string, unknown>;
  const taskId = id || `task_${Date.now()}_${Math.random()}`;
  startTask(taskId);
  state.metrics.request++;
  chrome.storage.local.set({ metrics: state.metrics });
  logRequest(
    id || "",
    msg.type || "TRPC",
    url as string,
    body as Record<string, unknown>,
  );
  try {
    const resp = await fetch(url as string, {
      method: method as string,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${state.token?.value}`,
      },
      body: body ? JSON.stringify(body) : undefined,
      credentials: "include" as RequestCredentials,
    });
    const data = await resp.json();
    state.metrics.success++;
    sendWebSocketMessage({ id, status: resp.status, data });
    updateLog(id || "", {
      status: resp.ok ? "success" : "failed",
      httpStatus: resp.status,
    });
  } catch (error) {
    const errObj =
      error instanceof Error
        ? { message: error.message, stack: error.stack, name: error.name }
        : error;
    state.metrics.failed++;
    state.metrics.error = (error as Error).message;
    sendWebSocketMessage({ id, error: (error as Error).message });
    updateLog(id || "", { status: "failed", error: errObj });
  } finally {
    endTask(taskId);
  }
}

/** Solve captcha on demand */
async function handleSolveCaptcha(msg: AgentMessage): Promise<void> {
  const captchaAction = (p(msg).action as string) || "default";
  const result = await solveCaptcha(
    msg.id || `captcha_${Date.now()}`,
    captchaAction,
  );
  sendWebSocketMessage(
    result.error
      ? { id: msg.id, type: "solve_captcha", status: 400, error: result.error }
      : {
        id: msg.id,
        type: "solve_captcha",
        status: 200,
        result: { token: result.token },
      },
  );
}

/** Command type → handler routing map */
export const commandHandlers: Record<
  string,
  (msg: AgentMessage) => Promise<void>
> = {
  GENERATE_IMAGE: handleGenerateImage,
  GENERATE_VIDEO: handleGenerateVideo,
  UPSCALE_VIDEO: handleUpscaleVideo,
  GENERATE_AUDIO: handleGenerateAudio,
  UPLOAD_IMAGE: handleUploadImage,
  CHECK_VIDEO_STATUS: handleCheckVideoStatus,
  GET_MEDIA: handleGetMedia,
  CREATE_PROJECT: handleCreateProject,
  api_request: handleApiRequest,
  trpc_request: handleTrpcRequest,
  solve_captcha: handleSolveCaptcha,
};
