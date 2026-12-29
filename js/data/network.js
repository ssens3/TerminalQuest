// The internet as the simulator knows it. Addresses come from ranges reserved for documentation, except well-known ones.
const page = (title, body) => `<!doctype html>\n<html>\n<head>\n    <title>${title}</title>\n</head>\n<body>\n    ${body}\n</body>\n</html>\n`;
export const SITES = {
  'example.com': { ip: '192.0.2.80', ms: 24, http: { '/': { status: 200, type: 'text/html', body: page('Example Domain', '<h1>Example Domain</h1>') } } },
  'github.com': { ip: '192.0.2.140', ms: 31, http: { '/': { status: 200, type: 'text/html', body: page('GitHub', '<h1>Simulated GitHub</h1>') } } },
  'registry.npmjs.org': { ip: '192.0.2.35', ms: 18, http: { '/': { status: 200, type: 'application/json', body: '{}\n' } } },
  'api.quotes.test': { ip: '198.51.100.12', ms: 42, http: {
    '/today': { status: 200, type: 'application/json', body: '{"quote":"Small steps still move you forward.","author":"A patient teacher"}\n' },
    '/admin': { status: 401, type: 'application/json', body: '{"error":"Sign in first"}\n' },
    '/broken': { status: 500, type: 'application/json', body: '{"error":"Something failed on the server"}\n' } } },
  'files.shop.test': { ip: '198.51.100.40', ms: 0, up: false, http: {} },
};
