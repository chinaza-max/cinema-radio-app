import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { GenresService } from '../genres/genres.service';
import { SCHEMA_VERSION, validateMovie } from './movie-format';
import { compileScenes, minutesFor } from './scene-compiler';
import { vocabFor } from './vocab';
import type { CastMemberInput } from './movie-format';
import { Movie } from './movie.schema';
import { compileMovie, PlaybackCover } from './scene-compiler';

export interface GenreLabel {
  slug: string;
  name: string;
}

/** The light version of a movie used on the home page. No scenes, no full cast. */
export interface MovieSummary {
  slug: string;
  title: string;
  genre: GenreLabel;
  episodeCount: number;
  totalMinutes: number;
  cover: PlaybackCover;
  coverCast: Record<string, CastMemberInput>;
  /** 'cinema' movies are drawn in 3D and show `poster` (an image) instead of the SVG cover. */
  style: 'classic' | 'cinema';
  poster: string;
}

export interface Catalog {
  featured: (MovieSummary & { synopsis: string; credit: string }) | null;
  genres: (GenreLabel & { movies: MovieSummary[] })[];
}

/** The catalog plus its JSON text, built once and reused until a movie changes. */
export interface CatalogSnapshot {
  catalog: Catalog;
  json: string;
}

/** Fields read for the home page. Leaves out `cast` and `episodes` (and so every scene). */
const CATALOG_FIELDS = {
  slug: 1,
  title: 1,
  synopsis: 1,
  credit: 1,
  genre: 1,
  featured: 1,
  episodeCount: 1,
  totalMinutes: 1,
  cover: 1,
  coverCast: 1,
  style: 1,
  poster: 1,
  updatedAt: 1,
};

const MAX_CACHED_JSON = 500;

@Injectable()
export class MoviesService {
  private snapshotPromise?: Promise<CatalogSnapshot>;
  private readonly jsonCache = new Map<string, string>();

  constructor(
    @InjectModel(Movie.name) private readonly movies: Model<Movie>,
    private readonly genres: GenresService,
  ) {}

  // ---------------------------------------------------------------- write side

  /** Validate, compile and save a movie file. Same slug = replace. Throws 400 with a list of issues if invalid. */
  async importMovie(raw: unknown) {
    const parsed = validateMovie(raw);
    if (!parsed.ok) {
      throw new BadRequestException({ message: 'Movie file is invalid', issues: parsed.issues });
    }
    const input = parsed.data;
    const compiled = compileMovie(input);
    const genre = await this.genres.ensure(input.genre);

    // One atomic write replaces the whole movie, episodes included. `returnDocument: 'before'` gives
    // the previous document (null on first import), which tells us whether this was a replacement.
    const previous = await this.movies
      .findOneAndUpdate(
        { slug: input.slug },
        {
          $set: {
            title: input.title,
            synopsis: input.synopsis,
            credit: input.credit,
            genre: { slug: genre.slug, name: genre.name },
            featured: input.featured ?? false,
            published: input.published ?? true,
            style: input.style ?? 'classic',
            poster: input.poster ?? '',
            cover: compiled.cover,
            coverCast: compiled.coverCast,
            cast: input.cast,
            episodeCount: compiled.episodes.length,
            totalMinutes: compiled.totalMinutes,
            schemaVersion: SCHEMA_VERSION,
            episodes: compiled.episodes,
          },
        },
        { upsert: true, returnDocument: 'before', projection: { _id: 1 } },
      )
      .lean();

    this.invalidate();
    return {
      slug: input.slug,
      title: input.title,
      genre: genre.name,
      episodes: compiled.episodes.length,
      scenes: compiled.episodes.reduce((n, e) => n + e.sceneCount, 0),
      minutes: compiled.totalMinutes,
      published: input.published ?? true,
      replaced: previous !== null,
    };
  }

