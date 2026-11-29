# AI video generation

Cinebox turns individual movie scenes into AI-generated video clips using the Magic Hour Text-to-Video API.

## Provider and configuration

The integration uses the official `magic-hour` Node.js SDK. Create an API key at https://magichour.ai/developer and put it in your local `.env` file:

```env
MAGIC_HOUR_API_KEY=your_key_here
VIDEO_DEFAULT_MODEL=ltx-2.5
VIDEO_DEFAULT_DURATION=5
VIDEO_DEFAULT_QUALITY=480p
```

Never commit `.env` or share the API key. Generation consumes account credits; the API returns `creditsCharged` for each created project when provided.

## Audio and dialogue

Movie generation always requests audio (`audio: true`). The prompt distinguishes narrator scenes from character dialogue using the compiled playback fields: `s` (speaker) and `t` (spoken line). Character scenes ask for visible speech and synchronized mouth movement; narrator scenes ask for off-screen narration.

Native model-generated audio is not a guarantee of exact word-for-word speech or perfect lip synchronization. For dialogue that must be exact, the next production step is to generate a separate voice track from the scene script and use a supported audio-input/lip-sync workflow. Review every generated clip before approving it.

## Generate one test scene

Start the app, then submit one scene only:

```bash
curl -X POST http://localhost:3000/api/video/movies/the-last-delivery/scenes \
  -H "Content-Type: application/json" \
  -d '{"episode":1,"scene":1,"duration":5,"quality":"480p","model":"ltx-2.5"}'
```

The response includes a local task ID and the Magic Hour project ID. Generation is asynchronous.

Poll the local task:

```bash
curl http://localhost:3000/api/video/tasks/LOCAL_TASK_ID
```

When the provider finishes, the response includes `videoUrl` (when supplied by the provider). Copy the exact URL from the JSON response; signed download URLs must not be modified or have query parameters appended.

## Watermarks

Watermark-free export is controlled by Magic Hour account entitlement and the specific generation route, not by a prompt flag in this application. Check Magic Hour **My Plan** and the completed project's **Download** menu for a clean/original export. Magic Hour says paid subscriptions and credit-pack purchases include watermark-free exports, but availability can vary by workflow and retained output. Do not generate the same clip again just to test watermark removal.

## Generate an episode

`POST /api/video/movies/the-last-delivery/episodes/1` starts a separate billable generation for every scene in that episode. Do not use this for the first test; generate one scene first and inspect the result.

## Important limitations

- Task records currently live in process memory and are lost when the server restarts.
- Each scene is a separate generated clip. This endpoint does not stitch clips into a finished episode.
- Character descriptions are derived from the movie cast, but visual identity is not yet locked across scenes with reference images.
- Use a single scene for the first test to avoid unexpectedly consuming credits.
