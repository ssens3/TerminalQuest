// A tiny static server for trying the site locally: npm start
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), port = +(process.env.PORT ?? 8000);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' };

/** Web addresses always use forward slashes, also on Windows, so only posix path functions belong here. */
export function fileFor(url) {
  const path = posix.normalize(decodeURIComponent(new URL(url, 'http://x').pathname).replace(/\\/g, '/'));
  return path.endsWith('/') ? path + 'index.html' : path;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createServer(async (req, res) => {
    try {
      const file = fileFor(req.url), body = await readFile(join(root, file));
      res.writeHead(200, { 'content-type': types[posix.extname(file)] ?? 'text/plain' }).end(body);
    } catch { res.writeHead(404).end('Not found'); }
  }).listen(port, 'localhost', () => console.log(`TerminalQuest runs at http://localhost:${port}`));
}