  /** Create a minimal classic-style draft directly from the admin studio form. */
  async createFromStudio(body: { title?: string; slug?: string; synopsis?: string; genre?: string; credit?: string; episodeTitle?: string; story?: string }) {
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const slug = typeof body?.slug === 'string' ? body.slug.trim() : '';
    const synopsis = typeof body?.synopsis === 'string' ? body.synopsis.trim() : '';
    const genre = typeof body?.genre === 'string' ? body.genre.trim() : '';
    const credit = typeof body?.credit === 'string' ? body.credit.trim() : '';
    const episodeTitle = typeof body?.episodeTitle === 'string' ? body.episodeTitle.trim() : '';
    const story = typeof body?.story === 'string' ? body.story.trim() : '';
    if (!title || !slug || !synopsis || !genre || !credit || !episodeTitle || !story) throw new BadRequestException('Complete all movie and first episode fields.');
    if (story.length > 12000) throw new BadRequestException('Episode story must be 12,000 characters or fewer.');
    if (await this.hasSlug(slug)) throw new BadRequestException('A movie with this slug already exists. Choose another slug.');
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 60) throw new BadRequestException('Slug must use lowercase letters, numbers and hyphens.');
    const paragraphs = story.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
    const lines = paragraphs.length > 1 ? paragraphs : story.split(/\n+/).map((part) => part.trim()).filter(Boolean);
    if (!lines.length || lines.length > 60) throw new BadRequestException('Use between 1 and 60 scene paragraphs.');
    const v = vocabFor('classic');
    const raw = { schemaVersion: SCHEMA_VERSION, slug, title, synopsis, credit, genre, style: 'classic', published: false, featured: false,
      cover: { place: v.places[0], time: v.times[0], props: [], fx: [], characters: [], camera: v.cameras[0] },
      cast: { lead: { name: 'Narrator', role: 'Narrator', coat: '#52647a' } },
      episodes: [{ title: episodeTitle, scenes: lines.map((text, index) => ({ speaker: 'narrator', text, ...(index === 0 ? { place: v.places[0], time: v.times[0] } : {}) })) }] };
    return this.importMovie(raw);
  }
  /** Read draft or published episode content for the video-generation worker. */
  async generationData(slug: string, n: number) {
    const movie = await this.movies.findOne({ slug }, { title: 1, cast: 1, episodes: { $slice: [Math.max(0, n - 1), 1] } }).lean();
    if (!movie) throw new NotFoundException(`No movie with slug "${slug}"`);
    const episode = movie.episodes?.[0];
    if (!episode || episode.position !== n - 1) throw new NotFoundException(`Movie "${slug}" has no episode ${n}`);
    return { movie: { title: movie.title, cast: movie.cast }, episode: { n, title: episode.title, scenes: episode.scenes } };
  }

  /** Full movie workspace data for the authenticated studio, including episode scene text. */
  async adminMovie(slug: string) {
    const movie = await this.movies.findOne({ slug }).lean();
    if (!movie) throw new NotFoundException(`No movie with slug "${slug}"`);
    return {
      slug: movie.slug, title: movie.title, synopsis: movie.synopsis, published: movie.published,
      style: movie.style ?? 'classic', episodeCount: movie.episodeCount, totalMinutes: movie.totalMinutes,
      episodes: [...movie.episodes].sort((a, b) => a.position - b.position).map((ep, index) => ({
        n: index + 1, title: ep.title, sceneCount: ep.sceneCount, minutes: ep.minutes,
        scenes: ep.scenes.map((scene) => ({ text: scene.t, speaker: scene.s })),
      })),
    };
  }

  /** Create an episode from a plain-text script. Separate scenes with blank lines. */
  async createEpisode(slug: string, body: { title?: string; story?: string }) {
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const story = typeof body?.story === 'string' ? body.story.trim() : '';
    if (!title || title.length > 80) throw new BadRequestException('Episode title is required (maximum 80 characters).');
    if (!story || story.length > 12000) throw new BadRequestException('Episode story is required (maximum 12,000 characters).');
    const paragraphs = story.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
    const lines = paragraphs.length > 1 ? paragraphs : story.split(/\n+/).map((part) => part.trim()).filter(Boolean);
    if (!lines.length || lines.length > 60) throw new BadRequestException('Use between 1 and 60 scene paragraphs.');
    const movie = await this.movies.findOne({ slug });
    if (!movie) throw new NotFoundException(`No movie with slug "${slug}"`);
    if (movie.episodeCount >= 12) throw new BadRequestException('A movie can have at most 12 episodes.');
    const style = movie.style ?? 'classic';
    const vocab = vocabFor(style);
    const scenes = compileScenes(lines.map((text, index) => ({
      speaker: 'narrator', text,
      ...(index === 0 ? { place: vocab.places[0], time: vocab.times[0] } : {}),
    })), style);
    const minutes = minutesFor(scenes);
    const position = movie.episodeCount;
    await this.movies.updateOne({ slug }, {
      $push: { episodes: { position, title, scenes, sceneCount: scenes.length, minutes } },
      $inc: { episodeCount: 1, totalMinutes: minutes },
    });
    this.invalidate();
    return { slug, episode: position + 1, title, scenes: scenes.length, minutes };
  }

  async deleteBySlug(slug: string) {
    const res = await this.movies.deleteOne({ slug });
    if (res.deletedCount === 0) throw new NotFoundException(`No movie with slug "${slug}"`);
    this.invalidate();
    return { slug, deleted: true };
  }

  async setPublished(slug: string, published: boolean) {
    const res = await this.movies.updateOne({ slug }, { $set: { published } });
    if (res.matchedCount === 0) throw new NotFoundException(`No movie with slug "${slug}"`);
    this.invalidate();
    return { slug, published };
  }

  async hasSlug(slug: unknown): Promise<boolean> {
    return typeof slug === 'string' && (await this.movies.exists({ slug })) !== null;
  }

  countAll(): Promise<number> {
    return this.movies.countDocuments();
  }

  // ----------------------------------------------------------------- read side

  /** Everything including drafts. For the admin API only. */
  async adminList() {
    const rows = await this.movies
      .find({}, { slug: 1, title: 1, genre: 1, published: 1, featured: 1, episodeCount: 1, totalMinutes: 1, updatedAt: 1, _id: 0 })
      .sort({ updatedAt: -1 })
      .lean();
    return rows.map((m) => ({
      slug: m.slug,
      title: m.title,
      genre: m.genre.name,
      published: m.published,
      featured: m.featured,
      episodes: m.episodeCount,
      minutes: m.totalMinutes,
      updatedAt: m.updatedAt,
    }));
  }

  getSnapshot(): Promise<CatalogSnapshot> {
    this.snapshotPromise ??= this.buildSnapshot().catch((err) => {
      this.snapshotPromise = undefined; // do not cache failures
      throw err;
    });
    return this.snapshotPromise;
  }

  /** Movie page data: cast, cover and an episode list WITHOUT scenes. Returned as a ready-made JSON string. */
  movieJson(slug: string): Promise<string> {
    return this.cached(`movie:${slug}`, async () => {
      // Exclusion projection on a nested array field: every episode comes back without its scenes.
      const movie = await this.movies.findOne({ slug, published: true }, { 'episodes.scenes': 0 }).lean();
      if (!movie) throw new NotFoundException(`No movie with slug "${slug}"`);
      return {
        slug: movie.slug,
        title: movie.title,
        synopsis: movie.synopsis,
        credit: movie.credit,
        genre: { slug: movie.genre.slug, name: movie.genre.name },
        totalMinutes: movie.totalMinutes,
        style: movie.style ?? 'classic',
        poster: movie.poster ?? '',
        cover: movie.cover,
        cast: movie.cast,
        episodes: [...movie.episodes]
          .sort((a, b) => a.position - b.position)
          .map((e) => ({ n: e.position + 1, title: e.title, sceneCount: e.sceneCount, minutes: e.minutes })),
      };
    });
  }

  /** One episode with all its scenes. `n` is 1-based. */
  episodeJson(slug: string, n: number): Promise<string> {
    return this.cached(`episode:${slug}:${n}`, async () => {
      // $slice returns just the one embedded episode, so the other episodes' scenes never leave the database.
      const movie = await this.movies
        .findOne({ slug, published: true }, { episodes: { $slice: [Math.max(0, n - 1), 1] } })
        .lean();
      if (!movie) throw new NotFoundException(`No movie with slug "${slug}"`);
      const ep = movie.episodes?.[0];
      if (!ep || ep.position !== n - 1) throw new NotFoundException(`Movie "${slug}" has no episode ${n}`);
      return { n, title: ep.title, scenes: ep.scenes };
    });
  }

  // ------------------------------------------------------------------- helpers

  private invalidate() {
    this.snapshotPromise = undefined;
    this.jsonCache.clear();
  }

  private async cached(key: string, load: () => Promise<unknown>): Promise<string> {
    const hit = this.jsonCache.get(key);
    if (hit) return hit;
    const json = JSON.stringify(await load());
    if (this.jsonCache.size >= MAX_CACHED_JSON) this.jsonCache.clear();
    this.jsonCache.set(key, json);
    return json;
  }

  private async buildSnapshot(): Promise<CatalogSnapshot> {
    const [genreRows, rows] = await Promise.all([
      this.genres.list(),
      this.movies.find({ published: true }, CATALOG_FIELDS).sort({ updatedAt: -1, _id: -1 }).lean(),
    ]);

    const summarize = (m: (typeof rows)[number]): MovieSummary => ({
      slug: m.slug,
      title: m.title,
      genre: { slug: m.genre.slug, name: m.genre.name },
      episodeCount: m.episodeCount,
      totalMinutes: m.totalMinutes,
      cover: m.cover,
      coverCast: m.coverCast ?? {},
      style: m.style ?? 'classic',
      poster: m.poster ?? '',
    });

    const bySlug = new Map<string, MovieSummary[]>();
    for (const m of rows) {
      const list = bySlug.get(m.genre.slug) ?? [];
      list.push(summarize(m));
      bySlug.set(m.genre.slug, list);
    }

    // Genre order comes from the genres collection (sortOrder, then name). Genres with no published movie are skipped.
    const genres = genreRows
      .filter((g) => bySlug.has(g.slug))
      .map((g) => ({ slug: g.slug, name: g.name, movies: bySlug.get(g.slug)! }));

    const hero = rows.find((m) => m.featured) ?? rows[0];
    const catalog: Catalog = {
      featured: hero ? { ...summarize(hero), synopsis: hero.synopsis, credit: hero.credit } : null,
      genres,
    };
    return { catalog, json: JSON.stringify(catalog) };
  }
}
