import { toWindows } from '../filesystem/paths.js';

const short = (cwd, home) => (cwd === home ? '~' : cwd.startsWith(home + '/') ? '~' + cwd.slice(home.length) : cwd);
export const PROFILES = {
  bash: {
    id: 'bash', name: 'Bash', label: 'Bash (Linux, macOS)', windows: false, more: '> ',
    banner: 'Bash 5.2 on a simulated Linux computer. Type help for a list of commands.\n',
    prompt: (sh) => [['green', `${sh.user}@${sh.machine.hostname}`], ['', ':'], ['blue', short(sh.cwd, sh.machine.home)], ['', sh.user === 'root' ? '# ' : '$ ']],
    notes: ['Paths use forward slashes: ~/projects/app', 'Names are case-sensitive: Notes.txt and notes.txt are two files', 'The shell itself expands wildcards such as *.js'],
  },
  ps: {
    id: 'ps', name: 'PowerShell', label: 'Windows PowerShell', windows: true, more: '>> ',
    banner: 'PowerShell 7.5 (simulated). Type help for a list of commands.\n',
    prompt: (sh) => [['', `PS ${toWindows(sh.cwd)}> `]],
    notes: ['Commands are Verb-Noun, such as Get-ChildItem. Short aliases like ls and cat point to them', 'ls exists, but Unix flags such as -la do not', 'Names ignore upper and lower case', '&& needs PowerShell 7 or newer'],
  },
  cmd: {
    id: 'cmd', name: 'CMD', label: 'Command Prompt (CMD)', windows: true, more: 'More? ',
    banner: 'Microsoft Windows [Version 10.0.26100] (simulated)\nType help for a list of commands.\n',
    prompt: (sh) => [['', `${toWindows(sh.cwd)}>`]],
    notes: ['Older commands: dir, type, copy, del', 'Options start with a slash: dir /b', 'Variables look like %USERNAME%'],
  },
};
