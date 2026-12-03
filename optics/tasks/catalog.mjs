import {tasks as align} from './align.mjs?v=7';
import {tasks as mounts} from './mounts.mjs?v=7';
import {tasks as polarize} from './polarize.mjs?v=7';
import {tasks as power} from './power.mjs?v=7';
import {tasks as spectra} from './spectra.mjs?v=7';
import {tasks as experiments} from './experiments.mjs?v=7';
import {tasks as assembly} from './assembly.mjs?v=7';

export const names={montana:'Montana Cryostation','atto-free':'attoDRY · Free space','atto-fiber':'attoDRY · Fiber'};
export const levels=['','Single skill','Procedure','Experiment'];
export function tasks(seed=0){
 if(!Number.isSafeInteger(seed)||seed<0||seed>999999)throw Error('Seed must be 0–999999.');
 return [align,mounts,assembly,power,polarize,spectra,experiments].flatMap(make=>make(seed));
}
