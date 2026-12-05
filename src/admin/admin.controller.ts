import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { MoviesService } from '../movies/movies.service';
import { ApiKeyGuard } from './api-key.guard';

/**
 * Operator API. Every route needs the `x-api-key` header.
 *
 *   POST   /api/admin/movies               body = a movie file (authoring format). Creates or replaces by slug.
 *   GET    /api/admin/movies               all movies, including drafts
 *   PATCH  /api/admin/movies/:slug/publish body = { "published": true | false }
 *   DELETE /api/admin/movies/:slug
 */
@Controller('api/admin/movies')
@UseGuards(ApiKeyGuard)
export class AdminController {
  constructor(private readonly movies: MoviesService) {}

  @Post()
  @HttpCode(201)
  importMovie(@Body() body: unknown) {
    // The studio form is not a movie-file import. Route any payload carrying either
    // studio-specific field through the studio compiler, which returns clear field
    // validation errors instead of the movie-file schema errors.
    if (body && typeof body === 'object' && ('episodeTitle' in body || 'story' in body)) {
      return this.movies.createFromStudio(body as { title?: string; slug?: string; synopsis?: string; genre?: string; credit?: string; episodeTitle?: string; story?: string });
    }
    return this.movies.importMovie(body);
  }

  @Post('create')
  @HttpCode(201)
  createFromStudio(@Body() body: { title?: string; slug?: string; synopsis?: string; genre?: string; credit?: string; episodeTitle?: string; story?: string }) {
    return this.movies.createFromStudio(body);
  }

  @Get()
  list() {
    return this.movies.adminList();
  }

  @Get(':slug')
  getMovie(@Param('slug') slug: string) {
    return this.movies.adminMovie(slug);
  }

  @Post(':slug/episodes')
  createEpisode(@Param('slug') slug: string, @Body() body: { title?: string; story?: string }) {
    return this.movies.createEpisode(slug, body);
  }

  @Patch(':slug/publish')
  publish(@Param('slug') slug: string, @Body() body: { published?: boolean }) {
    return this.movies.setPublished(slug, body?.published !== false);
  }

  @Delete(':slug')
  remove(@Param('slug') slug: string) {
    return this.movies.deleteBySlug(slug);
  }
}
