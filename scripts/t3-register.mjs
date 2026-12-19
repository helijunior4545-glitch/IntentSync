import {registerIntegrity} from '../src/contract-registration.mjs';
try{
 const [path,digest,version,confirm]=process.argv.slice(2);
 console.log(JSON.stringify(await registerIntegrity({path,digest,version,confirm})));
}catch{console.error('Registration not confirmed. Check tenant, credentials and artifact; reconcile remote state before retrying.');process.exitCode=1;}
