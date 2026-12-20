import {exportOrgUsage} from '../src/org-usage.mjs';
import {SandboxStageError} from '../src/terminal3.mjs';
if(process.argv.length!==3||process.argv[2]!=='--export'){console.error('Usage: node scripts/t3-org-usage.mjs --export');process.exitCode=2;}
else{const timer=setTimeout(()=>{console.error(JSON.stringify({status:'unconfirmed',diagnostic:'timeout',countsTowardAdoption:false}));process.exit(1);},60000);
 try{console.log(JSON.stringify(await exportOrgUsage()));}catch(e){console.error(JSON.stringify({status:'unconfirmed',diagnostic:e instanceof SandboxStageError?e.stage:'usage_report_unconfirmed',countsTowardAdoption:false}));process.exitCode=1;}finally{clearTimeout(timer);}}
