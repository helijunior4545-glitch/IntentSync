import {execFileSync} from 'node:child_process';
import {sandboxSession} from '../src/terminal3.mjs';
import {ownerEnrollment} from '../src/owner-enrollment.mjs';

function prompt(label,secret=false){
 if(!process.stdin.isTTY)throw Error('Terminal required');
 process.stderr.write(label);
 try {
  return execFileSync('/bin/bash',['-c',secret?
   'IFS= read -rs value && printf %s "$value"':'IFS= read -r value && printf %s "$value"'],
   {encoding:'utf8',stdio:['inherit','pipe','inherit'],env:{PATH:'/usr/bin:/bin'}});
 } finally {if(secret)process.stderr.write('\n');}
}
const flag=process.argv[2];
const mode=process.argv.length===3&&['--balance','--enroll'].includes(flag)?flag.slice(2):null;
const report=await ownerEnrollment({mode,env:process.env,session:sandboxSession,prompt});
console.log(JSON.stringify({environment:'sandbox',...report}));
if(report.status!=='ok')process.exitCode=1;
