// Which command names exist in which shell.
const table = { bash: new Map(), ps: new Map(), cmd: new Map() };
export const ALL = ['bash', 'ps', 'cmd'];

/** define(['bash'], 'ls', run, { kind }) — kind: builtin | program | cmdlet | alias */
export function define(profiles, names, run, meta = {}) {
  for (const p of profiles) for (const name of [names].flat()) table[p].set(name.toLowerCase(), { name, run, kind: 'program', ...meta });
}
export const find = (profile, name) => table[profile].get(profile === 'bash' ? name : name.toLowerCase());
export const names = (profile) => [...table[profile].values()].map((c) => c.name);
export const entries = (profile) => [...table[profile].values()];
/** help.js registers itself here so that the shell can answer --help and /?. */
export let showHelp = () => false;
export const setHelp = (fn) => { showHelp = fn; };
