// Describes the studio to the chat app: five tools for the model, one for the preview screen only.
import { readFileSync } from 'node:fs';
import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import * as z from 'zod/v4';
import { Brief, Changes, PostError, PostView, type Studio } from './posts.ts';

const VIEW = 'ui://post-studio/preview.html';
const lib = readFileSync(new URL('../node_modules/@modelcontextprotocol/ext-apps/dist/src/app-with-deps.js', import.meta.url), 'utf8');
const page = readFileSync(new URL('./view.html', import.meta.url), 'utf8');

/** One self-contained file: chat apps block outside scripts, so the library is placed inside the page. */
export function viewHtml(local?: { id: string; key: string }): string {
  const name = /([\w$]+) as App[,}]/.exec(lib)?.[1];
  const end = lib.lastIndexOf('export{');
  if (!name || end < 0) throw new Error('The MCP Apps library changed its layout.');
  const script = `(()=>{${lib.slice(0, end)};globalThis.McpApp=${name}})()`.replaceAll('</script', '<\\/script');
  const start = JSON.stringify(local ?? null).replaceAll('<', '\\u003c');
  return page.replace('/*LIBRARY*/', () => (local ? '' : script)).replace('/*LOCAL*/null', () => start);
}

const Answer = PostView.extend({ next: z.string().describe('What to do now'), previewUrl: z.string().describe('Give this link to the person if the preview is not visible in the chat') });
type Post = Awaited<ReturnType<Studio['get']>>;
export const forScreen = (post: Post) => ({ post: post.view, image: post.image, key: post.key });

const NEXT: Record<PostView['status'], string> = {
  making: 'It is being made now, about 5 seconds. Call get_post to see when it is ready.',
  failed: 'It failed. Tell the person why. Call retry_post, or edit_post if the text is the problem.',
  ready: 'It is ready. Ask the person to look at the preview. Nothing is scheduled.',
  waiting_for_approval: 'The time is only suggested. Ask the person to press "Approve and schedule" on the preview. You cannot approve it.',
  scheduled: 'The person approved it. This is a demo, so nothing will really be published.',
};

export function buildServer(studio: Studio, origin: string): McpServer {
  const server = new McpServer({ name: 'post-studio-demo', title: 'Post Studio (demo)', version: '0.1.0' }, {
    instructions: 'Makes one social media post at a time. Write the headline and caption yourself from what the person asked, using only facts they gave you. Never say a post is scheduled unless its status is "scheduled".',
  });
  const link = (post: Post) => `${origin}/posts/${post.view.id}`;
  // Some chat apps show the model only the structured part, so the next step and the link are in both.
  const answer = (post: Post): CallToolResult => ({
    content: [{ type: 'text', text: `Post ${post.view.id}, version ${post.view.version}: ${post.view.status}.${post.view.problem ? ` ${post.view.problem}` : ''} ${NEXT[post.view.status]} Preview for the person: ${link(post)}` }],
    structuredContent: JSON.parse(JSON.stringify({ ...post.view, next: NEXT[post.view.status], previewUrl: link(post) })),
    _meta: { 'post-studio/screen': forScreen(post) }, // for the preview screen, not for the model
  });
  const guard = async (work: () => Post | Promise<Post>): Promise<CallToolResult> => {
    try { return answer(await work()); } catch (e) {
      if (e instanceof PostError) return { isError: true, content: [{ type: 'text', text: e.message }] };
      console.error(e);
      return { isError: true, content: [{ type: 'text', text: 'Something went wrong in Post Studio. Please try again.' }] };
    }
  };
  const id = z.object({ id: z.string().max(40).describe('Post id') });
  const screen = { ui: { resourceUri: VIEW } };
  const quiet = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

  registerAppTool(server, 'create_post', { title: 'Create a post', description: 'Starts making a social media post (image and caption) and shows a live preview. Returns at once while the image is being made.', inputSchema: Brief, outputSchema: Answer, annotations: quiet, _meta: screen }, (brief) => guard(() => studio.create(brief)));
  server.registerTool('get_post', { title: 'Check a post', description: 'Reads a post and its status. Waits for it to finish if it is still being made.', inputSchema: id.extend({ wait: z.boolean().default(true).describe('Wait up to 8 seconds for it to finish') }), outputSchema: Answer, annotations: { readOnlyHint: true, openWorldHint: false }, _meta: { ui: { visibility: ['model', 'app'] } } }, ({ id, wait }) => guard(() => studio.get(id, wait ? 8000 : 0)));
  registerAppTool(server, 'edit_post', { title: 'Change a post', description: 'Changes the text or look and makes a new version. An earlier approval no longer counts.', inputSchema: id.extend(Changes.shape), outputSchema: Answer, annotations: quiet, _meta: screen }, ({ id, ...changes }) => guard(() => studio.edit(id, changes)));
  registerAppTool(server, 'retry_post', { title: 'Try again', description: 'Makes a failed post again with the same text.', inputSchema: id, outputSchema: Answer, annotations: quiet, _meta: screen }, ({ id }) => guard(() => studio.retry(id)));
  registerAppTool(server, 'suggest_time', { title: 'Suggest a time', description: 'Suggests when to post. It does not schedule: the person has to approve on the preview.', inputSchema: id.extend({ when: z.iso.datetime({ offset: true }).describe('Time with offset, for example 2027-01-15T10:00:00+01:00') }), outputSchema: Answer, annotations: quiet, _meta: screen }, ({ id, when }) => guard(() => studio.suggest(id, when)));
  registerAppTool(server, 'approve_post', { title: 'Approve (button on the preview)', description: 'Used by the button on the preview screen. It needs a key that only the preview has, so the model cannot call it.', inputSchema: id.extend({ version: z.number().int(), when: z.string().max(40), key: z.string().max(100) }), outputSchema: Answer, annotations: quiet, _meta: { ui: { resourceUri: VIEW, visibility: ['app'] } } }, ({ id, version, when, key }) => guard(() => studio.approve(id, version, when, key)));

  registerAppResource(server, 'Post preview', VIEW, { description: 'Progress, preview, editing and approval of a post' }, async () => ({
    contents: [{ uri: VIEW, mimeType: RESOURCE_MIME_TYPE, text: viewHtml(), _meta: { ui: { prefersBorder: true } } }],
  }));
  return server;
}
