'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const L = require('../scripts/lib');
const manager = path.resolve(__dirname, '../scripts/manager.js');
const put = (p,v) => { fs.mkdirSync(path.dirname(p),{recursive:true}); fs.writeFileSync(p,typeof v === 'string' ? v : JSON.stringify(v)); };
function cli(...args) {
  const r = spawnSync(process.execPath,[manager,...args],{encoding:'utf8'});
  assert.ok(r.stdout, r.stderr); return { code:r.status, ...JSON.parse(r.stdout) };
}
function fixture(t, phase, opts={}) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'slim-handoff-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const git=(...a)=>{ const r=spawnSync('git',a,{cwd:root,encoding:'utf8'}); assert.equal(r.status,0,r.stderr); };
  git('init','-q'); put(path.join(root,'a.txt'),'base'); put(path.join(root,'outside.txt'),'base');
  put(path.join(root,'.gitignore'),'.cospowers/\n');
  git('add','.'); git('-c','user.name=test','-c','user.email=test@local','commit','-qm','base');
  const base='.cospowers/rules/7-tdd-slim/steps';
  put(path.join(root,base,'coder.js'),"const fs=require('fs');fs.appendFileSync('a.txt','coded\\n');\n");
  put(path.join(root,base,'accept.js'),`const fs=require('fs');const r=JSON.parse(fs.readFileSync(process.argv[2]));fs.writeFileSync(r.reportPath,JSON.stringify({step:r.step,pass:r.round>1,summary:'force one FIX'}));`);
  const config={coder:{kind:'command',run:`node ${base}/coder.js`},before:[],after:[],finally:[],maxRounds:2,finallyMaxRounds:2,maxParallel:1,isolation:'none'};
  // timeout 只管 handoff.js 这一下跑多久；给 1 秒在几个测试文件并行时 node 都起不来，判超时。等待期不受它影响由 since 改到 2000 年来验
  config[phase]=[{id:'handoff',kind:'command',run:'steps/handoff.js "检查改动后继续"',timeout:30}];
  if(opts.scope)config[phase][0].handoff={scope:opts.scope};
  if(opts.afterFail)config.after.push({id:'accept',kind:'command',run:'steps/accept.js'});
  if(opts.fix)config.finally.push({id:'accept',kind:'command',run:'steps/accept.js'});
  if(opts.second)config.finally.push({id:'second',kind:'command',run:'steps/handoff.js'});
  put(path.join(root,'.cospowers/tdd-slim.json'),config);
  const init=cli('init','--project',root,'--objective','test handoff','--scope','a.txt','--run','test');
  assert.equal(init.code,0);
  return {root,git,state:init.statePath,target:phase==='finally'?['--finally']:['--task','TASK-001']};
}
for(const phase of ['before','after','finally']) test(`${phase}：等待落盘；run/init/retry 均不放行；明确放行后继续`,t=>{
  const p=fixture(t,phase); const first=cli('run','--state',p.state);
  assert.equal(first.status,'waiting'); assert.equal(first.code,0); assert.equal(first.finishedAt,null);
  assert.equal(fs.existsSync(path.join(path.dirname(p.state),'run-result.json')),false);
  const saved=L.readJson(p.state); assert.equal(saved.finally.fixCount,0);
  const count=fs.readFileSync(path.join(p.root,'a.txt'),'utf8');
  assert.equal(cli('init','--project',p.root,'--objective','test handoff','--scope','a.txt','--run','test').resumed,true);
  assert.equal(cli('next','--state',p.state).runStatus,'waiting');
  assert.equal(cli('run','--state',p.state).status,'waiting');
  assert.equal(cli('advance','--state',p.state,...p.target,'--retry').action,'waiting');
  assert.equal(cli('advance','--state',p.state,...p.target,'--agent-done').action,'waiting');
  assert.equal(fs.readFileSync(path.join(p.root,'a.txt'),'utf8'),count);
  assert.equal(cli('advance','--state',p.state,...p.target,'--resume','wrong').code,3);
  const released=cli('advance','--state',p.state,...p.target,'--resume','handoff'); assert.equal(released.code,0,JSON.stringify(released));
  const h=Object.values(L.readJson(p.state).handoffs)[0]; const stepDir=path.dirname(h.reportPath);
  assert.equal(path.basename(stepDir),'handoff'); assert.equal(h.preFile,path.join(stepDir,'snapshot-pre.json')); assert.equal(h.postFile,path.join(stepDir,'snapshot-post.json'));
  const end=cli('run','--state',p.state); assert.equal(end.status,'passed');
  assert.equal(end.handoffs.length,1); assert.ok(end.handoffs[0].releasedAt);
  assert.equal(cli('advance','--state',p.state,...p.target,'--resume','handoff').action,'resumed');
});
test('finally：人工提交/越界改动单列，FIX 重验不重复交接，request 含人工与 FIX 文件',t=>{
  const p=fixture(t,'finally',{fix:true}); cli('run','--state',p.state);
  put(path.join(p.root,'outside.txt'),'human committed'); put(path.join(p.root,'a.txt'),'human');
  p.git('add','a.txt','outside.txt'); p.git('-c','user.name=test','-c','user.email=test@local','commit','-qm','human');
  const result=cli('advance','--state',p.state,'--finally','--resume','handoff');
  assert.equal(result.runStatus,'passed',JSON.stringify(result));
  assert.equal(result.progress.finally.fixCount,1);
  assert.deepEqual(result.progress.handoffs[0].changedFiles,['a.txt','outside.txt']);
  assert.deepEqual(result.progress.handoffs[0].outsideScope,['outside.txt']);
  assert.deepEqual(result.progress.tasks['FIX-001'].writeScope,['a.txt']);
  assert.deepEqual(result.progress.tasks['FIX-001'].changedFiles,['a.txt']);
  const req=L.readJson(path.join(path.dirname(p.state),'finally/round-2/accept/request.json'));
  assert.deepEqual(req.changedFiles,['a.txt','outside.txt']);
  assert.equal(result.progress.finally.steps.filter(s=>s.step==='handoff').length,2);
  assert.ok(result.progress.finally.steps.filter(s=>s.step==='handoff').every(s=>s.outcome==='passed'));
});
test('重复放行第一个交接不能放行第二个；等待不受 step timeout 影响',t=>{
  const p=fixture(t,'finally',{second:true}); cli('run','--state',p.state);
  const state=L.readJson(p.state); state.handoffs['finally:handoff'].since='2000-01-01T00:00:00.000Z'; L.writeJson(p.state,state);
  assert.equal(cli('run','--state',p.state).status,'waiting');
  assert.equal(cli('advance','--state',p.state,'--finally','--resume','handoff').step,'second');
  assert.equal(cli('advance','--state',p.state,'--finally','--resume','handoff').action,'resumed');
  assert.equal(cli('status','--state',p.state).status,'waiting');
  assert.equal(cli('advance','--state',p.state,'--finally','--resume','second').runStatus,'passed');
});
test('waiting 与 pass/async/RED 混用或脚本退出失败：不算正常等待',t=>{
  const p=fixture(t,'finally'); const dir=path.join(p.root,'.cospowers/check');
  for(const [report,extra,exit] of [[{waiting:true,pass:true},{},0],[{waiting:true,async:true},{},0],[{waiting:true},{expect:'fail'},0],[{waiting:true},{},1]]){
    const script=path.join(dir,'bad.js');put(script,`const fs=require('fs');const r=JSON.parse(fs.readFileSync(process.argv[2]));fs.writeFileSync(r.reportPath,${JSON.stringify(JSON.stringify(report))});process.exit(${exit});`);
    const req={source:p.root,artifactDir:dir,reportPath:path.join(dir,'report.json'),__requestPath:path.join(dir,'request.json')};put(req.__requestPath,req);
    const r=L.runCommandStep({id:'bad',run:script,...extra},req); assert.equal(r.technical,true);
  }
});
test('task 交接后的检查收到人工改动，但围栏仅裁决 coder；worktree 收口保留人工改动',t=>{
  const p=fixture(t,'after'); const configPath=path.join(p.root,'.cospowers/tdd-slim.json');
  const c=L.readJson(configPath); c.isolation='worktree'; c.worktreeRoot=path.join(p.root,'.cospowers/worktrees');
  c.after.push({id:'verify-scope',kind:'command',run:'steps/verify-scope.js'}); L.writeJson(configPath,c);
  cli('init','--project',p.root,'--objective','test handoff','--scope','a.txt','--run','test','--force');
  const paused=cli('run','--state',p.state);const wt=paused.waiting[0].source; assert.notEqual(wt,p.root);
  put(path.join(wt,'outside.txt'),'human worktree');
  const next=cli('advance','--state',p.state,...p.target,'--resume','handoff');assert.equal(next.status,'passed',JSON.stringify(next));
  const req=L.readJson(path.join(path.dirname(p.state),'tasks/TASK-001/round-1/verify-scope/request.json'));
  assert.deepEqual(req.changedFiles,['a.txt','outside.txt']);assert.deepEqual(req.coderChangedFiles,['a.txt']);
  assert.deepEqual(req.humanChangedFiles,['outside.txt']);assert.equal(fs.readFileSync(path.join(p.root,'outside.txt'),'utf8'),'human worktree');
});

