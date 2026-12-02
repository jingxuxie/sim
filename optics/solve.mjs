import {trace} from './trace.mjs';
import {readFileSync} from 'node:fs';
const {spec,state}=JSON.parse(readFileSync(0,'utf-8'));
process.stdout.write(JSON.stringify(trace(spec,state)));
