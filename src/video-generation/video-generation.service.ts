import { HttpException, HttpStatus, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client } from 'magic-hour';
import { MoviesService } from '../movies/movies.service';

type GenerateOptions = {
  duration?: number;
  quality?: '480p' | '720p' | '1080p';
  model?: string;
};

type ProviderTask = {
  id: string;
  provider: 'magic-hour';
  providerTaskId: string;
  slug: string;
  episode: number;
  scene: number;
  status: string;
  videoUrl?: string;
  error?: string;
  creditsCharged?: number;
  createdAt: string;
};

@Injectable()
export class VideoGenerationService {
  private readonly tasks = new Map<string, ProviderTask>();

  constructor(
    private readonly config: ConfigService,
    private readonly movies: MoviesService,
  ) {}

  async generateScene(slug: string, episodeNumber: number, sceneNumber: number, options: GenerateOptions = {}) {
    const scene = await this.getScene(slug, episodeNumber, sceneNumber);
    const prompt = this.buildPrompt(scene.movie, sceneNumber, scene.data);
    const duration = this.clampDuration(options.duration);
    const resolution = options.quality ?? this.config.get('VIDEO_DEFAULT_QUALITY', '480p');
    const model = options.model ?? this.config.get('VIDEO_DEFAULT_MODEL', 'ltx-2.5');
    const client = this.createClient();

    let created: any;
    try {
      created = await client.v1.textToVideo.create({
        name: scene.movie.title + ' - Episode ' + episodeNumber + ' Scene ' + sceneNumber,
        endSeconds: duration,
        style: { prompt },
        aspectRatio: '16:9',
        // Movie scenes need sound. LTX-2.5 supports native generated audio.
        audio: true,
        model: model as any,
        resolution: resolution as any,
      });
    } catch (error: any) {
      const providerStatus = Number(error?.status ?? error?.statusCode ?? error?.response?.status);
      const providerCode = error?.code ?? error?.body?.code ?? error?.data?.code;
      const providerMessage =
        error?.body?.message ??
        error?.data?.message ??
        error?.response?.data?.message ??
        error?.message ??
        'Magic Hour video generation request failed';

      // Magic Hour uses 402 for credit shortages and plan/model restrictions.
      // Preserve that status so the admin UI can show the real billing/entitlement
      // problem instead of disguising it as an application 500.
      if (providerStatus === HttpStatus.PAYMENT_REQUIRED) {
        throw new HttpException(
          {
            message: providerMessage,
            provider: 'magic-hour',
            ...(providerCode ? { code: providerCode } : {}),
          },
          HttpStatus.PAYMENT_REQUIRED,
        );
      }

      throw new InternalServerErrorException(providerMessage);
    }

    if (!created?.id) {
      throw new InternalServerErrorException('Magic Hour did not return a project ID');
    }

    const localId = crypto.randomUUID();
    const task: ProviderTask = {
      id: localId,
      provider: 'magic-hour',
      providerTaskId: created.id,
      slug,
      episode: episodeNumber,
      scene: sceneNumber,
      status: 'queued',
      creditsCharged: created.creditsCharged,
      createdAt: new Date().toISOString(),
    };
    this.tasks.set(localId, task);

    return {
      id: localId,
      provider: task.provider,
      providerTaskId: task.providerTaskId,
      status: task.status,
      creditsCharged: task.creditsCharged,
      movie: slug,
      episode: episodeNumber,
      scene: sceneNumber,
      duration,
      resolution,
      model,
      audio: true,
      prompt,
    };
  }

  async generateEpisode(slug: string, episodeNumber: number, options: GenerateOptions = {}) {
    const { episode } = await this.movies.generationData(slug, episodeNumber);
    const tasks = [];
    for (let i = 0; i < episode.scenes.length; i += 1) {
      tasks.push(await this.generateScene(slug, episodeNumber, i + 1, options));
    }
    return { movie: slug, episode: episode.n, title: episode.title, sceneCount: episode.scenes.length, tasks };
  }

  async getTask(id: string) {
    // Accept either our local task ID or the provider project ID. The latter lets viewers
    // reopen completed renders after an application restart, when the in-memory map is empty.
    const local = this.tasks.get(id) ?? {
      id,
      provider: 'magic-hour' as const,
      providerTaskId: id,
      slug: 'generated-video',
      episode: 1,
      scene: 1,
      status: 'queued',
      createdAt: new Date().toISOString(),
    };

    try {
      const remote: any = await this.createClient().v1.videoProjects.get({ id: local.providerTaskId });
      local.status = remote.status ?? local.status;
      const download = Array.isArray(remote.downloads) ? remote.downloads[0] : undefined;
      if (download?.url) local.videoUrl = download.url;
      if (remote.error?.message) local.error = remote.error.message;
      return { ...local };
    } catch (error: any) {
      const message = error?.message ?? 'Magic Hour project lookup failed';
      throw new InternalServerErrorException(message);
    }
  }

