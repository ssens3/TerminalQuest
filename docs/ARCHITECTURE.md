# TerminalQuest architecture

TerminalQuest is a static web app (HTML, CSS, vanilla JavaScript modules). There is no build step and no server.
Nothing a learner types reaches the real computer: every command runs against a simulated machine held in memory.

## 1. The idea everything hangs on: one shared world

```
 typed line
    │
    ▼
 parser  ──►  shell (expansion, pipes, redirection, exit codes)
                 │
                 ▼
        command  /  npm engine  /  git engine
                 │  read and write
                 ▼
        ┌──────────────── WORLD ────────────────┐
        │ machines.local   files, processes, env │
        │ hub              simulated GitHub       │
        │ net              hosts, DNS, reachability│
        │ log              every command + result │
        └───────────────────────────────────────┘
                 │  events: fs, proc, git, npm, command
      ┌──────────┼──────────────┬───────────────┐
      ▼          ▼              ▼               ▼
  terminal   visual panels   mission checks   progress + recommendations
```

No engine talks to another directly. They meet in the world:

- `npm install` reads `package.json` **from the filesystem** and writes `node_modules` **to the filesystem**.
- `git status` compares the index with **the same files**, so it notices what npm, `echo >`, or the editor just wrote.
- `npm run dev` looks for `node_modules/.bin/vite`. After a fresh `git clone` it is missing, so the command fails
  the way it does in real life.
- A dev server is a **process** that owns a **port**. `curl`, `lsof`, `kill` and "port already in use" all look at that one record.
- A mission check asks questions of the world ("is there a commit containing `index.html`?"). It never compares typed text.

## 2. State model

```js
World = {
  machines: {
    local: {
      hostname, user, home, os,
      fs:    { t:'d', kids:{ name: node } },     // node = dir | file, with mode, owner, mtime
      procs: [{ pid, name, cmd, user, cwd, port, server, bg }],
      env, globals                                // environment, global npm packages
    }
    // later: remote Linux servers are just more machines
  },
  hub:  { user, auth, repos: { url: { name, owner, repo, about } } },
  net:  { online, hosts: { name: { ip, up, http } } },
  log:  [{ line, code, error, profile, t }]
}
```

A Git repository is stored **on its `.git` directory node** (`node.repo`). Deleting, copying or moving that folder therefore
deletes, copies or moves the repository, as in reality. The readable files inside `.git` (`HEAD`, `config`, `refs/…`) are
written out after each operation so learners can look at them.

```js
repo = {
  objects: { hash: blob | tree | commit },   // hashes are computed the way Git computes them
  refs:    { 'refs/heads/main': hash, 'refs/remotes/origin/main': hash, 'refs/tags/v1': hash },
  head:    { ref } | { hash },               // branch, or detached
  index:   { path: { h, m } },               // the staging area
  conflicts, merge, revert, stash, reflog, config
}
```

The whole world is plain JSON, so saving a sandbox is one `snapshot()` call.

## 3. Folder structure

```
index.html              page shell
css/                    tokens, base, layout, terminal, views
assets/                 fonts and icon (self-hosted)
js/
  app/                  start-up and routing
  navigation/           sidebar and top bar
  components/           DOM helpers, dialogs, editor, terminal workspace
  core/                 world, events, small helpers
  filesystem/           tree storage, paths, globbing
  terminal/             parser, shell, profiles, completion, terminal view, commands/
  npm/                  semver, npm commands, tool simulators (vite, eslint…), node
  git/                  objects, diff, merge, ignore rules, commands, remote
  missions/             scenario engine shared by missions, debugging, challenges and lesson practice
  debugging/ lessons/ exercises/ reference/ gamemodes/   the screens for each mode
  visualizers/          Git graph, file tree, package, network and remote panels
  progress/             progress store, XP, achievements, recommendations
  firebase/             configuration and cloud sync
  data/                 all educational content, no logic
tests/                  run with `npm test`; not needed for hosting
```

Three layers never mix: **engines** (`core … git`) have no DOM access and run in Node for testing; **content** (`data`)
is plain objects; **UI** renders both.

## 4. Terminal simulation

1. **Parse** by profile. Bash, PowerShell and CMD each have their own quoting, escape, variable and separator rules.
2. **Expand**: `~`, variables, `$(…)`, braces, globs. Only Bash expands globs in the shell; Windows commands do it themselves.
3. **Run** pipelines with real exit codes, so `&&`, `||` and `$?` behave.
4. **Look up** the command for the profile. `ls -la` fails in PowerShell, `ls` fails in CMD, and `touch` does not exist in either.

Real-looking output goes in the terminal. Teaching text never does: explanations appear in a separate strip below it, so
learners can tell what a real computer would print.

Commands that delete or overwrite ask first. That question is labelled as a simulator check, because a real shell would not ask.

## 5. Scenario engine

Missions, debugging cases, challenges and lesson practice share one format:

```js
{ id, title, story, setup(b), goals: [{ id, text, check(q) }], hints, solutions: [[…commands]], explain, skills, xp }
```

`check(q)` reads state. `solutions` is used by the tests: every scenario is played from a clean world, by every listed
route, on each test run. Debugging cases add `clues` (evidence that counts as investigating) and a root-cause question.

## 6. Data in Firestore

```
users/{uid}                     display name, createdAt
users/{uid}/data/progress       xp, lessons, missions, cases, challenges, achievements, streak, bookmarks, skills, prefs
users/{uid}/sandboxes/{slot}    one saved world as a JSON string (kept under Firestore's 1 MB document limit)
```

- Guest mode stores the same `progress` object in the browser. Signing in **merges** the two; nothing is lost.
- Merging is per field: sets are united, the larger value wins for counters, the newest wins for preferences.
- `firestore.rules` allows access only where `request.auth.uid == uid`, checks field types and caps document size.
- XP is computed in the browser, so a determined user can edit their own XP. That is acceptable while scores are private.
  A public leaderboard would need server-side validation.

## 7. Limits of the simulation

- JavaScript in learners' files is never executed. `node app.js` reads the file, checks that its imports are installed, prints
  plain `console.log` text and opens the port named in `.listen()`.
- PowerShell passes text through pipes; the real one passes objects.
- The package registry is a small fixed snapshot. Version numbers will age.
- Git covers the everyday commands listed in the reference. Interactive rebase, submodules, hooks and similar are not simulated,
  and say so when typed.
- One simulated computer can be viewed through three shells. A real computer has one operating system.

## 8. Roadmap

| Milestone | Contents | State |
| --- | --- | --- |
| 1 | World, terminal, npm, Git, visualizer, courses 1–8, missions, debugging, challenges, exercises, reference, progress, accounts | done |
| 2 | Linux fundamentals: users, groups, services, logs, `apt`; Linux Playground | next |
| 3 | Bash scripting: conditions, loops, functions; Bash Workshop | |
| 4 | SSH: remote machines, keys, `scp`; Remote Server Lab | |
| 5 | Networking: DNS, routing, firewalls; Network Detective | |
| 6 | Defensive security lab | |
| 7 | Docker and deployment simulator | |

Milestones 2–7 follow the priority order in the second brief. Each adds state to the world that already exists:

- **Linux**: `users`, `groups`, `services` and `journal` on a machine. Files already carry owner, group and mode.
- **Bash scripting**: the parser returns a list of pipelines. Compound commands become a new item type beside them.
- **SSH**: more entries in `machines`. A shell gets a machine instead of always using `local`.
- **Networking**: `net` gains DNS records, routes and firewall rules. `request()` in `terminal/commands/network.js` is the one place that asks.
- **Docker**: images and containers on a machine. Containers own ports the way processes do.
