import { VideoGenerationService } from './video-generation.service';

describe('VideoGenerationService', () => {
  it('clamps duration to provider limits', () => {
    const service = new VideoGenerationService({ get: () => '6' } as any, {} as any);
    expect((service as any).clampDuration(1)).toBe(2);
    expect((service as any).clampDuration(60)).toBe(30);
    expect((service as any).clampDuration(8)).toBe(8);
  });

  it('builds a visual prompt from a movie scene', () => {
    const service = new VideoGenerationService({ get: () => '6' } as any, {} as any);
    const prompt = (service as any).buildPrompt(
      { title: 'The Last Delivery', cast: { sam: { name: 'Sam', role: 'delivery rider' } } },
      1,
      {
        place: 'street',
        time: 'night',
        characters: ['sam:140:run'],
        props: ['bike'],
        text: 'Sam races through the rain on his motorcycle.',
      },
    );
    expect(prompt).toContain('The Last Delivery');
    expect(prompt).toContain('Sam');
    expect(prompt).toContain('bike');
    expect(prompt).toContain('Show the action visually');
  });
});
