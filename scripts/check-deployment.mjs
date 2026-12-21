import {deploymentReport} from '../src/deployment.mjs';
import {releaseInfo} from '../src/release-info.mjs';
const report=deploymentReport(process.env,await releaseInfo());
console.log(JSON.stringify(report));
if(report.blockers.length)process.exitCode=1;
