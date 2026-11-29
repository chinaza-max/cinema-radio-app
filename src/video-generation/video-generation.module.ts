import { Module } from '@nestjs/common';
import { MoviesModule } from '../movies/movies.module';
import { VideoGenerationController } from './video-generation.controller';
import { VideoGenerationService } from './video-generation.service';

@Module({
  imports: [MoviesModule],
  controllers: [VideoGenerationController],
  providers: [VideoGenerationService],
})
export class VideoGenerationModule {}
