const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const state={workspace:null,summary:null,cases:[],current:null,busy:false,view:'review',integration:null,selectedReceipt:null,scopeEpoch:0,owner:null,ownerRequest:0,caseRequest:0,keyPending:false};
const views={review:'Review desk',cases:'Case inbox',evidence:'Evidence',trust:'Trust Center',settings:'Workspace'};
const caseStatuses={rejected:'Rejected',exception_pending:'Exception pending',finance_pending:'Finance review pending'};
const routes={reject_request:'Reject request',escalate_exception:'Escalate exception',queue_for_finance_review:'Recommend finance review'};
const decisions={blocked:'Blocked by policy',review_required:'Exception review required',eligible_for_review:'Eligible for finance review'};
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const setText=(sel,text)=>{$(sel).textContent=text;};
const show=(sel,yes)=>$(sel).classList.toggle('hidden',!yes);
const statusText=(sel,text,tone='')=>{const e=$(sel);e.textContent=text;e.classList.remove('good','warn','bad');if(tone)e.classList.add(tone);};
const money=(minor,currency)=>new Intl.NumberFormat('en-US',{style:'currency',currency}).format(minor/(currency==='JPY'?1:100));
const line=(label,value,cls)=>{const el=node('div',undefined,'line');el.append(node('span',label),node('strong',value,cls));return el;};
const details=(label,value)=>{const d=node('details');d.append(node('summary',label),node('pre',JSON.stringify(value,null,2)));return d;};
const button=(text,cls,fn)=>{const b=node('button',text,'button '+cls);b.type='button';b.addEventListener('click',fn);return b;};
const empty=(text)=>node('div',text,'empty compact');
function alert(text,error=false){const a=$('#app-alert');a.textContent=text;a.className='alert'+(error?' error':'');}
function clearAlert(){show('#app-alert',false);}
async function api(url,body){const opts={cache:'no-store',...(body!==undefined?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})};const r=await fetch(url,opts);const d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');return d;}
function setBusy(busy){state.busy=busy;show('#busy-indicator',busy);document.body.classList.toggle('working',busy);$('#main').setAttribute('aria-busy',String(busy));}
async function action(fn){if(state.busy)return;setBusy(true);clearAlert();try{await fn();}catch(e){alert(e.message||'Request failed',true);}finally{setBusy(false);}}
// Keep DOM/tab order aligned with the visual reading order after a breakpoint
// change. Moving the existing nodes preserves the form values and receipt view.
const compactLayout=matchMedia('(max-width:820px), (pointer:coarse) and (max-width:1000px) and (max-height:540px)');
function arrangePanelColumns(){
 const active=document.activeElement;
 const [reviewPrimary,reviewSecondary]=$$('.review-layout > .panel-column');
 const compact=compactLayout.matches;
 reviewPrimary.append($('.compose-panel'),$(compact?'.decision-panel':'.policy-card'));
 reviewSecondary.append($(compact?'.policy-card':'.decision-panel'),$('.evidence-card'));
 if(active&&active!==document.body&&active.isConnected&&active!==document.activeElement)active.focus({preventScroll:true});
}
arrangePanelColumns();compactLayout.addEventListener('change',arrangePanelColumns);
function viewFromHash(){const part=location.hash.slice(1);return Object.hasOwn(views,part)?part:'review';}
function navigate(view,{historyMode='push',refresh=true,scroll=true}={}){
 if(!Object.hasOwn(views,view))return;
 if(state.keyPending&&view!=='settings'){alert('Save your workspace access key before leaving this page.',true);return;}
 if(view!=='trust')stopWatch();
 const changed=state.view!==view;state.view=view;
 for(const key of Object.keys(views))show('#view-'+key,key===view);
 $$('nav button[data-view]').forEach(b=>{if(b.dataset.view===view)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
 setText('#view-label',views[view]);document.title='IntentSync — '+views[view];
 if(historyMode==='push'&&location.hash!=='#'+view)history.pushState(null,'','#'+view);
 if(historyMode==='replace'&&location.hash!=='#'+view)history.replaceState(null,'','#'+view);
 if(refresh&&(view==='cases'||view==='evidence'))refreshCases();
 if(refresh&&view==='trust')enterTrust();
 if(changed&&scroll)window.scrollTo({top:0,behavior:'instant'});
}
$$('[data-view]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.view)));
window.addEventListener('popstate',()=>{if(state.keyPending&&viewFromHash()!=='settings'){navigate('settings',{historyMode:'replace',refresh:false});alert('Save your workspace access key before leaving this page.',true);}else navigate(viewFromHash(),{historyMode:'none'});});
window.addEventListener('hashchange',()=>{if(viewFromHash()!==state.view){if(state.keyPending){navigate('settings',{historyMode:'replace',refresh:false});alert('Save your workspace access key before leaving this page.',true);}else navigate(viewFromHash(),{historyMode:'none'});}});
window.addEventListener('beforeunload',e=>{if(state.keyPending){e.preventDefault();e.returnValue='';}});
function tab(which,{focus=false}={}){for(const value of ['intent','structured']){const b=$('#tab-'+value);b.setAttribute('aria-selected',String(which===value));b.tabIndex=which===value?0:-1;show('#input-'+value,which===value);if(focus&&which===value)b.focus();}}
$('#tab-intent').onclick=()=>tab('intent');$('#tab-structured').onclick=()=>tab('structured');
$('.tabs').addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const current=$('#tab-intent').getAttribute('aria-selected')==='true'?'intent':'structured';tab(e.key==='Home'?'intent':e.key==='End'?'structured':current==='intent'?'structured':'intent',{focus:true});});
function steps(stage){
 ['intent','policy','confirm','evidence'].forEach((id,i)=>{const e=$('#step-'+id);e.className='step'+(i<stage?' done':i===stage?' active':'');e.querySelector('.step-symbol').textContent=i<stage?'✓':String(i+1);if(i===stage)e.setAttribute('aria-current','step');else e.removeAttribute('aria-current');});
 statusText('#review-status',['Awaiting input','Clarification','Awaiting confirmation','Recording','Recorded'][stage]||'Awaiting input',stage===4?'good':stage===2?'warn':'');
}
function revealPanel(id,view){if(state.view!==view)return;const panel=$(id);if(compactLayout.matches){panel.focus({preventScroll:true});panel.scrollIntoView({block:'start',behavior:'instant'});}}
function resetReview(){state.current=null;intro();state.selectedReceipt=null;$('#review').replaceChildren(scenarios);$('#latest-evidence').className='empty compact';$('#latest-evidence').replaceChildren(document.createTextNode('A confirmed review creates an application receipt.'));$('#evidence').replaceChildren(empty('Select a receipt to inspect its contents.'));$('#reason-result').replaceChildren();setText('#structured-status','');steps(0);}
function applyWorkspace(workspace){state.workspace=workspace;show('#workspace-next',!!workspace&&!state.keyPending);const p=workspace?.policy;setText('#workspace-name',workspace?.name||'Guest workspace');$('.workspace-selector').title=workspace?.name||'Guest workspace';setText('#workspace-type',workspace?'Access-key workspace':'Session only');setText('#workspace-initial',(workspace?.name||'I').slice(0,1).toUpperCase());setText('#open-workspace',workspace?'Workspace settings':'Open workspace');$('#workspace-button').setAttribute('aria-label',workspace?'Workspace settings':'Open workspace');setText('#case-scope',workspace?.name||'Guest session only');setText('#policy-caption',p?'Workspace policy · revision '+p.revision:'Guest-supplied policy');const ps=$('#policy-summary');ps.replaceChildren(line('Policy source',p?'Workspace configured':'Visitor supplied'),line('Currency',p?.currency||'Request currency'),line('Review limit',p?money(p.limitCents,p.currency):'Request supplied'),line('Invoice / vendor flags','Self-declared'));const wd=$('#workspace-details');wd.replaceChildren(line('Name',workspace?.name||'Guest workspace'),line('Access',workspace?'Workspace access key':'Temporary session'),line('Data owner session','See Trust & agents'));show('#leave-workspace',!!workspace);$('#policy-fields').disabled=!p;$('#review-limit').readOnly=!!p;$('#review-currency').disabled=!!p;if(p){$('#review-limit').value=p.limitCents;$('#review-currency').value=p.currency;const f=$('#policy-form');f.elements.currency.value=p.currency;f.elements.limit.value=p.limitCents;setText('#policy-status','Revision '+p.revision+' · server-enforced');}else{setText('#policy-status','Open a workspace to edit its policy.');}}
function renderSummary(d){state.summary=d;applyWorkspace(d.workspace);intro();activity(d);updateConversion();const t=d.caseTotals,available=d.storage?.available!==false;show('#storage-alert',!available);setText('#metric-recorded',t?.recorded??'—');setText('#metric-exceptions',t?.exceptionPending??'—');setText('#metric-terminal',t?.terminal3??'—');setText('#case-count',t?.recorded??'—');setText('#analytics-local',t?.local??'—');setText('#analytics-remote',t?.terminal3??'—');$('#create-form button').disabled=!available||state.keyPending;$('#restore-form button').disabled=!available||state.keyPending;$('#leave-workspace').disabled=state.keyPending;if(!available){$('#policy-fields').disabled=true;setText('#policy-status','Persistent storage is unavailable.');if(d.workspaceUnavailable){setText('#workspace-name','Workspace unavailable');setText('#workspace-type','Storage offline');show('#leave-workspace',true);}}if(d.integration||!state.integration&&!checking)renderIntegration(d.integration);if(state.current?.workflow.status==='awaiting_confirmation')renderReview(state.current.plan,state.current.workflow);}
async function refreshSummary(){const epoch=state.scopeEpoch;try{const report=await api('/api/workspace');if(epoch===state.scopeEpoch)renderSummary(report);}catch(e){alert('Workspace status unavailable. '+e.message,true);}}
function caseRow(item){
 const tr=node('tr'),a=node('td');a.dataset.label='Request';a.append(node('strong',money(item.amountCents,item.currency)),node('small',item.id.slice(0,8)));
 const values=[['Status',caseStatuses[item.status]||item.status],['Runtime',item.runtime==='terminal3_sandbox'?'Terminal 3':'Local'],['Recorded',new Date(item.createdAt).toLocaleDateString('en-US')]];
 tr.append(a);for(const [label,value] of values){const cell=node('td',value);cell.dataset.label=label;tr.append(cell);}
 const td=node('td');td.dataset.label='Evidence';const receipt=button('Receipt','subtle',()=>openReceipt(item.receiptId));receipt.setAttribute('aria-label','Inspect receipt '+item.receiptId.slice(0,8));td.append(receipt);tr.append(td);return tr;
}
function renderCases(){
 const area=$('#cases'),filter=$('#case-filter').value,rows=state.cases.filter(c=>filter==='all'||c.status===filter);
 const totals=new Map();
 for(const item of rows){
  if(!['exception_pending','finance_pending'].includes(item.status))continue;
  totals.set(item.currency,(totals.get(item.currency)??0n)+BigInt(item.amountCents));
 }
 const amounts=Array.from(totals,([currency,sum])=>{
  const scale=currency==='JPY'?1n:100n;
  return currency+' '+(sum/scale).toLocaleString('en-US')+(scale===1n?'':'.'+String(sum%scale).padStart(2,'0'));
 });
 setText('#pending-total',amounts.length?'Pending in this view · '+amounts.join(' / '):'No pending value in this view');
 if(!rows.length)area.replaceChildren(empty('No cases match this view.'));else{
  const t=node('table'),thead=node('thead'),tr=node('tr');t.setAttribute('aria-label','Recorded cases');['Request','Status','Runtime','Recorded','Evidence'].forEach(v=>{const th=node('th',v);th.scope='col';tr.append(th);});thead.append(tr);
  const b=node('tbody');rows.forEach(item=>b.append(caseRow(item)));t.append(thead,b);area.replaceChildren(t);
 }
 const receipts=$('#receipts');receipts.className='';receipts.replaceChildren();if(!state.cases.length)receipts.append(empty('No receipts yet.'));
 for(const item of state.cases){const b=node('button',undefined,'receipt-item');b.type='button';b.dataset.receiptId=item.receiptId;if(state.selectedReceipt?.id===item.receiptId)b.setAttribute('aria-current','true');b.append(node('strong',money(item.amountCents,item.currency)+' · '+(caseStatuses[item.status]||item.status)),node('small',new Date(item.createdAt).toLocaleString('en-US')+' · '+item.receiptId.slice(0,8)));b.onclick=()=>openReceipt(item.receiptId);receipts.append(b);}
}
async function refreshCases(){
 const epoch=state.scopeEpoch,request=++state.caseRequest;
 try{const d=await api('/api/review/cases');if(epoch===state.scopeEpoch&&request===state.caseRequest){state.cases=d.cases;renderCases();}}
 catch{if(epoch===state.scopeEpoch&&request===state.caseRequest){setText('#pending-total','');$('#cases').replaceChildren(empty('Case ledger unavailable.'));$('#receipts').replaceChildren(empty('Receipt storage unavailable.'));}}
}
$('#case-filter').onchange=renderCases;
$('#open-exceptions').onclick=()=>{
 $('#case-filter').value='exception_pending';
 renderCases();
 navigate('cases');
};
function download(receipt){const a=node('a','Download JSON receipt','button secondary');a.href='/api/evidence/'+receipt.id;a.download='intentsync-review-'+receipt.id+'.json';return a;}
function showReceipt(r,target=$('#evidence')){state.selectedReceipt=r;$$('.receipt-item').forEach(b=>{if(b.dataset.receiptId===r.id)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');});target.replaceChildren(node('h3','Review recorded','good'),line('Runtime',r.outcome.runtime==='local'?'Local deterministic':'Terminal 3 sandbox'),line('Decision',decisions[r.outcome.decision]),line('Recommended route',routes[r.outcome.route]),line('Policy source',r.policySource==='workspace_configured'?'Workspace policy · revision '+r.policyRevision:'Visitor supplied'),line('Contract executed',r.outcome.contractExecuted?'Yes':'No'),line('Internal case recorded',r.internalCaseRecorded?'Yes':'No'),line('Money transferred','No'),line('External queue updated','No'),node('p','Application checksum; not an independent attestation, private-data guarantee or payment authorization.','muted'));if(r.outcome.contract)target.append(line('Contract version',r.outcome.contract.version),line('Registered WASM verified',r.outcome.registeredArtifactVerified?'Yes':'Not verified'));target.append(download(r),details('Inspect receipt',r));}
async function openReceipt(id){await action(async()=>{navigate('evidence');const receipt=await api('/api/evidence/'+id);showReceipt(receipt);revealPanel('#receipt-panel','evidence');});}
const scenarios=$('.scenarios');
function updateConversion(){
 const {amount,limit,currency}=$('#payment').elements;
 setText('#conversion',money(amount.value,currency.value)+' requested · '+money(limit.value,currency.value)+' limit');
}
$('#payment').addEventListener('input',updateConversion);
updateConversion();

function decisionBrief(f,route){
 const diff=f.amountCents-f.limitCents;
 const missing=[!f.invoiceVerified&&'invoice',!f.vendorVerified&&'vendor'].filter(Boolean);
 const brief=node('div',undefined,'brief');
 const percentage=new Intl.NumberFormat('en-US',{style:'percent',maximumFractionDigits:2}).format(Math.abs(diff)/f.limitCents);
 const comparison=diff===0?'Exactly at the limit':money(Math.abs(diff),f.currency)+' '+(diff>0?'above':'below')+' the limit'+(percentage==='0%'?'':' ('+percentage+')');
 brief.append(node('strong',money(f.amountCents,f.currency)),node('span',comparison,diff>0?'warn':'good'));
 const meter=node('progress');
 meter.max=Math.max(f.amountCents,f.limitCents);
 meter.value=Math.min(f.amountCents,f.limitCents);
 meter.setAttribute('aria-label',diff>0?'Share covered by the limit':'Share of limit used');
 meter.className=diff>0?'over':'';
 brief.append(meter,node('p',missing.length?'Missing '+missing.join(' and ')+' verification. Request evidence before resubmitting.':
  diff>0?'Both checks are declared complete. The excess requires an exception review.':
  'Both checks are declared complete and the amount is within policy. Finance can review the request.'));
 brief.append(line('Recommended route',routes[route]));
 return brief;
}

function returnPlan(status){
 return action(async()=>{
  const {plan,workflow}=state.current;
  const result=await api('/api/review/return',{id:workflow.id,planDigest:plan.digest,status});
  renderReview(plan,result);
 });
}
function revise(f){
 tab('structured');
 const fields=$('#payment').elements;
 fields.amount.value=f.amountCents;
 if(!state.workspace?.policy){
  fields.currency.value=f.currency;
  fields.limit.value=f.limitCents;
 }
 fields.invoice.checked=f.invoiceVerified;
 fields.vendor.checked=f.vendorVerified;
 updateConversion();
 fields.amount.focus();
}

function renderReview(plan,workflow){state.current={plan,workflow};intro();const review=$('#review');review.replaceChildren(node('h3',decisions[plan.decision],('decision-label '+(plan.decision==='blocked'?'bad':plan.decision==='review_required'?'warn':'good'))));const f=plan.input;review.append(decisionBrief(f,workflow.route));
 const checks=node('details');
 checks.append(node('summary','Review inputs and checks'),line('Requested amount',money(f.amountCents,f.currency)),line('Policy limit',money(f.limitCents,f.currency)),line('Policy source',plan.policySource==='workspace_configured'?'Workspace revision '+plan.policyRevision:'Visitor supplied'),line('Invoice verification',f.invoiceVerified?'Pass':'Fail',f.invoiceVerified?'good':'bad'),line('Vendor verification',f.vendorVerified?'Pass':'Fail',f.vendorVerified?'good':'bad'),line('Amount within limit',f.amountCents<=f.limitCents?'Pass':'Fail',f.amountCents<=f.limitCents?'good':'bad'),details('Inspect compiled plan',plan));review.append(checks);
 if(['declined','clarification_requested'].includes(workflow.status)){
  const clarify=workflow.status==='clarification_requested';
  steps(clarify?1:0);
  statusText('#review-status',clarify?'Needs clarification':'Declined','warn');
  const note=node('div',undefined,'banner');
  note.append(node('p','Closed for this session. No receipt or payment was created.'));
  if(clarify){
   const questions=[];
   if(!f.vendorVerified)questions.push('Can you provide vendor verification?');
   if(!f.invoiceVerified)questions.push('Can you confirm the invoice?');
   if(f.amountCents>f.limitCents)questions.push('What justifies exceeding the limit by '+money(f.amountCents-f.limitCents,f.currency)+'?');
   note.append(node('strong','Share this question manually'),node('p',questions.join(' ')||'Can you confirm the amount and supporting evidence?'));
  }
  note.append(button('Revise request','secondary',()=>revise(f)));
  review.append(note);
  return;
 }
 if(workflow.status==='completed'){review.append(node('p','Confirmed and recorded. No payment authorized.','result'));review.append(button('View decision receipt','primary',()=>openReceipt(workflow.receipt.id)));
 const latest=$('#latest-evidence');latest.className='';latest.replaceChildren(line('Decision',decisions[workflow.receipt.outcome.decision]),line('Runtime',workflow.receipt.outcome.runtime==='local'?'Local':'Terminal 3 sandbox'),button('Inspect receipt','secondary',()=>openReceipt(workflow.receipt.id)));showReceipt(workflow.receipt);steps(4);refreshSummary();refreshCases();return;}
 if(workflow.status==='failed'){review.append(node('p',workflow.failure,'bad'));steps(2);statusText('#review-status','Not recorded','bad');return;}
 if(workflow.status==='executing'){review.append(node('p','Execution in progress. Refresh to check the result.'));steps(3);return;}
 steps(2);if(state.summary?.storage?.available===false){statusText('#review-status','Preview only','warn');review.append(node('p','Preview only. Confirmation requires writable storage so the outcome can be recorded.','warn'));return;}const box=node('div',undefined,'banner');box.append(node('p','Confirm this exact plan to record the policy decision. This does not authorize a payment.'));const actions=node('div',undefined,'actions');actions.append(button('Confirm local review','primary',()=>complete('local')));if(workflow.sandboxAvailable){actions.append(button('Confirm in Terminal 3','secondary',()=>complete('terminal3')));box.append(node('p','Terminal 3 mode submits synthetic facts under the service identity, not your DID.','muted'));}else{box.append(node('p','Remote public review contract is not configured. Local mode is available and never claims confidential execution.','muted'));}box.append(actions);
 const alternatives=node('div',undefined,'actions');
 alternatives.append(button('Request clarification','secondary',()=>returnPlan('clarification_requested')),
  button('Decline plan','subtle bad',()=>returnPlan('declined')));
 box.append(alternatives,node('p','Either option closes this plan in your session without a receipt. No message is sent.','muted'));
 review.append(box);}
async function complete(mode){await action(async()=>{if(!state.current)return;const {plan,workflow}=state.current;steps(3);try{const result=await api('/api/review/finalize',{id:workflow.id,planDigest:plan.digest,confirm:true,mode});renderReview(plan,result);revealPanel('#review-panel','review');}catch(error){try{const current=await api('/api/review/current');if(current.workflow?.id!==workflow.id||current.plan?.digest!==plan.digest)throw Error('Review state changed');renderReview(current.plan,current.workflow);}catch{state.current=null;$('#review .banner')?.remove();$('#review').append(node('p','Review status is unconfirmed. Reload and reconcile the result before attempting another confirmation.','warn'));statusText('#review-status','Status unconfirmed','warn');}throw error;}});}
function renderIntent(d){const result=$('#reason-result');result.replaceChildren();if(d.state==='unsupported'){result.append(node('p','This workspace supports payment reviews only.','bad'));steps(0);return;}if(d.questions?.length){steps(1);result.append(node('h3','Clarification required'));const f=node('form');for(const q of d.questions){const label=node('label',q.question),field=node(q.field==='currency'||q.field.endsWith('Verified')?'select':'input');field.name=q.field;field.required=true;if(field.tagName==='SELECT'){for(const v of ['',...(q.field==='currency'?['USD','EUR','GBP','JPY','BRL']:['true','false'])]){const option=node('option',v===''?'Select answer':v==='true'?'Yes':v==='false'?'No':v);option.value=v;field.append(option);}}else{field.type='number';field.min='1';field.step='1';}label.append(field);f.append(label);}const b=node('button','Continue review','button primary');f.append(b);f.onsubmit=e=>{e.preventDefault();action(async()=>{const answers=Object.fromEntries([...new FormData(f)].map(([k,v])=>[k,k==='currency'?v:k.endsWith('Verified')?v==='true':Number(v)]));renderIntent(await api('/api/clarify',answers));});};result.append(f);return;}if(d.plan&&d.workflow){result.append(node('p','Intent compiled. Verify the extracted facts.','good'));renderReview(d.plan,d.workflow);revealPanel('#review-panel','review');}}
$('#example').onclick=()=>{const p=state.workspace?.policy;$('#request').value=p?`Review a ${p.currency} payment of ${money(p.limitCents,p.currency)}. The invoice and vendor are verified.`:'Review a USD 12,000 payment against a USD 10,000 policy limit. The invoice and vendor are verified.';};
$('#reason').onsubmit=e=>{e.preventDefault();action(async()=>{resetReview();setText('#reason-result','Compiling intent…');try{renderIntent(await api('/api/reason',{intent:$('#request').value}));}catch(err){setText('#reason-result',err.message);}});};
$('#payment').onsubmit=e=>{e.preventDefault();const form=e.currentTarget;action(async()=>{resetReview();const f=new FormData(form);const p=state.workspace?.policy;const data=await api('/api/payment-review',{amountCents:Number(f.get('amount')),limitCents:p?.limitCents??Number(f.get('limit')),currency:p?.currency??f.get('currency'),invoiceVerified:f.has('invoice'),vendorVerified:f.has('vendor')});const {workflow,readiness,...plan}=data;renderReview(plan,workflow);setText('#structured-status','Review compiled.');revealPanel('#review-panel','review');});};
$('#sample-preview').onclick=()=>preview('over');
for(const demo of $$('[data-demo]'))demo.onclick=()=>preview(demo.dataset.demo);
function preview(kind){
 if(state.busy)return;
 tab('structured');const f=$('#payment'),p=state.workspace?.policy,limit=p?.limitCents??1000000;
 if(!p){f.elements.limit.value=limit;f.elements.currency.value='USD';}
 const amount=kind!=='over'?Math.max(1,Math.floor(limit*0.8)):limit<Number.MAX_SAFE_INTEGER?Math.min(Number.MAX_SAFE_INTEGER,limit+Math.max(1,Math.floor(limit/5))):limit;
 f.elements.amount.value=String(amount);f.elements.invoice.checked=true;f.elements.vendor.checked=kind!=='vendor';updateConversion();f.requestSubmit();
};
function intro(){
 const landing=!state.current&&!state.workspace;
 show('#start-here',landing);
 show('#resume',!landing);
 const sample=$('#sample-preview');
 if(landing)$('#start-here .actions').prepend(sample);
 else $('#resume').append(sample);
 sample.firstChild.textContent=landing?'Try a free review ':'Preview sample ';
}
function activity(report){
 const totals=report.caseTotals;
 $('#metric-recorded').toggleAttribute('data-empty',totals?.recorded===0);
 setText('#activity-scope',report.workspace?'This workspace':'This session');
 const current=state.current?.workflow.status==='awaiting_confirmation';
 setText('#receipt-hint',!totals?'Receipt storage is unavailable.':totals.recorded?
  'Inspect the decision, policy and runtime behind each receipt.':
  current?'Your review is ready. Confirm it to create your first receipt.':
  'Try a fictional invoice and confirm the review to create your first receipt.');
 show('#inspect-receipts',!!totals?.recorded);
 show('#first-review',!totals?.recorded);
 setText('#first-review',current?'Continue review':!totals?'Preview a sample':'Try a free review');
}
$('#first-review').onclick=()=>{
 if(state.busy)return;
 navigate('review');
 if(state.view!=='review')return;
 if(state.current?.workflow.status==='awaiting_confirmation')$('#review-panel').scrollIntoView();
 else preview('over');
};
function pilotStats(stats){
 const panel=$('#pilot-stats');
 panel.replaceChildren();
 show('#pilot-stats',!!state.workspace);
 if(!state.workspace)return;
 if(!stats){panel.append(node('p','Pilot evidence unavailable.'));return;}
 panel.append(node('h3','Matched sandbox activity'),
  node('p','Latest '+stats.windowSize+' workspace attempts (up to 50). Fictional reviews matched to the activity log.'),
  line('Delegated reviews',stats.matched),line('Distinct owner DIDs',stats.ownerCount),
  line('Owners with multiple reviews',stats.repeatOwners),line('Distinct agent DIDs',stats.agentCount));
}
let checking,expiryTimer;
function connection(report){
 clearTimeout(expiryTimer);
 const connected=report?.status==='connected'&&report.serviceAuthenticated&&report.trustAnchorVerified;
 setText('#connection-title',connected?'Service connected':report?'Service check incomplete':'Checking the service…');
 setText('#connection-copy',connected?
  'The service can reach Terminal 3. Only fictional data is allowed.'+(report.mapAclVerified?'':' Independent verification of map permissions is pending.'):
  'Local reviews are available without a Terminal 3 account. Private data stays disabled.');
 const strip=$('#proof-strip');
 strip.replaceChildren();
 for(const [key,label] of [['trustAnchorVerified','Trust anchor'],['registeredArtifactVerified','Registered contract'],['mapActive','Private map active'],['agentIdentityVerified','Agent identity']]){
  if(report?.[key]===true)strip.append(node('span','✓ '+label,'tag good'));
 }
 setText('#checked-time',report?'Checked '+new Date(report.checkedAt).toLocaleString()+' · Read-only · Shared service snapshot':'');
 if(report?.expiresAt)expiryTimer=setTimeout(()=>{
  state.integration=null;
  renderIntegration(null);
  setText('#connection-title','Check expired');
 },Math.max(0,Date.parse(report.expiresAt)-Date.now()));
}
async function checkService(){
 if(checking)return checking;
 if(Date.parse(state.integration?.expiresAt)>Date.now())return;
 const control=$('#integration-check');
 control.disabled=true;
 setText('#connection-title','Checking the service…');
 checking=api('/api/workspace/check',{}).then(renderIntegration).catch(()=>{
  renderIntegration(null);
  setText('#connection-title','Service check unavailable');
  setText('#integration-note','Try again later. No contract was executed by this check.');
 }).finally(()=>{checking=null;control.disabled=false;});
 return checking;
}
async function refreshAccessLabel(){
 try{
  const report=await api('/api/owner/status');
  if(state.view==='review'&&report.enabled)setText('#connect-start','Connect with Terminal 3');
 }catch{/* Local review stays available. */}
}
function enterTrust(){
 if(state.summary)activity(state.summary);
 refreshOwner();
 checkService();
}
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden&&state.view==='trust')checkService();
});
$('#integration-check').onclick=()=>{
 if(Date.parse(state.integration?.expiresAt)>Date.now()){
  $('#diagnostics-panel').open=true;
  $('#diagnostics-panel').scrollIntoView();
 }else checkService();
};
function renderIntegration(report){
 connection(report);
 setText('#integration-check',report?'View diagnostics':'Check integration');
 state.integration=report;const area=$('#integration-rows');
 const flag=(label,value)=>line(label,report?(value?'Confirmed':'Not confirmed'):'Not checked',report?(value?'good':'warn'):'');
 const serviceVerified=report?.serviceAuthenticated===true&&report?.trustAnchorVerified===true;
 statusText('#gate-service',!report?'Not checked':serviceVerified?'Verified':'Not verified',!report?'':serviceVerified?'good':'warn');
 area.replaceChildren(flag('Service authentication',report?.serviceAuthenticated),flag('Verified trust anchor',report?.trustAnchorVerified),flag('Registered WASM digest',report?.registeredArtifactVerified),flag('Private map active',report?.mapActive),flag('Independent ACL readback',report?.mapAclVerified),flag('Configured agent DID',report?.agentIdentityVerified),line('Private user data','Disabled','warn'));
 if(report?.contract){area.append(line('Contract version',report.contract.version));if(report.contract.digest)area.append(details('Registered artifact digest',{sha256:report.contract.digest}));}
 const integrationLabel=!report?'Not checked':report.status==='connected'?(report.mapAclVerified?'Checks complete':'ACL pending'):report.status.replaceAll('_',' ');
 statusText('#integration-state',integrationLabel,report?(report.mapAclVerified?'good':'warn'):'');
 setText('#integration-note',report?`Checked ${new Date(report.checkedAt).toLocaleString('en-US')}. ${report.diagnostic?.replaceAll('_',' ')||'Read-only check complete'}. No contract execution or adoption proven.`:'Run a check to confirm current state from the node.');
}
const ownerLabels={disabled:'Not enabled',workspace_required:'Workspace required',ready:'Ready to sign in',code_sent:'Code sent',authenticated:'Identity verified',stored:'Fictional case stored',granted:'Owner grant verified',executed:'Delegated review verified',deleted:'Fictional case deleted',unconfirmed:'Reconcile required'};
const guidanceText={
 reconcile:'Check the uncertain result before any further writes.',
 stale:'This snapshot is over five minutes old. Run a fresh check.',
 balance_unknown:'Balance unavailable. Check the owner session.',
 fund:'Owner balance is zero. Fund the sandbox owner before storing a case.',
 access_unknown:'Direct grant unavailable. Check access before continuing.',
 conflict:'The grant exceeds or differs from the pilot scope. Request manual review.',
 expired:'Remove the expired direct grant before renewal.',
 expiring:'The direct grant expires within five minutes.',
 consent:'The owner must authorize review of the stored case.',
 deployment:'Check the registered contract, map and configured agent.',
 acl:'The map is active but access rules could not be verified.',
 organisation:'Ask the administrator to verify the organisation review grant.'
};
let watchOwner=null,watchTimer;
function stopWatch(){
 clearInterval(watchTimer);watchOwner=null;
 setText('#monitor-auto','Watch every 3 min');
 $('#monitor-auto').setAttribute('aria-pressed','false');
 statusText('#monitor-mode','Manual','');
}
async function runMonitor(){
 if(state.busy||state.view!=='trust'||!state.owner?.ownerIdentityVerified||document.hidden)return;
 const epoch=state.scopeEpoch,request=++state.ownerRequest;
 await action(async()=>{
  try{
   const report=await api('/api/owner/monitor',{});
   if(epoch===state.scopeEpoch&&request===state.ownerRequest)renderOwner(report);
  }catch(error){
   stopWatch();
   await refreshOwner();
   throw error;
  }
 });
}
$('#monitor-check').onclick=runMonitor;
$('#monitor-auto').onclick=()=>{
 if(watchOwner)return stopWatch();
 if(state.owner?.reconciliationRequired)return alert('Resolve the uncertain result before watching.',true);
 watchOwner=state.owner.ownerDid;
 setText('#monitor-auto','Stop watching');
 $('#monitor-auto').setAttribute('aria-pressed','true');
 statusText('#monitor-mode','Watching','good');
 watchTimer=setInterval(runMonitor,180000);
 if(!state.owner.monitor||Date.now()-state.owner.monitor.checkedAt>=60000)runMonitor();
};
$('#monitor-ai').onclick=()=>{
 if(window.confirm('Send issue categories only to OpenAI for prioritization? This can use API credits.'))
  ownerAction('prioritize',{confirm:true});
};
function renderMonitor(report){
 if(!report?.ownerIdentityVerified||watchOwner&&watchOwner!==report.ownerDid)stopWatch();
 const m=report?.monitor;
 show('#monitor-controls',!!report?.ownerIdentityVerified);
 show('#monitor-ai',!!m?.aiAvailable&&!m.priority);
 setText('#monitor-time',m?'Last check · '+new Date(m.checkedAt).toLocaleTimeString()+' · Sandbox':'Sandbox · Read-only checks');
 setText('#monitor-balance',m?.available??report?.availableCredits??'—');
 const label=value=>value?.replaceAll('_',' ')||'—';
 setText('#monitor-access',label(report?.accessState));
 setText('#monitor-org',label(m?.organisation));
 setText('#monitor-deploy',label(m?.deployment));
 const alerts=$('#monitor-alerts');alerts.replaceChildren();
 if(report?.reconciliationRequired)stopWatch();
 if(!m){
  alerts.textContent=report?.reconciliationRequired?guidanceText.reconcile:report?.ownerIdentityVerified?
   'Check balance and access. Watching pauses in hidden tabs and stops when you leave Trust. Reviews require approval.':
   'Sign in as the data owner to monitor sandbox access.';
 }else{
  if(m.priority)alerts.append(node('div','AI priority · '+guidanceText[m.priority],'good'));
  for(const code of m.issues)alerts.append(node('div',guidanceText[code],'warn'));
  if(!m.issues.length)alerts.append(node('div','No alerts from completed checks. Execution still requires confirmation.'));
  if(m.deployment==='unchecked')alerts.append(node('div','Deployment checks require a case reference and enabled delegation.','muted'));

 }
}
function renderRuns(runs){
 const list=$('#monitor-runs');list.replaceChildren();
 show('#monitor-history',!!state.workspace);
 if(!runs)return list.append(node('div','Review history unavailable.','warn'));
 if(!runs.length)return list.append(node('div','No delegated reviews recorded in this workspace.','muted'));
 for(const r of runs.slice(0,5)){
  const complete=r.status==='completed';
  const result=complete?(r.activityLogReconciled?'Completed · audit matched':'Completed · audit pending'):'Unconfirmed · check evidence';
  list.append(line(new Date(r.createdAt).toLocaleString(),result,complete&&r.activityLogReconciled?'good':'warn'));
 }
}

let ownerExpiryTimer;
function renderJourney(report){
 const area=$('#owner-journey');
 area.replaceChildren();
 if(!report||report.status==='disabled')return;
 const items=[
  ['Workspace',!!state.workspace],
  ['Identity',report.ownerIdentityVerified],
  ['Test invoice',report.stored],
  ['Permission',report.memberGrantVerified],
  ['Review',report.delegatedInvocationVerified]
 ];
 let active=false;
 for(const [name,done] of items){
  const item=node('li',(done?'✓ ':'')+name,done?'good':'');
  if(!done&&!active&&report.status!=='unconfirmed'&&!report.delegatedInvocationVerified){
   item.setAttribute('aria-current','step');
   active=true;
  }
  area.append(item);
 }
}
function renderOwner(report){
 clearTimeout(ownerExpiryTimer);
 if(report?.memberGrantVerified&&report.grantExpiresAt){
  const delay=report.grantExpiresAt*1000-Date.now();
  if(delay>0)ownerExpiryTimer=setTimeout(()=>renderOwner({...report,accessState:'expired',memberGrantVerified:false,grantExpiresAt:null}),Math.min(delay,3600000));
  else report={...report,accessState:'expired',memberGrantVerified:false,grantExpiresAt:null};
 }
 renderMonitor(report);
 state.owner=report;const phase=report?.status;
 const available=!!phase&&phase!=='disabled';
 renderJourney(report);
 show('#access-intro',!available);
 show('#owner-panel',available);
 show('#access-details',!!report?.ownerIdentityVerified);
 show('.monitor',!!report?.ownerIdentityVerified);
 setText('#access-message',!report?'Sign-in status unavailable.': 'Guest mode · You can check policy and record a receipt. Owner sign-in and delegated reviews are unavailable in this deployment.');
 setText('#connect-start',available?'Connect with Terminal 3':'Explore Terminal 3');
 statusText('#owner-state',ownerLabels[phase]||'Not checked',phase==='unconfirmed'||phase==='disabled'?'warn':report?.ownerIdentityVerified?'good':'');
 statusText('#gate-owner',!report?'Not checked':report.ownerIdentityVerified?'Verified':phase==='disabled'?'Not enabled':'Not verified',report?.ownerIdentityVerified?'good':report?'warn':'');
 statusText('#gate-grant',report?.memberGrantVerified?'Verified':'Not verified',report?.memberGrantVerified?'good':'warn');
 statusText('#gate-execution',report?.delegatedInvocationVerified?'Verified':'Not verified',report?.delegatedInvocationVerified?'good':'warn');
 const area=$('#owner-rows');area.replaceChildren(
  line('Owner identity',report?.ownerIdentityVerified?'Verified':'Not verified',report?.ownerIdentityVerified?'good':'warn'),
  line('Map ACL readback',report?.mapAclVerified?'Verified':'Not verified',report?.mapAclVerified?'good':'warn'),
  line('Member delegation',report?.memberGrantVerified?'Verified':'Not verified',report?.memberGrantVerified?'good':'warn'),
  line('Organisation grant readback',report?.organisationGrantVerified?'Verified':'Not verified',report?.organisationGrantVerified?'good':'warn'),
  line('Agent execution',report?.delegatedInvocationVerified?'Verified':'Not verified',report?.delegatedInvocationVerified?'good':'warn'),
  line('Activity log match',report?.activityLogReconciled?'Matched':'Not confirmed',report?.activityLogReconciled?'good':'warn'));
 if(report?.ownerIdentityVerified)area.append(line('Last balance (base units)',report.availableCredits??'Not checked',report.availableCredits==='0'?'warn':''));
 show('#owner-credits',!!report?.ownerIdentityVerified);
 show('#owner-access',!!report?.ownerIdentityVerified);
 show('#owner-revoke',!!report?.ownerIdentityVerified&&['active','expired'].includes(report.accessState)&&phase!=='unconfirmed');
 if(report?.ownerDid){
  area.append(line('Owner DID',report.ownerDid),line('Configured agent',report.agentDid),
   line('Contract tenant',report.tenantDid),line('Review contract',report.contract+' · '+report.contractVersion),
   line('Direct grant',report.accessState));
  if(report.accessState==='unconfirmed')area.append(line('Next step','Check direct grant again','warn'));
  if(report.accessState==='conflict')area.append(line('Manual review required','Existing permissions differ from the pilot scope','warn'));
  if(report.accessState==='expired')area.append(line('Grant expired','Remove the expired grant before renewal','warn'));
 }
 if(report?.reference)area.append(line('Pilot reference',report.reference));
 if(report?.execution?.id)area.append(line('Execution ID',report.execution.id));
 if(report?.execution?.proof?.decision)area.append(line('Decision','Review required · escalate exception'));
 if(report?.grantExpiresAt)area.append(line('Grant expiry',new Date(report.grantExpiresAt*1000).toLocaleString('en-US')));
 const notes={workspace_required:'Create or open a workspace to continue.',ready:'Use your own Terminal 3 identity. Email verification is provided by Terminal 3.',code_sent:'Enter the code sent by Terminal 3. It is never retained by IntentSync.',authenticated:'Your separate owner identity has been verified. No contract execution yet.',stored:'The fixed fictional record was acknowledged by the registered contract.',granted:'Owner grant readback confirmed. The organisation grant and registered contract will be checked before invoking the agent.',executed:'Terminal 3 returned a correlated synthetic review result. The evidence is stored in this workspace; no payment or real-user adoption is recorded.',deleted:'The fictional record deletion was acknowledged. Any existing grant remains until expiry or revocation.',unconfirmed:'Copy the reference and reconcile the remote operation before retrying.'};
 setText('#owner-note',phase==='disabled'?(report?.reason||'Owner sign-in is not enabled.')+' No member or organisation authorization is verified.':report?.reason||(phase==='granted'&&!report.memberGrantVerified?'Check the direct grant before continuing.':notes[phase])||'Checking owner sign-in availability.');
 show('#owner-rows',!!report&&!['disabled','workspace_required'].includes(phase));
 show('#owner-open-workspace',phase==='workspace_required');show('#owner-login',phase==='ready');show('#owner-code',phase==='code_sent');
 show('#owner-actions',['code_sent','authenticated','stored','granted','executed','deleted','unconfirmed'].includes(phase));
 show('#owner-store',phase==='authenticated'&&/^[1-9]\d*$/.test(report.availableCredits??''));show('#owner-grant',phase==='stored'&&!['expired','conflict','unknown','unconfirmed'].includes(report.accessState));show('#owner-execute',phase==='granted'&&report?.delegatedEnabled&&report?.memberGrantVerified);show('#owner-copy',!!report?.reference);show('#owner-reconcile',!!report?.canReconcile);show('#owner-forget',['stored','granted','executed'].includes(phase));
 setText('#owner-action-note',phase==='authenticated'&&report.availableCredits==null?'Check your balance before storing a fictional invoice. This reads your account without spending credits on a review.':phase==='authenticated'&&report.availableCredits==='0'?'Fund your sandbox owner identity, then check credits again.':phase==='authenticated'?'Store a fixed fictional USD invoice in the registered sandbox contract. Map ACL readback may be unavailable.':phase==='stored'?'Authorize the configured agent to call review on this contract version for up to one hour. This grant is not limited to a single reference; use a synthetic-only owner identity.':phase==='unconfirmed'?'Do not repeat an uncertain write.':phase==='granted'?(report?.delegatedEnabled?'Run one synthetic review using your existing grant. A missing organisation grant blocks execution.':'Delegated execution is not enabled. Copy the reference for operator reconciliation.'):'executed'===phase?'Delete the fictional record when finished. Signing out does not revoke the grant.':'');
}
async function refreshOwner(){
 const epoch=state.scopeEpoch,request=++state.ownerRequest;
 try{const report=await api('/api/owner/status');if(epoch===state.scopeEpoch&&request===state.ownerRequest)renderOwner(report);
  if(state.workspace){let evidence;try{evidence=await api('/api/owner/evidence');}catch{}
   if(epoch===state.scopeEpoch&&request===state.ownerRequest){show('#owner-evidence',true);const runs=evidence?.runs;pilotStats(evidence?.analytics);renderRuns(runs);setText('#owner-evidence-count',runs?runs.filter(r=>r.status==='completed').length:'—');setText('#owner-evidence-pending',runs?runs.filter(r=>r.status!=='completed').length:'—');setText('#owner-evidence-audit',runs?runs.filter(r=>r.activityLogReconciled).length:'—');}}
  else if(epoch===state.scopeEpoch&&request===state.ownerRequest)show('#owner-evidence',false);
 }
 catch{if(epoch===state.scopeEpoch&&request===state.ownerRequest){renderOwner(null);show('#pilot-stats',false);show('#monitor-history',false);$('#monitor-runs').replaceChildren();setText('#owner-note','Owner status unavailable. Reload before continuing.');}}
}
async function ownerAction(operation,payload){
 await action(async()=>{try{await api('/api/owner/'+operation,payload);}finally{await refreshOwner();}});
}
$('#owner-login').onsubmit=e=>{e.preventDefault();const f=new FormData(e.currentTarget);e.currentTarget.reset();ownerAction('start',{email:f.get('email'),consent:f.has('consent')});};
$('#owner-code').onsubmit=e=>{e.preventDefault();const f=new FormData(e.currentTarget);e.currentTarget.reset();ownerAction('finish',{code:f.get('code')});};
$('#owner-access').onclick=()=>ownerAction('access',{});
$('#owner-revoke').onclick=()=>{
 if(window.confirm('Remove the direct review grant for '+state.owner.agentDid+' on '+state.owner.contract+'? This affects all references. Organisation permissions stay unchanged.'))
  ownerAction('revoke',{confirm:true});
};
$('#owner-credits').onclick=()=>ownerAction('credits',{});
$('#owner-store').onclick=()=>ownerAction('store',{confirm:true});
$('#owner-grant').onclick=()=>ownerAction('grant',{confirm:true});
$('#owner-execute').onclick=()=>{
 if(window.confirm('Run one delegated review of the fictional case? This can use sandbox credits.'))ownerAction('execute',{confirm:true});
};
$('#owner-reconcile').onclick=()=>ownerAction('reconcile',{confirm:true});
$('#owner-forget').onclick=()=>ownerAction('forget',{confirm:true});
$('#owner-leave').onclick=()=>ownerAction('leave',{});
$('#owner-copy').onclick=async()=>{const data=state.owner;if(!data?.reference)return;try{await navigator.clipboard.writeText(JSON.stringify({ownerDid:data.ownerDid,reference:data.reference,contract:data.contract,environment:'sandbox',countsTowardAdoption:false},null,2));alert('Synthetic pilot reference copied.');}catch{alert('Copy the reference manually.',true);}};
function wipeKey(){state.keyPending=false;setText('#access-key','');show('#created-key',false);show('#workspace-next',!!state.workspace);$('#create-form button').disabled=state.summary?.storage?.available===false;$('#restore-form button').disabled=state.summary?.storage?.available===false;$('#leave-workspace').disabled=false;}
async function switchWorkspace(workspace){state.scopeEpoch++;state.ownerRequest++;state.caseRequest++;renderOwner(null);show('#pilot-stats',false);show('#monitor-history',false);$('#monitor-runs').replaceChildren();show('#owner-evidence',false);$('#owner-login').reset();$('#owner-code').reset();resetReview();state.cases=[];renderCases();renderIntegration(null);applyWorkspace(workspace);await refreshSummary();await refreshCases();await refreshOwner();}
$('#create-form').onsubmit=e=>{e.preventDefault();const form=e.currentTarget;action(async()=>{if(state.keyPending)throw Error('Save the current workspace access key first.');const f=new FormData(form);const d=await api('/api/workspaces/create',{name:f.get('name'),policy:{currency:f.get('currency'),limitCents:Number(f.get('limit'))}});wipeKey();setText('#access-key',d.accessKey);state.keyPending=true;show('#created-key',true);show('#workspace-next',false);$('#create-form button').disabled=true;$('#restore-form button').disabled=true;$('#leave-workspace').disabled=true;navigate('settings',{refresh:false});await switchWorkspace(d.workspace);form.reset();alert('Workspace created. Save the access key before leaving.');});};
$('#copy-key').onclick=async()=>{try{await navigator.clipboard.writeText($('#access-key').textContent);alert('Workspace access key copied.');}catch{alert('Copy the access key manually; clipboard is unavailable.',true);}};
$('#hide-key').onclick=wipeKey;
$('#restore-form').onsubmit=e=>{e.preventDefault();const form=e.currentTarget;action(async()=>{if(state.keyPending)throw Error('Save the current workspace access key first.');const f=new FormData(form),d=await api('/api/workspaces/restore',{accessKey:f.get('accessKey')});form.reset();wipeKey();await switchWorkspace(d.workspace);alert('Workspace opened.');navigate('review');});};
$('#leave-workspace').onclick=()=>action(async()=>{if(state.keyPending)throw Error('Save the current workspace access key first.');await api('/api/workspaces/leave',{});wipeKey();await switchWorkspace(null);alert('Workspace closed. Reopen it with your access key.');});
$('#policy-form').onsubmit=e=>{e.preventDefault();const form=e.currentTarget;action(async()=>{if(!state.workspace)throw Error('Open a workspace first');const f=new FormData(form),d=await api('/api/workspaces/policy',{currency:f.get('currency'),limitCents:Number(f.get('limit')),revision:state.workspace.policy.revision});resetReview();applyWorkspace(d.workspace);intro();activity(d);updateConversion();await refreshSummary();alert('Policy updated. Unconfirmed reviews must be compiled again.');});};
$('#technical').onsubmit=e=>{e.preventDefault();action(async()=>{const mode=$('#mode').value,input=$('#text').value;setText('#technical-output','Running…');try{setText('#technical-output',JSON.stringify(await api('/api/'+mode,mode==='intent'?{intent:input}:{operation:'sha256',text:input}),null,2));}catch(err){setText('#technical-output',err.message);}});};
navigate(viewFromHash(),{historyMode:'none',refresh:false,scroll:false});
setInterval(()=>{if(state.view==='trust'&&!state.busy&&!document.hidden)refreshOwner();},60000);
(async()=>{setBusy(true);try{const release=await api('/api/release');setText('#build-label','Build '+(release.revision?.slice(0,12)||'local'));setText('#release-info','Build: '+(release.revision||'local development')+' · private WASM: '+(release.privateContract?.version||'not bundled'));await refreshSummary();const current=await api('/api/review/current');if(current.plan&&current.workflow)renderReview(current.plan,current.workflow);await refreshCases();if(state.view==='trust'){checkService();await refreshOwner();}else if(state.view==='review'){refreshAccessLabel();}}catch(e){alert('Initial load failed: '+e.message,true);}finally{setBusy(false);}})();

// Install only after a deliberate user gesture. Review operations stay online.
let installPrompt;
window.addEventListener('beforeinstallprompt',event=>{
 if(!compactLayout.matches)return;
 event.preventDefault();
 installPrompt=event;
 show('#install-app',true);
});
$('#install-app').onclick=async()=>{
 const prompt=installPrompt;
 if(!prompt)return;
 installPrompt=null;
 show('#install-app',false);
 try{
  await prompt.prompt();
  if((await prompt.userChoice).outcome==='accepted')setText('#install-copy','Installation requested.');
 }catch{setText('#install-copy','Open Chrome’s menu and choose Add to Home screen.');}
};
window.addEventListener('appinstalled',()=>{
 installPrompt=null;
 show('#install-help',false);
});
if('serviceWorker' in navigator&&window.isSecureContext&&compactLayout.matches){
 navigator.serviceWorker.register('/sw.js').catch(()=>{
  setText('#install-copy','Installation is unavailable. You can keep using IntentSync in this browser.');
 });
}
