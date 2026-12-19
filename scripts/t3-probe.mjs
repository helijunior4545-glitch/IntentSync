import {sandboxUsage} from '../src/terminal3.mjs';
try{console.log(JSON.stringify(await sandboxUsage()));}catch{console.error('Terminal 3 probe failed; verify SDK, credentials and network.');process.exitCode=1;}
