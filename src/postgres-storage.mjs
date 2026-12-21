import {validPilotScope} from './delegated-review.mjs';
import {StorageUnavailable} from './storage-error.mjs';
import {hashWorkspaceKey,newWorkspace,validWorkspaceKey,workspaceUpdate,workspaceView} from './workspaces.mjs';
import {makeReceipt,makeReviewReceipt,verifyReceipt,validReceiptId,reviewCase,sortCases} from './evidence.mjs';

const WORKSPACES='public.intentsync_workspaces';
const RECEIPTS='public.intentsync_receipts';
const PILOTS='public.intentsync_pilot_runs';
const pilotScope=(workspace,key)=>{if(!validPilotScope(workspace,key))throw Error('Invalid pilot scope');};
const FIELDS='id,name,created_at,currency,limit_cents,revision';
const scopeValid=scope=>typeof scope==='string'&&/^(?:[a-f0-9]{64}|workspace-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(scope);
function requireScope(scope){if(!scopeValid(scope))throw Error('Invalid evidence scope');}
const schema=`
 CREATE TABLE IF NOT EXISTS ${WORKSPACES} (
  id uuid PRIMARY KEY, name text NOT NULL, key_hash text UNIQUE NOT NULL,
  created_at text NOT NULL, currency text NOT NULL CHECK(currency IN ('USD','EUR','GBP','JPY','BRL')),
  limit_cents bigint NOT NULL CHECK(limit_cents BETWEEN 1 AND 9007199254740991),
  revision bigint NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991)
 );
 CREATE TABLE IF NOT EXISTS ${RECEIPTS} (
  id uuid PRIMARY KEY, scope text NOT NULL, payload text NOT NULL,
  review_id uuid, created_at text NOT NULL, UNIQUE(scope,review_id)
 );
 CREATE TABLE IF NOT EXISTS ${PILOTS} (
  id text PRIMARY KEY, workspace uuid NOT NULL, status text NOT NULL CHECK(status IN ('pending','completed','unconfirmed')),
  created_at text NOT NULL,payload text NOT NULL
 );
 CREATE INDEX IF NOT EXISTS intentsync_pilot_runs_workspace_idx ON ${PILOTS}(workspace,created_at DESC);
 CREATE INDEX IF NOT EXISTS intentsync_receipts_scope_created_idx ON ${RECEIPTS}(scope,created_at DESC);
`;

// Receipt JSON is stored as text, not jsonb, because the existing checksum binds
// the exact key order. All access paths require the server-derived scope.
export function createPostgresStorage({url,poolFactory,now=Date.now,retryMs=5000,log=()=>console.warn('IntentSync: configured PostgreSQL unavailable; preview-only mode')}={}){
 let pool,initialised=false,pending,retryAfter=0,reported=false;
 const unavailable=()=>({available:false,status:'unavailable',diagnostic:'workspace_storage_unavailable',backend:'postgresql'});
 function failure(){initialised=false;retryAfter=now()+retryMs;if(!reported){log();reported=true;}return new StorageUnavailable();}
 async function getPool(){
  if(!pool){
   if(typeof url!=='string'||!/^postgres(?:ql)?:\/\//.test(url))throw Error('Invalid database URL');
   const options={connectionString:url,max:4,connectionTimeoutMillis:4000,idleTimeoutMillis:15000,statement_timeout:5000,query_timeout:6500,application_name:'intentsync'};
   // No insecure TLS override. Honor the managed URL's transport/TLS settings.
   pool=poolFactory?await poolFactory(options):new (await import('pg')).default.Pool(options);
   pool.on('error',()=>failure());
  }
  return pool;
 }
 async function tx(fn){
  let client;try{
   client=await (await getPool()).connect();
   await client.query('BEGIN');
   const result=await fn(client);
   await client.query('COMMIT');
   client.release();return result;
  }catch(error){
   if(client){try{await client.query('ROLLBACK');client.release();}catch{client.release(true);}}
   throw error;
  }
 }
 async function initialize(){
  await tx(async client=>{
   await client.query("SELECT pg_advisory_xact_lock(714290013, 1)");
   await client.query(schema);
  });
  initialised=true;
 }
 async function probe(){
  if(!initialised)await initialize();
  const p=await getPool();
  // An actual write command that matches no rows proves the database is not
  // read-only. Confirm required SELECT/INSERT/UPDATE privileges as well.
  const {rows:[r]}=await p.query(`WITH write_probe AS (
   UPDATE ${WORKSPACES} SET revision=revision WHERE false RETURNING revision
  ) SELECT
   has_table_privilege('${WORKSPACES}','SELECT') AND has_table_privilege('${WORKSPACES}','INSERT') AND
   has_table_privilege('${WORKSPACES}','UPDATE') AND has_table_privilege('${RECEIPTS}','SELECT') AND
   has_table_privilege('${RECEIPTS}','INSERT') AND has_table_privilege('${PILOTS}','SELECT') AND
   has_table_privilege('${PILOTS}','INSERT') AND has_table_privilege('${PILOTS}','UPDATE') AS writable`);
  if(r?.writable!==true)throw Error('Required storage privileges unavailable');
  reported=false;retryAfter=0;
  return {available:true,status:'ready',backend:'postgresql'};
 }
 async function report(){
  if(now()<retryAfter)return unavailable();
  if(!pending)pending=probe().catch(()=>{failure();return unavailable();}).finally(()=>{pending=null;});
  return pending;
 }
 async function requireReady(){if(!(await report()).available)throw new StorageUnavailable();return store;}
 async function query(sql,params=[]){try{return await (await getPool()).query(sql,params);}catch{throw failure();}}
 const store={
  async getPilotRun(workspace,key){pilotScope(workspace,key);const r=await query(`SELECT payload FROM ${PILOTS} WHERE workspace=$1 AND id=$2`,[workspace,key]);return r.rows[0]?JSON.parse(r.rows[0].payload):null;},
  async listPilotRuns(workspace){pilotScope(workspace,'0'.repeat(64));const r=await query(`SELECT payload FROM ${PILOTS} WHERE workspace=$1 ORDER BY created_at DESC,id LIMIT 50`,[workspace]);return r.rows.map(row=>JSON.parse(row.payload));},
  async claimPilotRun(workspace,key,payload){pilotScope(workspace,key);const r=await query(`INSERT INTO ${PILOTS}(id,workspace,status,created_at,payload) VALUES($1,$2,'pending',$3,$4) ON CONFLICT(id) DO NOTHING`,[key,workspace,payload.createdAt,JSON.stringify(payload)]);return r.rowCount===1;},
  async finishPilotRun(workspace,key,payload){pilotScope(workspace,key);if(!['completed','unconfirmed'].includes(payload.status))throw Error('Invalid pilot state');const r=await query(`UPDATE ${PILOTS} SET status=$1,payload=$2 WHERE workspace=$3 AND id=$4 AND status='pending'`,[payload.status,JSON.stringify(payload),workspace,key]);return r.rowCount===1;},
  async auditPilotRun(workspace,key,payload){pilotScope(workspace,key);const r=await query(`UPDATE ${PILOTS} SET payload=$1 WHERE workspace=$2 AND id=$3 AND status='completed'`,[JSON.stringify(payload),workspace,key]);return r.rowCount===1;},

  async get(id){const r=await query(`SELECT ${FIELDS} FROM ${WORKSPACES} WHERE id=$1`,[id]);return workspaceView(r.rows[0]);},
  async create(input){
   const {name,policy,id,accessKey}=newWorkspace(input);let row;
   try{
    row=await tx(async client=>{
     await client.query('SELECT pg_advisory_xact_lock(714290013, 2)');
     const r=await client.query(`INSERT INTO ${WORKSPACES}(id,name,key_hash,created_at,currency,limit_cents,revision)
      SELECT $1,$2,$3,$4,$5,$6,1 WHERE (SELECT count(*) FROM ${WORKSPACES})<5000 RETURNING ${FIELDS}`,
      [id,name,hashWorkspaceKey(accessKey),new Date().toISOString(),policy.currency,policy.limitCents]);
     return r.rows[0];
    });
   }catch{throw failure();}
   if(!row)throw Error('Workspace capacity reached');
   return {workspace:workspaceView(row),accessKey};
  },
  async restore(input){if(!validWorkspaceKey(input))return null;const r=await query(`SELECT ${FIELDS} FROM ${WORKSPACES} WHERE key_hash=$1`,[hashWorkspaceKey(input.accessKey)]);return workspaceView(r.rows[0]);},
  async update(id,input){const policy=workspaceUpdate(input);const r=await query(`UPDATE ${WORKSPACES} SET currency=$1,limit_cents=$2,revision=revision+1 WHERE id=$3 AND revision=$4 RETURNING ${FIELDS}`,[policy.currency,policy.limitCents,id,input.revision]);return workspaceView(r.rows[0]);}
 };
 async function insert(receipt,scope){requireScope(scope);await query(`INSERT INTO ${RECEIPTS}(id,scope,payload,review_id,created_at) VALUES($1,$2,$3,$4,$5)`,[receipt.id,scope,JSON.stringify(receipt),receipt.reviewId||null,receipt.timestamp]);return receipt;}
 return {report,requireReady,
  async record(result,mode,scope){return insert(makeReceipt(result,mode),scope);},
  async recordReview(input,scope){return insert(makeReviewReceipt(input),scope);},
  async retrieve(id,scope){requireScope(scope);if(!validReceiptId(id))throw Error('Invalid receipt ID');const r=await query(`SELECT payload FROM ${RECEIPTS} WHERE scope=$1 AND id=$2`,[scope,id]);if(!r.rows[0])throw Error('Receipt not found');return verifyReceipt(id,JSON.parse(r.rows[0].payload));},
  async listReviewCases(scope){requireScope(scope);const r=await query(`SELECT id,payload FROM ${RECEIPTS} WHERE scope=$1 AND review_id IS NOT NULL ORDER BY created_at DESC,id`,[scope]);const cases=[];for(const row of r.rows){try{const item=reviewCase(verifyReceipt(row.id,JSON.parse(row.payload)));if(item)cases.push(item);}catch{/* Do not promote corrupted receipts to cases. */}}return sortCases(cases);},
  async close(){if(pool)await pool.end();}
 };
}
