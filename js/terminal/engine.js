// Loads every command and builds shells that know about installed npm tools.
import './commands/files.js';
import './commands/text.js';
import './commands/system.js';
import './commands/network.js';
import './commands/windows.js';
import './commands/help.js';
import '../npm/npm.js';
import '../npm/node.js';
import '../git/commands.js';
import { BINS } from '../npm/bins.js';
import { Shell } from './shell.js';

const runBin = (ctx, name) => { if (BINS[name]) return BINS[name](ctx); ctx.out(`${name} is installed, but the simulator does not run it.\n`); return 0; };
export function createShell(world, io, options) {
  const sh = new Shell(world, io, options);
  sh.runBin = runBin;
  return sh;
}
