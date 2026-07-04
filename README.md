# Flowkit API

Flowkit API is a backend server built with [ElysiaJS](https://elysiajs.com/) and [Bun](https://bun.sh/) that orchestrates video generation and related workflows. It exposes both an HTTP API and an [MCP (Model Context Protocol)](https://modelcontextprotocol.io/) interface, enabling AI agents and external clients to seamlessly generate content.

## 🚀 Getting Started

### Prerequisites
- [Bun](https://bun.sh/) (latest version)

### Installation & Running

1. Install dependencies:
   ```bash
   bun install
   ```

2. Start the development server:
   ```bash
   bun run dev
   ```

3. Build for production:
   ```bash
   bun run build
   ```

## 🔌 MCP Integration

The server provides an MCP transport over standard I/O (stdio). Once running, AI agents can discover and use the `generate_video` tool natively. The tool uses a full JSON schema matching the internal `VideosModel.generate` definition, meaning no nested `payload` wrappers are required.

## 🎬 Video Generation via REST API

**Endpoint**: `POST /videos/generate`  
**Content-Type**: `application/json`

You can generate videos in multiple modes by passing the corresponding `mode` inside the request body. Below are detailed examples for each supported mode.

### 1. `REFERENCE_TO_VIDEO` (Common for Character-driven Series)
This mode generates videos featuring consistent AI characters with lip-sync and dialogue. It uses an image or character prompt as a visual reference and then animates it.

```json
{
  "title": "Chuyện Gia Đình Nhà Chuột",
  "description": "Câu chuyện hài hước về chú Chuột 5 tuổi",
  "hashtags": ["#giadinh", "#haihuoc"],
  "keyword": "hoạt hình, gia đình, nhà chuột",
  "ratio": "PORTRAIT",
  "type": "SERIES",
  "seriesName": "CHUYENGIADINH",
  "mode": "REFERENCE_TO_VIDEO",
  "model": "LITE_LOW_PRIORITY",
  "imageModel": "NANO_BANANA_2",
  "resolution": "VIDEO_RESOLUTION_1080P",
  "tts": false,
  "assets": [
    {
      "name": "CHUOT",
      "type": "CHARACTER",
      "description": "1 boy, 5yo, skinny chaos goblin, chubby cheeks, big eyes",
      "narrator": "Alnilam",
      "prompt": {
        "STYLE": "Studio Ghibli cinematic style",
        "PORTRAIT_DIRECTIVE": "Head and shoulders shot, clean solid background"
      }
    }
  ],
  "scenes": [
    {
      "assets": [{ "name": "CHUOT", "type": "CHARACTER" }],
      "prompt": {
        "ENVIRONMENT": "messy living room",
        "ACTION": ["mouth wide open talking, active dynamic facial expression"],
        "CAMERA": "Close up",
        "LIGHTING": "Bright daylight"
      },
      "dialogs": [
        {
          "start": 0,
          "end": 8,
          "speaker": "CHUOT",
          "emotion": "happy",
          "text": "Xin chào các bạn, hôm nay mình lại bày trò đây!"
        }
      ],
      "subtitle": true
    }
  ]
}
```

### 2. `TEXT_TO_VIDEO`
Directly converts a text prompt into a short video clip without requiring character pre-generation.

```json
{
  "title": "Cinematic Forest",
  "ratio": "LANDSCAPE",
  "type": "STANDALONE",
  "mode": "TEXT_TO_VIDEO",
  "model": "FAST",
  "resolution": "VIDEO_RESOLUTION_1080P",
  "scenes": [
    {
      "prompt": {
        "SCENE_DESCRIPTION": "A breathtaking cinematic shot of a misty pine forest at sunrise. Volumetric lighting breaking through the trees.",
        "CAMERA": "Slow drone panning over the canopy"
      }
    }
  ]
}
```

### 3. `IMAGE_TO_VIDEO`
Animates a static image. You provide an existing asset URL (e.g. from an uploaded file) and prompt to drive the motion.

```json
{
  "title": "Animate My Painting",
  "ratio": "PORTRAIT",
  "type": "STANDALONE",
  "mode": "IMAGE_TO_VIDEO",
  "model": "LITE_LOW_PRIORITY",
  "assets": [
    {
      "name": "MY_PAINTING",
      "type": "FILE",
      "url": "https://example.com/uploads/painting.jpg"
    }
  ],
  "scenes": [
    {
      "assets": [{ "name": "MY_PAINTING", "type": "FILE" }],
      "prompt": {
        "MOTION": "Subtle wind blowing, water rippling gently, leaves falling"
      }
    }
  ]
}
```

### 4. `SLIDESHOW`
Generates a sequence of static images and transitions them sequentially like a slideshow, optionally synced to a voiceover or background music.

```json
{
  "title": "Travel Memories",
  "ratio": "PORTRAIT",
  "type": "STANDALONE",
  "mode": "SLIDESHOW",
  "scenes": [
    {
      "prompt": { "DESCRIPTION": "A beautiful sunset in Santorini, Greece" },
      "audio": "calm_acoustic_music"
    },
    {
      "prompt": { "DESCRIPTION": "A bustling street market in Tokyo at night, neon lights" },
      "audio": "city_sounds"
    }
  ]
}
```

## 🗂 Enums & Configurations

Flowkit supports specific sets of parameters for video configuration:

- **VideoMode**: `TEXT_TO_VIDEO`, `IMAGE_TO_VIDEO`, `SLIDESHOW`, `REFERENCE_TO_VIDEO`
- **VideoType**: `SERIES`, `STANDALONE`
- **AspectRatio**: `PORTRAIT`, `LANDSCAPE`
- **VideoResolution**: `VIDEO_RESOLUTION_4K`, `VIDEO_RESOLUTION_1080P`
- **VideoModel**: `LITE_LOW_PRIORITY`, `FAST`
- **ImageModel**: `NANO_BANANA_2`, `NANO_BANANA_PRO`
- **MediaType**: `CHARACTER`, `FRAME`, `SCENE`, `COVER`, `FILE`
