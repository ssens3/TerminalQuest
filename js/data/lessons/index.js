// Courses and lessons. A lesson has ten parts: concept, purpose, explanation, syntax, examples with expected output,
// common mistakes, practical use, practice and related topics. Expected output is produced live by the simulator.
import { terminal } from './terminal.js';
import { files } from './files.js';
import { techniques } from './techniques.js';
import { npm } from './npm.js';
import { git } from './git.js';
import { github } from './github.js';
import { network } from './network.js';

export const COURSES = [
  { id: 'terminal', n: 1, title: 'Understanding the terminal', about: 'What happens between pressing Enter and seeing an answer.', path: 'beginner', lessons: terminal },
  { id: 'files', n: 2, title: 'Navigation and file management', about: 'Move around, create, copy and delete with confidence.', path: 'beginner', lessons: files },
  { id: 'techniques', n: 3, title: 'Essential terminal techniques', about: 'Combine small commands into useful ones.', path: 'intermediate', lessons: techniques },
  { id: 'npm', n: 4, title: 'Node.js and npm', about: 'Packages, scripts and why npm install comes first.', path: 'beginner', lessons: npm },
  { id: 'git', n: 5, title: 'Working with Git', about: 'Record your work, branch, merge and undo.', path: 'intermediate', lessons: git },
  { id: 'github', n: 6, title: 'GitHub and remote repositories', about: 'Share work and bring in the work of others.', path: 'intermediate', lessons: github },
  { id: 'network', n: 7, title: 'Networking and development environments', about: 'Localhost, ports, requests and settings.', path: 'intermediate', lessons: network.slice(0, -1) },
  { id: 'workflow', n: 8, title: 'Real development workflow', about: 'The whole routine from empty folder to shared project.', path: 'advanced', lessons: network.slice(-1) },
];
for (const c of COURSES) for (const l of c.lessons) l.course = c.id;
export const LESSONS = COURSES.flatMap((c) => c.lessons);
export const lessonById = (id) => LESSONS.find((l) => l.id === id);
