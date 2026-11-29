import { Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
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
        audio: false,
        model,
        resolution,
      });
    } catch (error: any) {
      const message = error?.message ?? 'Magic Hour video generation request failed';
      throw new InternalServerErrorException(message);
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
      prompt,
    };
  }

  async generateEpisode(slug: string, episodeNumber: number, options: GenerateOptions = {}) {
    const raw = await this.movies.episodeJson(slug, episodeNumber);
    const episode = JSON.parse(raw) as { n: number; title: string; scenes: unknown[] };
    const tasks = [];
    for (let i = 0; i < episode.scenes.length; i += 1) {
      tasks.push(await this.generateScene(slug, episodeNumber, i + 1, options));
    }
    return { movie: slug, episode: episode.n, title: episode.title, sceneCount: episode.scenes.length, tasks };
  }

  async getTask(id: string) {
    const local = this.tasks.get(id);
    if (!local) throw new NotFoundException('Unknown video task "' + id + '"');

    try {
      const remote: any = await this.createClient().v1.videoProjects.get(local.providerTaskId);
      local.status = remote.status ?? local.status;
      const download = Array.isArray(remote.downloads) ? remote.downloads[0] : undefined;
      if (typeof download === 'string') local.videoUrl = download;
      else if (download?.url) local.videoUrl = download.url;
      else if (download?.downloadUrl) local.videoUrl = download.downloadUrl;
      if (remote.error) local.error = typeof remote.error === 'string' ? remote.error : JSON.stringify(remote.error);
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
    const raw = await this.movies.episodeJson(slug, episodeNumber);
    const episode = JSON.parse(raw) as { scenes: any[] };
    const data = episode.scenes[sceneNumber - 1];
    if (!data) {
      throw new NotFoundException(
        'Movie "' + slug + '" has no scene ' + sceneNumber + ' in episode ' + episodeNumber,
      );
    }
    const movieRaw = await this.movies.movieJson(slug);
    return { movie: JSON.parse(movieRaw), data };
  }

  private buildPrompt(movie: any, sceneNumber: number, scene: any) {
    const characters = (scene.characters ?? []).map((placement: string) => {
      const id = placement.split(':')[0];
      const cast = movie.cast?.[id];
      if (!cast) return id;
      return cast.name + ' (' + (cast.role ?? 'character') + ', human cartoon appearance)';
    }).join('; ');

    const props = (scene.props ?? []).join(', ');
    const fx = (scene.fx ?? []).join(', ');

    return [
      'Create a polished cinematic 3D animated-film shot.',
      'Human cartoon characters, expressive faces, natural human anatomy, believable hands and body movement.',
      'Do not use robots, flat SVG figures, stick figures, game HUDs, text overlays, subtitles, logos, or a static slideshow.',
      'Movie: ' + movie.title + '. Scene ' + sceneNumber + '.',
      'Location: ' + (scene.place ?? 'appropriate cinematic location') + '.',
      'Time: ' + (scene.time ?? 'appropriate time of day') + '.',
      characters ? 'Characters on screen: ' + characters + '.' : '',
      props ? 'Important physical objects: ' + props + '.' : '',
      fx ? 'Atmosphere/effects: ' + fx + '.' : '',
      'Camera: ' + (scene.camera ?? 'cinematic medium shot with natural camera movement') + '.',
      'Action: ' + scene.text,
      'Show the action visually instead of relying on narration.',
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