for (const scope of ['task','visit']) test(`after ${scope}：按范围复用放行，旧指令不能放行新轮`,t=>{
  const p=fixture(t,'after',{scope,afterFail:true});
  const first=cli('run','--state',p.state); const key=first.waiting[0].key;
  assert.match(first.waiting[0].instructions,new RegExp(key));
  cli('advance','--state',p.state,...p.target,'--resume',key);
  const next=cli('run','--state',p.state);
  if(scope==='task') { assert.equal(next.status,'passed');assert.equal(next.handoffs.length,1);return; }
  assert.equal(next.status,'waiting');assert.equal(next.waiting[0].round,2);
  assert.notEqual(next.waiting[0].key,key);
  assert.equal(cli('advance','--state',p.state,...p.target,'--resume',key).action,'resumed');
  assert.equal(cli('run','--state',p.state).status,'waiting');
  cli('advance','--state',p.state,...p.target,'--resume',next.waiting[0].key);
  assert.equal(cli('run','--state',p.state).status,'passed');
});
test('finally visit：FIX 后重新等待，进程重启与 retry 不增加到访',t=>{
  const p=fixture(t,'finally',{scope:'visit',fix:true});
  const first=cli('run','--state',p.state); const key=first.waiting[0].key;
  const second=cli('advance','--state',p.state,'--finally','--resume',key);
  assert.equal(second.action,'waiting');assert.equal(second.round,2);
  assert.equal(second.progress.finally.fixCount,1);
  assert.equal(cli('advance','--state',p.state,'--finally','--retry').key,second.key);
  assert.equal(cli('run','--state',p.state).handoffs.length,2);
  assert.equal(cli('advance','--state',p.state,'--finally','--resume',key).action,'resumed');
  assert.equal(cli('status','--state',p.state).status,'waiting');
  assert.equal(cli('advance','--state',p.state,'--finally','--resume',second.key).runStatus,'passed');
});
for(const scope of ['run','task','visit']) test(`before ${scope}：多个 task 的确认频率`,t=>{
  const p=fixture(t,'before',{scope});
  const tasks=path.join(p.root,'tasks.json');
  put(tasks,{tasks:[{id:'TASK-001',objective:'first',writeScope:['a.txt'],dependencies:[]},{id:'TASK-002',objective:'second',writeScope:['a.txt'],dependencies:['TASK-001']}]});
  cli('init','--project',p.root,'--tasks',tasks,'--run','test','--force');
  const first=cli('run','--state',p.state);
  cli('advance','--state',p.state,'--task','TASK-001','--resume',first.waiting[0].key);
  const next=cli('run','--state',p.state);
  if(scope==='run'){assert.equal(next.status,'passed');return;}
  assert.equal(next.status,'waiting');assert.equal(next.waiting[0].task,'TASK-002');
  assert.equal(next.waiting[0].round,0);
  cli('advance','--state',p.state,'--task','TASK-002','--resume',next.waiting[0].key);
  assert.equal(cli('run','--state',p.state).status,'passed');
});
test('handoff 配置只拒绝无意义组合；普通 command 可使用该契约',t=>{
  const p=fixture(t,'finally');const file=path.join(p.root,'.cospowers/tdd-slim.json');const base=L.readJson(file);
  for(const handoff of [null,[],{scope:'round'},{scope:'task'},{unknown:true}]){
    const c=structuredClone(base);c.finally[0].handoff=handoff;put(file,c);assert.throws(()=>L.loadConfig(p.root),/handoff|独立 task/);
  }
  for(const scope of ['run','visit']){const c=structuredClone(base);c.finally[0].handoff={scope};put(file,c);assert.equal(L.loadConfig(p.root).finally[0].handoff.scope,scope);}
});
test('visit 放行后下游技术失败：retry 留在原轮，不重新等待',t=>{
  const p=fixture(t,'finally',{scope:'visit'});const config=path.join(p.root,'.cospowers/tdd-slim.json');
  const c=L.readJson(config);c.finally.push({id:'technical',kind:'command',run:'steps/technical.js'});put(config,c);
  const script=path.join(p.root,'.cospowers/rules/7-tdd-slim/steps/technical.js');put(script,'process.exit(1);');
  cli('init','--project',p.root,'--objective','test handoff','--scope','a.txt','--run','test','--force');
  const first=cli('run','--state',p.state);
  const failed=cli('advance','--state',p.state,'--finally','--resume',first.waiting[0].key);
  assert.equal(failed.runStatus,'technical_failed');
  put(script,"const fs=require('fs');const r=JSON.parse(fs.readFileSync(process.argv[2]));fs.writeFileSync(r.reportPath,JSON.stringify({pass:true}));");
  const end=cli('advance','--state',p.state,'--finally','--retry');
  assert.equal(end.runStatus,'passed');assert.equal(end.progress.handoffs.length,1);assert.equal(end.progress.finally.round,1);
});
test('升级前建的交接：preFile 在旧布局路径上，放行后 post 快照写在它旁边、沿用旧名字',t=>{
  const p=fixture(t,'after'); assert.equal(cli('run','--state',p.state).status,'waiting');
  const s=L.readJson(p.state); const h=s.handoffs['after:handoff']; const round=path.dirname(path.dirname(h.preFile));
  const old=path.join(round,'snapshot-pre-handoff.json'); fs.renameSync(h.preFile,old); h.preFile=old; L.writeJson(p.state,s);
  const done=cli('advance','--state',p.state,...p.target,'--resume','handoff'); assert.equal(done.status,'passed',JSON.stringify(done));
  const after=L.readJson(p.state).handoffs['after:handoff'];
  assert.equal(after.postFile,path.join(round,'snapshot-post-handoff.json')); assert.ok(fs.existsSync(after.postFile));
  assert.deepEqual(after.changedFiles,[]);
});
