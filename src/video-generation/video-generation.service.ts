import { Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MoviesService } from '../movies/movies.service';

type GenerateOptions = {
  duration?: number;
  quality?: '480p' | '720p' | '1080p';
  model?: string;
};

type ProviderTask = {
  id: string;
  provider: 'runway';
  providerTaskId: string;
  slug: string;
  episode: number;
  scene: number;
  status: string;
  videoUrl?: string;
  error?: string;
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
    const providerTask = await this.createRunwayTask({
      prompt,
      duration: this.clampDuration(options.duration),
      quality: options.quality ?? this.config.get('VIDEO_DEFAULT_QUALITY', '720p'),
      model: options.model ?? this.config.get('VIDEO_DEFAULT_MODEL', 'seedance-2.5'),
    });

    const localId = crypto.randomUUID();
    const task: ProviderTask = {
      id: localId,
      provider: 'runway',
      providerTaskId: providerTask.task_id,
      slug,
      episode: episodeNumber,
      scene: sceneNumber,
      status: providerTask.status,
      createdAt: new Date().toISOString(),
    };
    this.tasks.set(localId, task);

    return {
      id: localId,
      provider: task.provider,
      providerTaskId: task.providerTaskId,
      status: task.status,
      movie: slug,
      episode: episodeNumber,
      scene: sceneNumber,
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

    const remote = await this.getRunwayTask(local.providerTaskId);
    local.status = remote.status;
    if (remote.video_url) local.videoUrl = remote.video_url;
    if (remote.error) local.error = remote.error;

    return { ...local, videoUrl: local.videoUrl, error: local.error };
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
    const fallback = Number(this.config.get('VIDEO_DEFAULT_DURATION', 6));
    return Math.min(30, Math.max(2, Math.round(value ?? fallback)));
  }

  private async createRunwayTask(input: { prompt: string; duration: number; quality: string; model: string }) {
    const key = this.config.get<string>('RUNWAY_API_KEY');
    if (!key) throw new InternalServerErrorException('RUNWAY_API_KEY is not configured');

    const response = await fetch('https://runway.movie/v1/videos/generations', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: input.model,
        prompt: input.prompt,
        duration: input.duration,
        quality: input.quality,
        aspect_ratio: '16:9',
        generate_audio: true,
        output_format: 'mp4',
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      throw new InternalServerErrorException(data?.error?.message ?? 'Runway video generation failed');
    }
    return data as { task_id: string; status: string };
  }

  private async getRunwayTask(taskId: string) {
    const key = this.config.get<string>('RUNWAY_API_KEY');
    if (!key) throw new InternalServerErrorException('RUNWAY_API_KEY is not configured');

    const response = await fetch('https://runway.movie/v1/tasks/' + encodeURIComponent(taskId), {
      headers: { Authorization: 'Bearer ' + key },
    });
    const data = await response.json();
    if (!response.ok) {
      throw new InternalServerErrorException(data?.error?.message ?? 'Runway task lookup failed');
    }
    return data as { status: string; video_url?: string; error?: string | null };
  }
}
