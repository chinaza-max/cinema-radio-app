# AI video generation

Cinebox can turn a movie scene into an AI-generated video clip.

## Provider

The first adapter uses the Runway Movie API. It creates an asynchronous video task and then polls the provider for the finished MP4 URL.

## Environment

RUNWAY_API_KEY=...
VIDEO_DEFAULT_MODEL=seedance-2.5
VIDEO_DEFAULT_DURATION=6
VIDEO_DEFAULT_QUALITY=720p

## Generate one scene

POST /api/video/movies/the-last-delivery/scenes

{
  "episode": 1,
  "scene": 1,
  "duration": 6,
  "quality": "720p"
}

Then GET /api/video/tasks/:taskId until status is completed. The response contains videoUrl.

## Generate an episode

POST /api/video/movies/the-last-delivery/episodes/1

This creates one provider task per scene and immediately returns the task IDs. Generation is asynchronous and consumes provider credits.

The movie JSON remains the source of truth. Each scene becomes a short cinematic shot rather than a static SVG/Three.js frame.
