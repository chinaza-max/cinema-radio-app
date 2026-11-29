import { BadRequestException, Body, Controller, Get, Param, Post } from '@nestjs/common';
import { VideoGenerationService } from './video-generation.service';

type GenerateSceneBody = {
  episode?: number;
  scene?: number;
  duration?: number;
  quality?: '480p' | '720p' | '1080p';
  model?: string;
};

@Controller('api/video')
export class VideoGenerationController {
  constructor(private readonly video: VideoGenerationService) {}

  @Post('movies/:slug/scenes')
  async generateScene(@Param('slug') slug: string, @Body() body: GenerateSceneBody) {
    const episode = body.episode ?? 1;
    const scene = body.scene ?? 1;
    if (!Number.isInteger(episode) || episode < 1) throw new BadRequestException('episode must be a positive integer');
    if (!Number.isInteger(scene) || scene < 1) throw new BadRequestException('scene must be a positive integer');
    return this.video.generateScene(slug, episode, scene, body);
  }

  @Post('movies/:slug/episodes/:episode')
  async generateEpisode(
    @Param('slug') slug: string,
    @Param('episode') episodeValue: string,
    @Body() body: Omit<GenerateSceneBody, 'episode' | 'scene'>,
  ) {
    const episode = Number(episodeValue);
    if (!Number.isInteger(episode) || episode < 1) throw new BadRequestException('episode must be a positive integer');
    return this.video.generateEpisode(slug, episode, body);
  }

  @Get('tasks/:taskId')
  task(@Param('taskId') taskId: string) {
    return this.video.getTask(taskId);
  }
}
