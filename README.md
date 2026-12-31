# Post Studio: a small MCP app (demo)

Ask for a social media post in a chat. The preview opens inside the chat, shows the progress, lets you edit the text or download the image, and waits for your approval before anything is scheduled.

This is a demo with made-up data. It was not built for a client and nothing is really published. Built with Claude Code.

![Demo: a post is made, edited, given a time and approved inside a test chat](media/demo.gif)

[Download the 34-second video](media/demo.mp4)

In the video the chat messages are scripted. The MCP server, the tool calls and the preview screen are real.

## What it shows

- **Long work:** `create_post` returns at once. The preview follows the three steps on its own.
- **Approval by a person:** the model can suggest a time, but it cannot approve. Approval needs a key that goes only to the preview screen, and the server checks it.
- **Versions:** an edit cancels an earlier approval, and an outdated preview cannot approve a newer version.
- **Clear errors:** a failed post says why and offers "Try again".
- **Chats without a screen:** the answer includes a link to the same preview as a web page.

## Run it (Node 22.18 or newer)

    npm install
    npm start

Then connect Claude Code:

    claude mcp add --transport http post-studio http://127.0.0.1:8795/mcp

To see the preview inside the test chat from the video, keep the server running and start `node --conditions=browser test/host.mjs`. Open http://127.0.0.1:8796, then run this in the browser console:

    host.tool('create_post', { business: 'Harbour Coffee', headline: 'Warm cups for cold mornings', caption: 'Open from 7.', motif: 'cup' })

`FAIL_ONCE=1 npm start` makes the first try of every post fail, to show the error screen.

## Tests

`npm test` runs 15 checks of the rules, the real server over HTTP with the official MCP client, and the refusals (wrong key, old version, past time, other websites).

I also used it from Claude Code with a real model. That run showed that the model there read only the structured part of an answer and missed the preview link, so the link is now in both parts.

## Not included

- Sign-in (OAuth), payments and a database. Posts are kept in memory and the server accepts connections from this computer only.
- A real content engine. The image is drawn by `src/art.ts`, and the waiting time is simulated.
- It has not been tested inside ChatGPT, Grok or the Claude web app, which need a public address.

## Files

`src/posts.ts` rules · `src/art.ts` image · `src/mcp.ts` tools · `src/view.html` preview screen · `src/server.ts` web server · `test/host.*` test chat
