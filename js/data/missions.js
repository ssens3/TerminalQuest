// The twelve missions. Goals read the simulated state, so any route that reaches the result counts.
import { site, recipes, editPkg, TEAM } from './projects.js';
import { urlFor } from '../git/hub.js';

const GC = '~/projects/garden-club', KEY = 'sam-learner/garden-club', URL_ = urlFor(KEY);
const withSite = (b) => b.files(GC, site).start(GC);
const committed = async (b) => { b.files(GC, site); await b.ago(3).run(GC, 'git init', 'git add .', 'git commit -m "Add the first version of the site"'); return b.start(GC); };

export const MISSIONS = [
  {
    id: 'first-project', title: 'Create your first project', xp: 40, skills: ['files'], cmds: ['mkdir', 'cd', 'touch'],
    story: 'The Garden Club needs a website, and you offered to build it. Every project starts with a folder of its own.',
    objective: 'Inside ~/projects, create a folder named garden-club that holds index.html and README.md.',
    start: 'You start in your home folder.',
    goals: [
      { id: 'dir', text: 'The folder ~/projects/garden-club exists', check: (q) => q.isDir(GC) },
      { id: 'html', text: 'It contains index.html', check: (q) => q.isFile(GC + '/index.html') },
      { id: 'readme', text: 'It contains README.md', check: (q) => q.isFile(GC + '/README.md') },
      { id: 'in', text: 'You are working inside the folder', check: (q) => q.here(GC) },
    ],
    hints: ['pwd shows where you are and ls shows what is around you.', 'mkdir creates a folder and cd moves into it: cd projects, then mkdir garden-club, then cd garden-club.', 'touch creates empty files in Bash: touch index.html README.md. In PowerShell use New-Item index.html.'],
    solutions: [['cd projects', 'mkdir garden-club', 'cd garden-club', 'touch index.html README.md'], ['mkdir -p ~/projects/garden-club && cd ~/projects/garden-club', 'echo "# Garden Club" > README.md', 'echo "<h1>Garden Club</h1>" > index.html'], { sh: 'ps', run: ['cd projects', 'mkdir garden-club', 'cd garden-club', 'New-Item index.html', 'New-Item README.md'] }, { sh: 'cmd', run: ['cd projects', 'mkdir garden-club', 'cd garden-club', 'type nul > index.html', 'echo Garden Club > README.md'] }],
    explain: 'A project is a folder. Moving into it matters because npm and Git act on the folder you are in. The names are common practice: servers look for index.html, and hosting sites show README.md to visitors.',
  },
  {
    id: 'find-your-way', title: 'Navigate through directories', xp: 40, skills: ['navigation'], cmds: ['cd', 'ls', 'pwd', 'cat'],
    story: 'Ana left the opening hours somewhere in the club archive, but she only remembers that they are "in the 2026 papers, a few folders down".',
    objective: 'Find opening-hours.txt under ~/Documents/club-archive, read it, then return to your home folder.',
    setup: (b) => b.files('~/Documents/club-archive', { '2024/minutes.txt': 'Minutes of 2024.\n', '2025/minutes.txt': 'Minutes of 2025.\n', '2025/photos/readme.txt': 'The photos moved to the shared drive.\n', '2026/minutes.txt': 'Minutes of 2026.\n', '2026/notices/spring/plant-swap.txt': 'Plant swap: 18 April.\n', '2026/notices/summer/opening-hours.txt': 'Open Wednesday to Sunday, 9:00 to 17:00.\nClosed on 24 June.\n' }),
    goals: [
      { id: 'look', text: 'Look inside the archive', check: (q) => q.seen.dir.size > 0 && [...q.seen.dir].some((d) => d.includes('/club-archive')) || q.ran(/find|tree/) },
      { id: 'read', text: 'Read opening-hours.txt', check: (q) => q.hasRead('~/Documents/club-archive/2026/notices/summer/opening-hours.txt') },
      { id: 'home', text: 'Return to your home folder', after: ['read'], check: (q) => q.here('~') },
    ],
    hints: ['Take it one step at a time: cd into a folder, then ls to see what is there.', 'Start with cd Documents/club-archive/2026 and look around with ls.', 'The file is in 2026/notices/summer. cat prints it, and cd without anything after it returns home.'],
    solutions: [['cd Documents/club-archive', 'ls', 'cd 2026/notices/summer', 'cat opening-hours.txt', 'cd'], ["find . -name 'opening-hours.txt'", 'cat Documents/club-archive/2026/notices/summer/opening-hours.txt'], { sh: 'ps', run: ['ls Documents\\club-archive -Recurse', 'cat Documents\\club-archive\\2026\\notices\\summer\\opening-hours.txt'] }],
    explain: 'You used relative paths, which begin where you are now. You can move one folder at a time or write the whole path at once. If you know part of a name, find searches every subfolder for you.',
  },
  {
    id: 'init-npm', title: 'Initialize npm', xp: 40, skills: ['npm-basics'], cmds: ['npm init'],
    story: 'The site will use a development server, and that comes from npm. First the folder has to become an npm project.',
    objective: 'Create package.json in the garden-club folder and look at what is in it.',
    setup: (b) => b.files(GC, { 'index.html': site['index.html'], 'README.md': '# Garden Club\n' }).start(GC),
    goals: [
      { id: 'pkg', text: 'package.json exists in garden-club and is valid', check: (q) => !!q.pkg(GC)?.name },
      { id: 'read', text: 'Read package.json yourself', after: ['pkg'], check: (q) => q.hasRead(GC + '/package.json') },
    ],
    hints: ['One npm command creates the file. Its name is short for "initialize".', 'npm init asks questions. npm init -y accepts the usual answers.', 'Then print the file: cat package.json (type package.json in CMD).'],
    solutions: [['npm init -y', 'cat package.json'], ['npm init', 'cat package.json'], { sh: 'cmd', run: ['npm init -y', 'type package.json'] }],
    explain: 'package.json describes the project: its name, its scripts and the packages it depends on. npm reads it every time you run npm install or npm run in this folder.',
  },
  {
    id: 'install-deps', title: 'Install dependencies', xp: 50, skills: ['npm-install'], cmds: ['npm install', 'npm list'],
    story: 'Two packages are needed: Vite, which serves the site while you work on it, and dayjs, which will format dates on the page.',
    objective: 'Add dayjs as a dependency and vite as a development dependency.',
    setup: async (b) => { b.files(GC, { 'index.html': site['index.html'], 'README.md': '# Garden Club\n' }); await b.run(GC, 'npm init -y'); b.start(GC); },
    goals: [
      { id: 'dep', text: 'dayjs is listed under dependencies', live: true, check: (q) => !!q.pkg(GC)?.dependencies?.dayjs },
      { id: 'dev', text: 'vite is listed under devDependencies', live: true, check: (q) => !!q.pkg(GC)?.devDependencies?.vite },
      { id: 'inst', text: 'Both are installed in node_modules', live: true, check: (q) => !!q.installed(GC, 'dayjs') && !!q.installed(GC, 'vite') },
      { id: 'lock', text: 'package-lock.json records the exact versions', check: (q) => !!q.json(GC + '/package-lock.json')?.packages?.['node_modules/vite'] },
    ],
    hints: ['npm install followed by a package name downloads it and adds it to package.json.', 'A flag marks a package as "for development only". Look at npm install --help.', 'npm install dayjs, then npm install -D vite. If vite landed in the wrong list, run the second command anyway: npm moves it.'],
    solutions: [['npm install dayjs', 'npm install -D vite'], ['npm i vite dayjs', 'npm i --save-dev vite']],
    explain: 'dayjs runs in the visitor\'s browser, so the finished site needs it: a dependency. Vite is only needed while you build: a development dependency. node_modules holds the downloaded code, and package-lock.json notes the exact versions so that everyone gets the same ones.',
  },
  {
    id: 'dev-server', title: 'Start a development server', xp: 50, skills: ['npm-scripts', 'ports'], cmds: ['npm run', 'curl'],
    story: 'Everything is installed. Time to see the site.',
    objective: 'Start the development server with an npm script, confirm that it answers, and stop it again.',
    setup: async (b) => { withSite(b); await b.run(GC, 'npm install'); },
    goals: [
      { id: 'start', text: 'The development server is running', check: (q) => !!q.server(GC) },
      { id: 'ask', text: 'Something requested the page (curl in a second terminal, or the Preview button)', after: ['start'], check: (q) => q.ran(/curl|iwr|Invoke-WebRequest/i) || q.inspected('preview') },
      { id: 'stop', text: 'The server is stopped', after: ['ask'], check: (q) => !q.server(GC) },
    ],
    hints: ['npm run without a name lists the scripts this project offers.', 'npm run dev starts the server and keeps the terminal busy. Open a second terminal tab for curl http://localhost:5173.', 'Return to the first terminal and press Ctrl+C (or the Stop button) to end the server.'],
    solutions: [['npm run', 'npm run dev', 'curl http://localhost:5173', 'kill $(lsof -t -i :5173)'], ['npm run dev &', 'curl localhost:5173', 'kill %1']],
    explain: 'npm run dev looked up "dev" in package.json, found "vite" and started it. The server is an ordinary process that listens on port 5173 of your own computer, which is what localhost means. The terminal stays busy because the process is still running. Ctrl+C asks it to stop.',
  },
  {
    id: 'fix-error', title: 'Find and fix a terminal error', xp: 60, skills: ['errors', 'npm-scripts'], cmds: ['npm run', 'cat', 'nano'],
    story: 'Ben changed something in package.json, and now the site will not start. He is sure that he "only tidied up a little".',
    objective: 'Work out why npm run dev fails, repair it, and get the server running.',
    setup: async (b) => { withSite(b); await b.run(GC, 'npm install'); b.files(GC, { 'package.json': editPkg(site, (p) => { p.scripts = { dev: 'vit', build: 'vite build', preview: 'vite preview' }; })['package.json'] }); },
    goals: [
      { id: 'see', text: 'See the error for yourself', check: (q) => q.failedWith(/vit/) || q.hasRead(GC + '/package.json') },
      { id: 'fix', text: 'The dev script starts vite', live: true, check: (q) => /^vite( |$)/.test(q.pkg(GC)?.scripts?.dev ?? '') },
      { id: 'run', text: 'The server runs', after: ['fix'], check: (q) => !!q.server(GC) },
    ],
    hints: ['Run npm run dev and read the last lines. Which program could the shell not find?', 'Compare the name in the error with the scripts in package.json: cat package.json.', 'Open the file with nano package.json (or code package.json), change "vit" to "vite", save, and run npm run dev again.'],
    solutions: [['npm run dev', 'cat package.json', { edit: ['nano package.json', '"dev": "vit"', '"dev": "vite"'] }, 'npm run dev']],
    explain: 'The message "vit: not found" named the exact word the shell looked for. npm did its part: it found the script and ran it. The mistake was in the script. When a command fails, the program that is named in the message tells you which layer to inspect.',
  },
  {
    id: 'init-git', title: 'Initialize Git', xp: 50, skills: ['git-basics', 'gitignore'], cmds: ['git init', 'git status'],
    story: 'Before changing anything else you want a safety net, so that Ben\'s next tidying can be undone in seconds.',
    objective: 'Turn garden-club into a Git repository, and make sure Git ignores node_modules.',
    setup: async (b) => { const { '.gitignore': _, ...rest } = site; b.files(GC, rest).start(GC); await b.run(GC, 'npm install'); },
    goals: [
      { id: 'init', text: 'garden-club is a Git repository', check: (q) => !!q.repo(GC) },
      { id: 'ignore', text: 'A .gitignore file keeps node_modules out of Git', live: true, check: (q) => { const s = q.repo(GC)?.status(); return s && q.isDir(GC + '/node_modules') && s.ignored.includes('node_modules/') && !s.untracked.some((p) => p.startsWith('node_modules')); } },
      { id: 'status', text: 'Look at the result with git status', after: ['init', 'ignore'], check: (q) => q.inspected('git status') && /git status/.test(q.w.log.at(-1)?.line ?? '') },
    ],
    hints: ['git init creates the repository. git status then shows what Git sees.', 'Git reads the names to skip from a file called .gitignore, one per line.', 'echo node_modules > .gitignore creates that file. Run git status before and after to see the difference.'],
    solutions: [['git init', 'git status', 'echo node_modules > .gitignore', 'git status'], ["printf 'node_modules/\\ndist/\\n' > .gitignore", 'git init', 'git status'], { sh: 'cmd', run: ['git init', 'echo node_modules/> .gitignore', 'git status'] }],
    explain: 'git init added a hidden .git folder. That folder is the repository. node_modules is left out because it is large and npm install can rebuild it at any time from package.json and package-lock.json.',
  },
  {
    id: 'first-commit', title: 'Make your first commit', xp: 60, skills: ['staging', 'commits'], cmds: ['git add', 'git commit', 'git log'],
    story: 'The repository exists, but its history is empty. Record the first version.',
    objective: 'Stage the project files and commit them with a message that says what they are.',
    setup: async (b) => { withSite(b); await b.run(GC, 'git init'); },
    goals: [
      { id: 'commit', text: 'There is a commit that contains index.html and package.json', check: (q) => !!q.at(GC, 'index.html') && !!q.at(GC, 'package.json') },
      { id: 'msg', text: 'Its message has at least two words', check: (q) => (q.commits(GC)[0]?.msg.trim().split(/\s+/).length ?? 0) >= 2 },
      { id: 'clean', text: 'Nothing is left uncommitted', live: true, check: (q) => q.commits(GC).length > 0 && q.clean(GC) },
    ],
    hints: ['A commit takes what is in the staging area. git add puts files there.', 'git add . stages everything in this folder. Check with git status before you commit.', 'git commit -m "Add the first version of the site"'],
    solutions: [['git status', 'git add .', 'git commit -m "Add the first version of the site"'], ['git add index.html package.json README.md .gitignore', 'git commit -m "Add project files"', 'git add src', 'git commit -m "Add scripts and styles"']],
    explain: 'Committing takes two steps on purpose. git add chooses, git commit records. That lets you turn a messy afternoon into several commits that each tell one story. The Git panel shows files moving from the working folder to the staging area and into history.',
  },
  {
    id: 'branches', title: 'Create and switch branches', xp: 60, skills: ['branches'], cmds: ['git switch', 'git merge'],
    story: 'The club wants a page with events. You are not sure about the wording yet, so main should stay as it is while you try.',
    objective: 'On a new branch, add events.html and commit it. Then merge the branch into main.',
    setup: committed,
    goals: [
      { id: 'branch', text: 'A second branch exists', check: (q) => q.repo(GC).branches().length > 1 || q.repo(GC).s.reflog.some((r) => /moving from main to/.test(r.why)) },
      { id: 'commit', text: 'events.html is committed on that branch', check: (q) => q.repo(GC).branches().some((x) => x !== 'main' && q.at(GC, 'events.html', x) !== null) },
      { id: 'main', text: 'You are back on main', after: ['commit'], live: true, check: (q) => q.repo(GC).branch === 'main' },
      { id: 'merge', text: 'main contains events.html', after: ['commit'], check: (q) => q.at(GC, 'events.html', 'main') !== null },
    ],
    hints: ['git switch -c events creates a branch and moves to it.', 'Create the file, then git add and git commit as usual. Those commits belong to the new branch only.', 'Go back with git switch main, see that events.html is gone, then run git merge events.'],
    solutions: [['git switch -c events', 'echo "<h1>Events</h1>" > events.html', 'git add events.html', 'git commit -m "Add events page"', 'git switch main', 'git merge events'], ['git checkout -b events', 'touch events.html', 'git add .', 'git commit -m "Add events page"', 'git checkout main', 'git merge --no-ff events -m "Merge events"']],
    explain: 'A branch is a name that points to a commit. Switching changes the files in your folder to match. Because main had not moved, Git could simply slide it forward to your new commit. That is a fast-forward merge.',
  },
  {
    id: 'connect-remote', title: 'Connect a remote repository', xp: 50, skills: ['remotes'], cmds: ['git remote'],
    story: 'Ana created an empty repository on the simulated GitHub for you: ' + URL_,
    objective: 'Connect your local repository to it under the usual name, origin.',
    setup: async (b) => { b.hub(KEY, null); await committed(b); },
    goals: [
      { id: 'origin', text: 'origin points to the right address', live: true, check: (q) => (q.repo(GC).s.config['remote.origin.url'] ?? '').replace(/\.git$/, '') === URL_.replace(/\.git$/, '') },
      { id: 'check', text: 'Check the connection with git remote -v', after: ['origin'], check: (q) => q.ran(/git remote (-v|show|get-url)/) && /git remote/.test(q.w.log.at(-1)?.line ?? '') },
    ],
    hints: ['git remote manages connections. Without anything after it, it lists them.', 'git remote add takes a name and an address.', `git remote add origin ${URL_}, then git remote -v. If you mistyped the address, correct it with git remote set-url origin and the right one.`],
    solutions: [[`git remote add origin ${URL_}`, 'git remote -v'], ['git remote add origin https://github.com/sam-learner/gardn-club.git', `git remote set-url origin ${URL_}`, 'git remote -v']],
    explain: 'A remote is a saved address with a short name. Adding it transfers nothing. origin is only a habit, but nearly every guide and tool expects it.',
  },
  {
    id: 'push', title: 'Push your project', xp: 70, skills: ['push'], cmds: ['git push'],
    story: 'The remote is connected and still empty. Ana is waiting to see your work.',
    objective: 'Upload main, and set it up so that a plain git push works next time. Then commit one more change and push it.',
    setup: async (b) => { b.hub(KEY, null); await committed(b); await b.run(GC, `git remote add origin ${URL_}`); },
    goals: [
      { id: 'up', text: 'main exists on the remote', check: (q) => !!q.hub(KEY).s.refs['refs/heads/main'] },
      { id: 'track', text: 'Your main tracks origin/main', live: true, check: (q) => q.repo(GC).upstream('main')?.shown === 'origin/main' },
      { id: 'more', text: 'A second commit is on the remote too', check: (q) => q.pushed(GC, KEY) && q.commits(GC).length > 1 },
    ],
    hints: ['Try git push on its own and read the answer. Git suggests the command you need.', 'git push -u origin main uploads main and remembers the pairing.', 'Change something, for example echo "Open Wednesday to Sunday" >> README.md, then add, commit and git push.'],
    solutions: [['git push -u origin main', 'echo "Open Wednesday to Sunday" >> README.md', 'git add README.md', 'git commit -m "Add opening hours"', 'git push'], ['git push origin main', 'git branch -u origin/main', 'echo x >> README.md', 'git commit -am "Extend the readme"', 'git push']],
    explain: 'Commits stay on your computer until you push them. The first push needs to know where to go, and -u stores that answer. In the Git panel, origin/main is your copy\'s memory of where the server was when you last talked to it.',
  },
  {
    id: 'merge-conflict', title: 'Resolve a merge conflict', xp: 100, skills: ['conflicts'], cmds: ['git merge', 'git diff'],
    story: 'You changed the headline on main. Ana changed the same line on her branch. Git cannot decide which one is right, so you have to.',
    objective: 'Merge the branch ana-headline into main and settle the conflict.',
    setup: async (b) => {
      await committed(b);
      const h = (t) => site['index.html'].replace('<h1 id="title">Garden Club</h1>', `<h1 id="title">${t}</h1>`);
      await b.run(GC, 'git switch -c ana-headline'); b.files(GC, { 'index.html': h('Garden Club: grow with us') }); await b.run(GC, 'git commit -am "Make the headline friendlier"', 'git switch main'); b.files(GC, { 'index.html': h('Riverside Garden Club') }); await b.run(GC, 'git commit -am "Use the full club name"');
    },
    goals: [
      { id: 'try', text: 'Start the merge', check: (q) => !!q.repo(GC).s.merge || q.commits(GC).some((c) => c.parents.length > 1) },
      { id: 'markers', text: 'No conflict markers are left in index.html', after: ['try'], live: true, check: (q) => !/^(<{7}|={7}|>{7})/m.test(q.read(GC + '/index.html')) },
      { id: 'heading', text: 'The headline is still there', live: true, check: (q) => /<h1 id="title">[^<]+<\/h1>/.test(q.read(GC + '/index.html')) && (q.read(GC + '/index.html').match(/<h1/g) ?? []).length === 1 },
      { id: 'done', text: 'The merge is committed and the folder is clean', live: true, check: (q) => q.commits(GC)[0]?.parents.length === 2 && q.clean(GC) },
    ],
    hints: ['Start with git merge ana-headline. Then git status names the file that needs you.', 'Open index.html. Between <<<<<<< and ======= is your version, between ======= and >>>>>>> is Ana\'s.', 'Leave one <h1> line, delete all three marker lines and save. Then git add index.html and git commit. If you get lost, git merge --abort starts over.'],
    solutions: [['git merge ana-headline', 'git status', { edit: ['nano index.html', /<{7}[\s\S]*>{7}.*\n/, '    <h1 id="title">Riverside Garden Club: grow with us</h1>\n'] }, 'git add index.html', 'git commit -m "Merge the friendlier headline"'], ['git merge ana-headline', 'git checkout ana-headline -- index.html', 'git commit -m "Take the new headline"']],
    explain: 'A conflict is not an error. Git merged everything it could and marked the one place where both sides changed the same lines. You write the version you want, git add says "this file is settled", and the commit joins the two histories.',
  },
];

