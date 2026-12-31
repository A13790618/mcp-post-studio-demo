// The rules live here. Neither the chat model nor the in-chat screen can get around them.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import * as z from 'zod/v4';
import { drawPost, FORMATS, MOTIFS, TONES } from './art.ts';

const line = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\p{Cc}]*$/u, 'Use a single line of plain text.');
export const Brief = z.object({
  business: line(36).describe('Business name, shown on the image'),
  headline: line(60).describe('Short headline drawn on the image, 3 to 8 words'),
  caption: z.string().trim().min(1).max(600).describe('Caption that goes under the image'),
  button: line(16).optional().describe('Optional button label on the image, for example "Book a table"'),
  tone: z.enum(TONES).default('friendly').describe('Colours: friendly is warm, bold is dark with yellow, calm is green'),
  motif: z.enum(MOTIFS).default('star').describe('Illustration that suits the business'),
  format: z.enum(FORMATS).default('square').describe('square is 1080x1080, story is 1080x1920'),
});
export const Changes = z.object({
  headline: line(60).optional(), caption: z.string().trim().min(1).max(600).optional(), button: line(16).optional(),
  tone: z.enum(TONES).optional(), motif: z.enum(MOTIFS).optional(), format: z.enum(FORMATS).optional(),
});
export const PostView = z.object({
  id: z.string(), version: z.number(),
  status: z.enum(['making', 'failed', 'ready', 'waiting_for_approval', 'scheduled']),
  step: z.number().describe('Finished steps out of 3'),
  ...Brief.shape,
  tone: z.enum(TONES), motif: z.enum(MOTIFS), format: z.enum(FORMATS),
  problem: z.string().optional(),
  suggestedFor: z.string().optional().describe('Time suggested in the chat, not approved yet'),
  scheduledFor: z.string().optional().describe('Time the person approved'),
});
export type PostView = z.infer<typeof PostView>;
type Post = { view: PostView; key: string; image?: string | undefined; tries: number; done: Promise<void> };

/** A problem the person can act on. Its message is shown in the chat as it is. */
export class PostError extends Error {}

const DAY = 86_400_000;
export type Options = { stepMs?: number; failOnce?: boolean; now?: () => number; limit?: number };

export class Studio {
  #posts = new Map<string, Post>();
  #o: Required<Options>;
  constructor(o: Options = {}) { this.#o = { stepMs: 1600, failOnce: false, now: Date.now, limit: 200, ...o }; }

  #find(id: string): Post {
    const post = this.#posts.get(id);
    if (!post) throw new PostError('I cannot find that post. The demo forgets posts when it restarts, so please create it again.');
    return post;
  }

  /** Makes the image in the background. A newer version always wins over an older one that is still running. */
  #make(post: Post) {
    const version = post.view.version;
    const current = () => post.view.version === version;
    post.tries++;
    post.image = undefined;
    post.view = { ...post.view, status: 'making', step: 0, problem: undefined, suggestedFor: undefined, scheduledFor: undefined };
    const run = async () => {
      let image = '';
      const steps = [
        () => {},
        () => {
          if (this.#o.failOnce && post.tries === 1) throw new PostError('The image service did not answer. Nothing was lost, you can try again.');
          image = drawPost(post.view);
        },
        () => {},
      ];
      for (const step of steps) {
        await new Promise((r) => setTimeout(r, this.#o.stepMs));
        if (!current()) return;
        step();
        post.view = { ...post.view, step: post.view.step + 1 };
      }
      post.image = image;
      post.view = { ...post.view, status: 'ready' };
    };
    post.done = run().catch((e: unknown) => {
      if (current()) post.view = { ...post.view, status: 'failed', problem: e instanceof Error ? e.message : 'Something went wrong.' };
    });
  }

  create(input: z.input<typeof Brief>): Post {
    const oldest = this.#posts.keys().next().value;
    if (this.#posts.size >= this.#o.limit && oldest) this.#posts.delete(oldest);
    const id = randomBytes(9).toString('base64url');
    const post: Post = { view: { id, version: 1, status: 'making', step: 0, ...Brief.parse(input) }, key: randomBytes(24).toString('base64url'), tries: 0, done: Promise.resolve() };
    this.#posts.set(id, post);
    this.#make(post);
    return post;
  }

  /** Waits a short while for a running post, so that a chat without a screen does not have to ask again and again. */
  async get(id: string, waitMs = 0): Promise<Post> {
    const post = this.#find(id);
    if (waitMs > 0 && post.view.status === 'making') {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([post.done, new Promise((r) => { timer = setTimeout(r, waitMs); })]);
      clearTimeout(timer);
    }
    return post;
  }

  /** Any change makes a new version, so an earlier approval no longer counts. */
  edit(id: string, input: z.input<typeof Changes>): Post {
    const post = this.#find(id);
    const changes = Object.fromEntries(Object.entries(Changes.parse(input)).filter(([, v]) => v !== undefined));
    if (!Object.keys(changes).length) throw new PostError('Tell me what to change: the headline, caption, button, tone, picture or format.');
    post.view = { ...post.view, ...changes, version: post.view.version + 1 };
    this.#make(post);
    return post;
  }

  retry(id: string): Post {
    const post = this.#find(id);
    if (post.view.status !== 'failed') throw new PostError('This post did not fail, so there is nothing to retry.');
    this.#make(post);
    return post;
  }

  #time(when: string): string {
    const t = Date.parse(when);
    if (Number.isNaN(t)) throw new PostError('I could not read that time.');
    if (t < this.#o.now() + 60_000) throw new PostError('That time has already passed. Choose a later one.');
    if (t > this.#o.now() + 90 * DAY) throw new PostError('Choose a time in the next 90 days.');
    return new Date(t).toISOString();
  }

  /** What the chat model may do: suggest a time. This never schedules anything. */
  suggest(id: string, when: string): Post {
    const post = this.#find(id);
    if (post.view.status === 'making') throw new PostError('The post is still being made. Wait until it is ready.');
    if (post.view.status === 'failed') throw new PostError('The post failed, so it cannot be scheduled yet.');
    if (post.view.status === 'scheduled') throw new PostError('The person already approved this post. They can change the time on the preview.');
    post.view = { ...post.view, status: 'waiting_for_approval', suggestedFor: this.#time(when) };
    return post;
  }

  /** What only the person may do. The key goes to the preview screen and is never in the text the model reads. */
  approve(id: string, version: number, when: string, key: string): Post {
    const post = this.#find(id);
    const [a, b] = [Buffer.from(key), Buffer.from(post.key)];
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new PostError('Only the person can approve a post, with the button on the preview.');
    if (post.view.version !== version) throw new PostError('The post changed after you opened this preview. Look at the new version first.');
    if (!['ready', 'waiting_for_approval', 'scheduled'].includes(post.view.status)) throw new PostError('The post is not ready yet.');
    post.view = { ...post.view, status: 'scheduled', suggestedFor: undefined, scheduledFor: this.#time(when) };
    return post;
  }
}
