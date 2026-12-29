import { join, extname } from '../filesystem/paths.js';
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.txt': 'text/plain' };

/** What a simulated server answers. It reads the project files at request time, so edits show up immediately. */
export function respond(world, proc, path) {
  const s = proc.server ?? { kind: 'text', body: 'ok\n' }, fs = world.fs;
  if (s.kind === 'static') {
    const p = join(s.root, path.endsWith('/') ? path + 'index.html' : path);
    if (!fs.isFile(p)) return { status: 404, type: 'text/html', body: `<h1>404 Not Found</h1>\n<p>No file at ${path}</p>\n` };
    if (s.dev && s.missing?.length) return { status: 500, type: 'text/plain', body: `Failed to resolve import "${s.missing[0]}". Does the file exist?\n` };
    return { status: 200, type: TYPES[extname(p)] ?? 'application/octet-stream', body: fs.read(p) };
  }
  if (s.kind === 'app') {
    const r = s.routes?.[path];
    if (r === undefined) return { status: 404, type: 'text/html', body: `Cannot GET ${path}\n` };
    return { status: 200, type: r.json ? 'application/json' : 'text/html', body: r.body + '\n' };
  }
  return { status: 200, type: 'text/plain', body: s.body };
}