// ---------------------------------------------------------------- real-world challenges
const RB = '~/projects/recipe-box', RBU = urlFor('sam-learner/recipe-box'), RBT = urlFor('garden-club/recipe-box');
export const CHALLENGES = [
  {
    id: 'ch-website', letter: 'A', title: 'Set up a website', xp: 120, skills: ['files', 'npm-install', 'npm-scripts', 'gitignore', 'commits'], cmds: ['npm init', 'npm install', 'git init'],
    story: 'An empty folder and a free afternoon. Build a small website project the way a professional would.',
    objective: 'In ~/projects/portfolio, set up a page, Vite with a dev script, and a Git repository with a clean first commit.',
    setup: (b) => b.files('~/projects', { 'portfolio/': null }).start('~/projects/portfolio'),
    goals: [
      { id: 'page', text: 'index.html has some content', check: (q) => q.read('~/projects/portfolio/index.html').trim().length > 0 },
      { id: 'vite', text: 'Vite is installed as a development dependency', live: true, check: (q) => !!q.pkg('~/projects/portfolio')?.devDependencies?.vite && !!q.installed('~/projects/portfolio', 'vite') },
      { id: 'dev', text: 'npm run dev starts the server', check: (q) => !!q.server('~/projects/portfolio') },
      { id: 'git', text: 'The project is committed, without node_modules', live: true, check: (q) => !!q.at('~/projects/portfolio', 'package.json') && !Object.keys(q.commits('~/projects/portfolio')[0].tree).some((p) => p.startsWith('node_modules')) && q.clean('~/projects/portfolio') },
    ],
    hints: ['Order that works: page, npm init -y, npm install -D vite, dev script, .gitignore, git.', 'npm init does not add a dev script. Open package.json and add "dev": "vite" under scripts.', 'npm create vite@latest . -- --template vanilla does the first half in one step.'],
    solutions: [['echo "<h1>Hello</h1>" > index.html', 'npm init -y', 'npm install -D vite', { edit: ['nano package.json', '"scripts": {', '"scripts": {\n    "dev": "vite",'] }, 'echo node_modules > .gitignore', 'git init', 'git add .', 'git commit -m "Set up the portfolio project"', 'npm run dev'], ['npm create vite@latest . -- --template vanilla', 'npm install', 'git init', 'git add .', 'git commit -m "Set up with Vite"', 'npm run dev']],
    explain: 'You chose the page, the tooling and the history yourself. Project generators such as create-vite do the same steps for you. Now you know what they produce and why each file is there.',
  },
  {
    id: 'ch-run-project', letter: 'B', title: 'Download and run someone else\'s project', xp: 100, skills: ['clone', 'npm-install', 'npm-scripts'], cmds: ['git clone', 'npm install', 'npm run'],
    story: 'A friend recommends a small project: ' + RBT + '. There are no instructions beyond its README.',
    objective: 'Clone it into ~/projects, read the README, install what it needs and start it.',
    setup: (b) => b.hub('garden-club/recipe-box', recipes).start('~/projects'),
    goals: [
      { id: 'clone', text: 'The project is cloned', check: (q) => !!q.repo(RB) && q.isFile(RB + '/package.json') },
      { id: 'readme', text: 'You read its README', check: (q) => q.hasRead(RB + '/README.md') },
      { id: 'install', text: 'All dependencies are installed', check: (q) => q.complete(RB) },
      { id: 'run', text: 'The development server is running', check: (q) => !!q.server(RB) },
    ],
    hints: ['git clone needs only the address.', 'After cloning, cd into the new folder. npm looks for package.json where you are.', 'npm install first, then npm run dev. node_modules is never part of a clone.'],
    solutions: [[`git clone ${RBT}`, 'cd recipe-box', 'cat README.md', 'npm install', 'npm run dev'], [`git clone ${RBT}`, 'cd recipe-box', 'less README.md', 'npm ci || npm install', 'npx vite']],
    explain: 'Clone, install, run: this order opens nearly every JavaScript project. The clone carries package.json but not node_modules, so npm install comes before npm run dev.',
  },
  {
    id: 'ch-contribution', letter: 'C', title: 'Make your first contribution', xp: 110, skills: ['staging', 'commits', 'history'], cmds: ['git diff', 'git add', 'git commit'],
    story: 'Recipe Box has a typo in its README ("in one place" should be "in one tidy place"), and it lacks your favourite recipe.',
    objective: 'Make two separate commits: one for the README, one for a new recipe in src/recipes.js. Look at your changes before you commit them.',
    setup: async (b) => { b.hub('sam-learner/recipe-box', recipes); await b.run('~/projects', `git clone ${RBU}`); b.start(RB); },
    goals: [
      { id: 'diff', text: 'Review a change with git diff', check: (q) => q.inspected('git diff') },
      { id: 'one', text: 'One commit changes only README.md', check: (q) => q.commits(RB).some((c) => { const f = filesIn(q.repo(RB), c); return f.length === 1 && f[0] === 'README.md'; }) && /tidy/.test(q.at(RB, 'README.md') ?? '') },
      { id: 'two', text: 'One commit changes only src/recipes.js', check: (q) => q.commits(RB).some((c) => { const f = filesIn(q.repo(RB), c); return f.length === 1 && f[0] === 'src/recipes.js'; }) && (q.at(RB, 'src/recipes.js').match(/name:/g) ?? []).length >= 3 },
      { id: 'clean', text: 'Nothing is left uncommitted', live: true, check: (q) => q.commits(RB).length >= 3 && q.clean(RB) },
    ],
    hints: ['Edit files with nano README.md or code README.md.', 'git add README.md stages one file even if others changed too.', 'Commit it, then stage and commit src/recipes.js. git log --stat shows which files each commit touched.'],
    solutions: [[{ edit: ['nano README.md', 'in one place', 'in one tidy place'] }, { edit: ['nano src/recipes.js', '];', "  { name: 'Leek pie', added: '2026-10-05' },\n];"] }, 'git status', 'git diff', 'git add README.md', 'git commit -m "Improve the README"', 'git add src/recipes.js', 'git commit -m "Add leek pie"']],
    explain: 'Both edits were in your folder at the same time, and the staging area let you record them as two commits. Reviewers read small commits more easily, and each one can be reverted by itself.',
  },
  {
    id: 'ch-branches', letter: 'D', title: 'Work with branches', xp: 130, skills: ['branches', 'stash'], cmds: ['git switch', 'git merge', 'git branch'],
    story: 'You are halfway through a new footer when Ana calls: the title on main has a typo ("Gardn Club"), and visitors are laughing.',
    objective: 'Put the typo fix on main without the half-finished footer. Then finish the footer on its own branch and merge it.',
    setup: async (b) => {
      b.files(GC, { ...site, 'index.html': site['index.html'].replace('<title>Garden Club', '<title>Gardn Club') }); await b.ago(2).run(GC, 'git init', 'git add .', 'git commit -m "Add the site"', 'git switch -c footer');
      b.files(GC, { 'src/style.css': site['src/style.css'] + '\nfooter {\n  /* to do */\n}\n' }).start(GC);
    },
    goals: [
      { id: 'fix', text: 'The title on main says Garden Club', check: (q) => /<title>Garden Club</.test(q.at(GC, 'index.html', 'main') ?? '') },
      { id: 'apart', text: 'At that moment, main has no unfinished footer', check: (q) => { const r = q.repo(GC); return r.history([r.s.refs['refs/heads/main']]).some((h) => /<title>Garden Club</.test(r.blob(r.commit(h).tree['index.html'].h)) && !/footer/.test(r.blob(r.commit(h).tree['src/style.css'].h))); } },
      { id: 'footer', text: 'The footer is finished (no "to do") and merged into main', live: true, check: (q) => { const c = q.at(GC, 'src/style.css', 'main') ?? ''; return /footer/.test(c) && !/to do/.test(c); } },
      { id: 'clean', text: 'You are on main with a clean folder', live: true, check: (q) => q.repo(GC).branch === 'main' && q.clean(GC) },
    ],
    hints: ['Your footer edits are not committed. git stash puts them aside, or commit them on the footer branch.', 'Then git switch main, fix the title, and commit.', 'Go back with git switch footer, bring the edits back with git stash pop, replace the comment with real CSS, commit, and merge into main.'],
    solutions: [['git stash', 'git switch main', { edit: ['nano index.html', 'Gardn', 'Garden'] }, 'git commit -am "Fix the title"', 'git switch footer', 'git stash pop', { edit: ['nano src/style.css', '/* to do */', 'padding: 1rem;'] }, 'git commit -am "Add footer styles"', 'git switch main', 'git merge footer -m "Merge footer"'], ['git commit -am "Start footer"', 'git switch main', { edit: ['nano index.html', 'Gardn', 'Garden'] }, 'git commit -am "Fix title"', 'git switch footer', { edit: ['nano src/style.css', '/* to do */', 'padding: 1rem;'] }, 'git commit -am "Finish footer"', 'git switch main', 'git merge footer']],
    explain: 'Interruptions are the reason branches exist. Stash suits a short pause. A commit on the branch suits a longer one. main received the fix alone, and the footer arrived when it was ready.',
  },
  {
    id: 'ch-broken', letter: 'E', title: 'Fix a broken project', xp: 160, skills: ['errors', 'npm-install', 'npm-scripts', 'undo'], cmds: ['npm run', 'npm install', 'git restore'],
    story: 'Someone "cleaned up" Recipe Box on a Friday evening. More than one thing is wrong.',
    objective: 'Get npm run dev to start with no warnings, using whatever evidence the project gives you.',
    setup: async (b) => {
      b.hub('sam-learner/recipe-box', recipes); await b.run('~/projects', `git clone ${RBU}`);
      await b.run(RB, 'rm src/recipes.js'); b.files(RB, { 'package.json': editPkg(recipes, (p) => { p.scripts.dev = 'vite --port'; delete p.dependencies; })['package.json'].replace('"vite --port"', '"vitte"') }).start(RB);
    },
    goals: [
      { id: 'look', text: 'Look at what changed since the last commit', check: (q) => q.inspected('git status') || q.inspected('git diff') },
      { id: 'file', text: 'src/recipes.js is back', live: true, check: (q) => /Lentil soup/.test(q.read(RB + '/src/recipes.js')) },
      { id: 'pkg', text: 'dayjs is a dependency again and everything is installed', live: true, check: (q) => !!q.pkg(RB)?.dependencies?.dayjs && q.complete(RB) },
      { id: 'run', text: 'The server runs without unresolved imports', check: (q) => q.server(RB) && !q.server(RB).server.missing.length },
    ],
    hints: ['git status is a good detective: it lists every file that differs from the last good version.', 'git diff package.json shows exactly what was "cleaned up".', 'git restore brings back committed versions of files: git restore . repairs both. After that npm install and npm run dev.'],
    solutions: [['npm run dev', 'git status', 'git diff', 'git restore .', 'npm install', 'npm run dev'], ['git status', 'git restore src/recipes.js', { edit: ['nano package.json', 'vitte', 'vite'] }, 'npm install dayjs', 'npm run dev']],
    explain: 'Fixing errors one by one would have worked. Asking Git what changed was faster, because the last commit was known to be good. This is the everyday benefit of committing often.',
  },
  {
    id: 'ch-github', letter: 'F', title: 'Complete the GitHub workflow', xp: 180, skills: ['remotes', 'push', 'pull', 'branches'], cmds: ['git remote', 'git push', 'git pull'],
    story: 'Your garden-club project is only on your computer. The team wants it online, and Ana will start adding to it right away.',
    objective: `Create the repository garden-club in the Remote panel, connect it, and push main. Then push a feature branch, open a pull request, merge it, and pull the result.`,
    setup: async (b) => { await committed(b); },
    goals: [
      { id: 'repo', text: 'The remote repository garden-club exists', check: (q) => !!q.hub(KEY) },
      { id: 'push', text: 'main is pushed and tracked', check: (q) => !!q.hub(KEY)?.s.refs['refs/heads/main'] && q.repo(GC).upstream('main')?.remote === 'origin' },
      { id: 'branch', text: 'A feature branch is pushed', check: (q) => q.hub(KEY)?.branches().length > 1 },
      { id: 'pr', text: 'A pull request is merged on the server', check: (q) => q.w.hub.repos[KEY]?.pulls.some((p) => p.state === 'merged') },
      { id: 'pull', text: 'Your local main contains the merge', after: ['pr'], check: (q) => q.pushed(GC, KEY) && q.repo(GC).branch === 'main' },
    ],
    hints: ['Open the Remote tab beside the terminal, choose New repository and name it garden-club. Leave it empty.', `git remote add origin ${URL_}, then git push -u origin main.`, 'git switch -c about, commit something, git push -u origin about. Open and merge the pull request in the Remote tab, then git switch main and git pull.'],
    solutions: [[{ hub: 'create' }, `git remote add origin ${URL_}`, 'git push -u origin main', 'git switch -c about', 'echo "<h1>About</h1>" > about.html', 'git add .', 'git commit -m "Add about page"', 'git push -u origin about', { hub: 'pull', from: 'about' }, { hub: 'merge', n: 1 }, 'git switch main', 'git pull']],
    explain: 'This is the loop that teams repeat all day: branch, commit, push, pull request, merge, pull. The merge happened on the server, so your own main learned about it only when you pulled.',
  },
];
function filesIn(repo, c) { const p = repo.commit(c.parents[0])?.tree ?? {}; return [...new Set([...Object.keys(p), ...Object.keys(c.tree)])].filter((f) => p[f]?.h !== c.tree[f]?.h); }
export { TEAM };