  private createClient() {
    const key = this.config.get<string>('MAGIC_HOUR_API_KEY');
    if (!key) throw new InternalServerErrorException('MAGIC_HOUR_API_KEY is not configured');
    return new Client({ token: key });
  }

  private async getScene(slug: string, episodeNumber: number, sceneNumber: number) {
    const { movie, episode } = await this.movies.generationData(slug, episodeNumber);
    const data = episode.scenes[sceneNumber - 1];
    if (!data) {
      throw new NotFoundException(
        'Movie "' + slug + '" has no scene ' + sceneNumber + ' in episode ' + episodeNumber,
      );
    }
    return { movie, data };
  }

  /**
   * MoviesService returns compiled playback scenes, not the original authoring format:
   * s/t/p/tm/pr/c/cam. Support both formats so imported and legacy records work.
   */
  private buildPrompt(movie: any, sceneNumber: number, scene: any) {
    const placements: string[] = scene.c ?? scene.characters ?? [];
    const characters = placements.map((placement: string) => {
      const id = placement.split(':')[0];
      const cast = movie.cast?.[id];
      if (!cast) return id;
      const appearance = [
        cast.name,
        cast.role ?? 'character',
        cast.model ? 'model ' + cast.model : '',
        cast.coat ? 'wearing ' + cast.coat + ' outerwear' : '',
        cast.hair ? 'hair ' + cast.hair : '',
      ].filter(Boolean).join(', ');
      return appearance;
    }).join('; ');

    const speakerId = scene.s ?? scene.speaker ?? 'N';
    const line = scene.t ?? scene.text ?? scene.action ?? scene.description;
    if (typeof line !== 'string' || !line.trim()) {
      throw new InternalServerErrorException(
        'Scene ' + sceneNumber + ' has no story text. Check the imported movie scene.',
      );
    }

    const isNarrator = speakerId === 'N' || speakerId === 'narrator';
    const speaker = isNarrator ? undefined : movie.cast?.[speakerId];
    const speakerName = speaker?.name ?? (isNarrator ? 'Narrator' : String(speakerId));
    const speech = isNarrator
      ? 'Narration voiceover, spoken clearly and naturally by one narrator: "' + line + '". Keep the narrator off-screen; do not make an on-screen character speak this line.'
      : 'Spoken character dialogue, delivered verbatim by ' + speakerName + ': "' + line + '". Show ' + speakerName + ' visibly speaking with mouth movement synchronized to the words. Other characters must not speak this line.';

    const props = (scene.pr ?? scene.props ?? []).join(', ');
    const fx = (scene.fx ?? []).join(', ');
    const location = scene.p ?? scene.place ?? 'appropriate cinematic location';
    const time = scene.tm ?? scene.time ?? 'appropriate time of day';
    const camera = scene.cam ?? scene.camera ?? 'cinematic medium shot with natural camera movement';

    return [
      'Create a polished cinematic 3D animated-film shot for a continuous story movie.',
      'Human characters with expressive faces, natural anatomy, believable hands, readable facial expressions and natural body movement.',
      'Use synchronized spoken audio: include the specified narration or dialogue, plus fitting environmental sound effects and subtle cinematic ambience. Do not make this a silent clip.',
      'Do not use robots, flat SVG figures, stick figures, game HUDs, text overlays, subtitles, logos, or a static slideshow.',
      'Movie: ' + movie.title + '. Scene ' + sceneNumber + '.',
      'Location: ' + location + '.',
      'Time: ' + time + '.',
      characters ? 'Characters on screen: ' + characters + '.' : '',
      speaker ? 'The speaking character is ' + speakerName + '.' : '',
      props ? 'Important physical objects: ' + props + '.' : '',
      fx ? 'Atmosphere and effects: ' + fx + '.' : '',
      'Camera: ' + camera + '.',
      'Visual story beat: interpret the following story line as visible action, not as on-screen text: ' + line,
      speech,
      'Keep character appearance, clothing, proportions, environment, lighting and color language consistent with the rest of the movie.',
      'One clear continuous shot with one primary action; realistic depth, cinematic lighting, expressive performance and natural motion.',
    ].filter(Boolean).join(' ');
  }

  private clampDuration(value?: number) {
    // LTX 2.5 supports 1–60 second clips. Keep the default test short to conserve credits.
    const fallback = Number(this.config.get('VIDEO_DEFAULT_DURATION', 5));
    return Math.min(60, Math.max(1, Math.round(value ?? fallback)));
  }
}
