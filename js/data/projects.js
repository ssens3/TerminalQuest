// Fictional projects that scenarios, lessons and the reference use.
const pkg = (o) => JSON.stringify(o, null, 2) + '\n';
export const TEAM = { ana: { name: 'Ana Ruiz', email: 'ana@example.com' }, ben: { name: 'Ben Okafor', email: 'ben@example.com' } };

export const site = {
  'README.md': '# Garden Club\n\nA small website for a neighbourhood garden club.\n\n## Start\n\n    npm install\n    npm run dev\n',
  '.gitignore': 'node_modules\ndist\n.env\n',
  'index.html': '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <title>Garden Club</title>\n    <link rel="stylesheet" href="/src/style.css" />\n  </head>\n  <body>\n    <h1 id="title">Garden Club</h1>\n    <script type="module" src="/src/main.js"></script>\n  </body>\n</html>\n',
  'package.json': pkg({ name: 'garden-club', version: '1.0.0', private: true, type: 'module', scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' }, devDependencies: { vite: '^6.0.0' } }),
  'src/main.js': "import { greet } from './greet.js';\n\ndocument.querySelector('#title').textContent = greet('Garden Club');\n",
  'src/greet.js': 'export function greet(name) {\n  return `Welcome to ${name}`;\n}\n',
  'src/style.css': 'body {\n  font-family: system-ui, sans-serif;\n  color: #2f4f3a;\n}\n',
};
export const recipes = {
  'README.md': '# Recipe Box\n\nKeeps family recipes in one place.\n\n## Run it\n\n1. npm install\n2. npm run dev\n',
  '.gitignore': 'node_modules\ndist\n.env\n',
  'index.html': '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <title>Recipe Box</title>\n  </head>\n  <body>\n    <ul id="list"></ul>\n    <script type="module" src="/src/main.js"></script>\n  </body>\n</html>\n',
  'package.json': pkg({ name: 'recipe-box', version: '1.2.0', private: true, type: 'module', scripts: { dev: 'vite', build: 'vite build', lint: 'eslint .' }, dependencies: { dayjs: '^1.11.10' }, devDependencies: { vite: '^6.0.0' } }),
  'src/main.js': "import dayjs from 'dayjs';\nimport { recipes } from './recipes.js';\n\nconst list = document.querySelector('#list');\nlist.innerHTML = recipes.map((r) => `<li>${r.name}, added ${dayjs(r.added).format('D MMM')}</li>`).join('');\n",
  'src/recipes.js': "export const recipes = [\n  { name: 'Lentil soup', added: '2026-03-02' },\n  { name: 'Plum cake', added: '2026-08-19' },\n];\n",
};
export const api = {
  'README.md': '# Quotes API\n\nReturns a quote. Start it with npm start.\n',
  '.gitignore': 'node_modules\n.env\n',
  'package.json': pkg({ name: 'quotes-api', version: '1.0.0', private: true, scripts: { start: 'node server.js' }, dependencies: { express: '^4.19.2' } }),
  'server.js': "const express = require('express');\n\nconst app = express();\nconst PORT = process.env.PORT || 3000;\n\napp.get('/', (req, res) => { res.send('Quotes API'); });\napp.get('/today', (req, res) => { res.json({ quote: 'Begin anywhere.' }); });\n\napp.listen(PORT, () => console.log(`Listening on http://localhost:${PORT}`));\n",
};
export const editPkg = (files, fn) => { const o = JSON.parse(files['package.json']); fn(o); return { ...files, 'package.json': pkg(o) }; };
