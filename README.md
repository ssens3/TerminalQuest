# TerminalQuest

A learning game for the terminal, npm, Git and GitHub. Learners type real commands on a simulated computer that runs
entirely in the browser. Nothing they type reaches their own machine.

- Plain HTML, CSS and JavaScript modules. No framework, no build step, no paid service.
- Works as a guest. Google sign-in is optional and uses the free Firebase plan.

## Try it on your computer

    npm start        # http://localhost:8000

`npm start` needs Node.js 22 and installs nothing. Opening `index.html` by double-clicking does not work, because browsers
load JavaScript modules only from a web server.

## Put it on GitHub Pages

1. Create a repository and push the contents of this folder to `main`.
2. On GitHub open **Settings → Pages**. Under **Build and deployment** choose **Deploy from a branch**, then `main` and `/ (root)`.
3. After a minute the site is at `https://YOUR-NAME.github.io/REPOSITORY/`.

All paths are relative, so it also works in a subfolder. `.nojekyll` tells GitHub to serve the files unchanged.

## Switch on Google sign-in (optional)

1. In the [Firebase console](https://console.firebase.google.com) create a project. The free Spark plan is enough.
2. **Authentication → Sign-in method**: enable **Google**. Under **Settings → Authorized domains** add `YOUR-NAME.github.io`.
3. **Firestore Database**: create a database in production mode. Replace its rules with the contents of `firestore.rules` and publish.
4. **Project settings → Your apps**: add a web app and copy its configuration into `js/firebase/config.js`.

The configuration values identify your project and may be public. The rules are what protects the data, so do not skip step 3.
Each person can read and write only their own documents.

Guest progress is added to the account at the first sign-in.

## Tests

    npm test

- `differential.test.mjs` runs about 300 command lines in the simulator **and** in real Bash and Git, and compares output,
  exit codes and commit IDs. It is skipped where Git is missing.
- `scenarios.test.mjs` plays every mission, case, challenge, drill and lesson practice by every listed route.
- The rest covers commands in three shells, npm, saving, progress, recommendations and account synchronisation.

## Add content

Everything learners read is in `js/data`. Copy an existing entry, change it, and run the tests.

| To add | Edit |
| --- | --- |
| a lesson | `js/data/lessons/*.js` |
| a mission or challenge | `js/data/missions.js` |
| a debugging case | `js/data/debug-cases.js` |
| a question or drill | `js/data/exercises.js` |
| a command page | `js/data/commands.js` |
| a package | `js/data/packages.js` |

Expected output is never written by hand. Lessons and the reference run their examples in the simulator and show the result.

## State of the project

Working: simulated files, Bash, PowerShell and CMD, npm, Git with a simulated GitHub, Git visualizer, 38 lessons in 8 courses,
12 missions, 6 project challenges, 13 debugging cases, 53 questions, 6 drills, command reference, free play, XP, achievements,
streaks, recommendations, guest mode, account synchronisation.

Not built yet: courses 9 to 14 (Linux administration, Bash scripting with loops and functions, SSH, networking, security,
Docker) and their game modes. `docs/ARCHITECTURE.md` has the design and the order of work.

Fonts: Atkinson Hyperlegible Next and Mono, SIL Open Font License.
