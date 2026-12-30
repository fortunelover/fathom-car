'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createAccount,permittedHere}=require('../lib/xhs-account');
const client={app_id:'test-app',app_secret:'test-secret'};
const device={device_code:'only-on-backend',user_code:'DEMO-ONLY',expires_in:150,interval:4,
  verification_uri_complete:'https://openaccount.xiaohongshu.com/device?user_code=DEMO-ONLY'};
const credentials={access_token:'test-access',refresh_token:'test-refresh',open_id:'test-open-id',
  expire_time:5000,refresh_expire_time:9000,scope:['basic_info']};
function harness(app=client) {
  const queue=[], calls=[];
  let clock=1000*1000,stored=null;
  const vault={supported:true,app:async()=>app,read:async()=>stored && {...stored},
    write:async v=>{stored={...v};},clear:async()=>{stored=null;}};
  const ctx={vault,now:()=>clock,request:async (path,body,bearer)=>{
    calls.push({path,body,bearer});
    const next=queue.shift();
    if (next instanceof Error) throw next;
    return next;
  }};
  const {run}=createAccount(ctx);
  return {run,ctx,queue,calls,advance:n=>clock+=n*1000,
    async start() {
      queue.push({code:0,data:device});
      const s=await run('start');
      assert.equal(s.phase,'waiting');
      return {attempt:s.attempt};
    },
    async bind() {
      const args=await this.start();
      this.advance(4);
      queue.push({code:0,data:credentials},{code:0,data:{open_id:credentials.open_id,nickname:'测试昵称'}});
      const s=await run('poll',args);
      assert.equal(s.phase,'bound');
      return {binding:s.binding};
    }};
}

test('未配置时不请求平台，不显示替代二维码',async()=>{
  const h=harness(null);
  assert.deepEqual(await h.run('start'),{phase:'setup'});
  assert.equal(h.calls.length,0);
});
test('只申请基本信息，验证码可供核对，设备码、应用密钥、令牌及身份标识留在服务端',async()=>{
  const h=harness();
  h.queue.push({code:0,data:device});
  const start=await h.run('start');
  assert.equal(start.userCode,device.user_code);
  assert.match(start.qr,/^data:image\/svg\+xml;base64,/);
  assert.equal(h.calls[0].body.scene,'web');
  assert.deepEqual(h.calls[0].body.scopes,['basic_info']);
  const id={attempt:start.attempt};
  assert.equal((await h.run('poll',id)).after,4000);
  assert.equal(h.calls.length,1);
  const events=[start];
  for (const [code,delay,phase,next] of [[37002,4,'waiting',4],[37009,4,'scanned',4],[37003,4,'scanned',9]]) {
    h.advance(delay); h.queue.push({code});
    const s=await h.run('poll',id); events.push(s);
    assert.equal(s.phase,phase);
    assert.equal(s.after,next*1000);
  }
  h.advance(9);
  h.queue.push({code:0,data:credentials},{code:0,data:{open_id:credentials.open_id,nickname:'测试昵称'}});
  const done=await h.run('poll',id);
  events.push(done);
  assert.equal(done.phase,'bound');
  assert.equal(done.name,'测试昵称');
  assert.deepEqual(h.calls.at(-2).body,{...client,device_code:device.device_code});
  assert.equal(h.calls.at(-1).bearer,credentials.access_token);
  assert.equal((await h.run('poll',id)).phase,'expired');
  const rebooted=await createAccount(h.ctx).run('status');
  assert.deepEqual(rebooted,done);
  for (const value of [client.app_secret,device.device_code,credentials.access_token,credentials.refresh_token,credentials.open_id])
    assert.equal(JSON.stringify(events).includes(value),false);
});
test('官方地址或验证码不匹配时停止发码，网络异常不回传上游报错',async()=>{
  for(const raw of ['http://openaccount.xiaohongshu.com/device?user_code=DEMO-ONLY',
    'https://example.org/device?user_code=DEMO-ONLY',device.verification_uri_complete+'&device_code=hidden',
    device.verification_uri_complete.replace('DEMO-ONLY','DEMO-DIFF')]){
    const h=harness();
    h.queue.push({code:0,data:{...device,verification_uri_complete:raw}});
    assert.equal((await h.run('start')).phase,'error');
  }
  const h=harness();h.queue.push(new Error('private-message'));
  assert.doesNotMatch(JSON.stringify(await h.run('start')),/private-message/);
});
test('拒绝、过期、已消费后停止轮询。取消正在进行的请求不会保存迟到的授权',async()=>{
  for(const code of [31002,37001,37004]){
    const h=harness(),id=await h.start();h.advance(4);h.queue.push({code});
    assert.ok(['expired','error'].includes((await h.run('poll',id)).phase));
    assert.equal((await h.run('poll',id)).phase,'expired');
    assert.equal(h.calls.length,2);
  }
  const h=harness(),id=await h.start();
  h.advance(200);assert.equal((await h.run('poll',id)).phase,'expired');assert.equal(h.calls.length,1);
  const id2=await h.start();h.advance(4);
  let complete;
  h.queue.push(new Promise(resolve=>complete=resolve));
  const result=h.run('poll',id2);
  await h.run('cancel',id2);
  complete({code:0,data:credentials});
  assert.equal((await result).phase,'cancelled');
  assert.equal(await h.ctx.vault.read(),null);
});
test('授权到期按原用户刷新，替换令牌，远端撤销后清理本机',async()=>{
  const h=harness(),body=await h.bind();
  h.advance(4100);
  assert.equal((await h.run('status')).needsCheck,true);
  h.queue.push({code:0,data:{...credentials,access_token:'next-at',refresh_token:'next-rt',expire_time:7900}},
    {code:0,data:{open_id:credentials.open_id,nickname:'更新昵称'}});
  assert.equal((await h.run('check',body)).name,'更新昵称');
  assert.deepEqual(h.calls.at(-2).body,{app_id:client.app_id,refresh_token:credentials.refresh_token});
  assert.equal(h.calls.at(-1).bearer,'next-at');
  assert.equal((await h.ctx.vault.read()).refresh_token,'next-rt');
  h.queue.push({code:32003});
  assert.equal((await h.run('check',body)).phase,'ready');
  assert.equal(await h.ctx.vault.read(),null);
});
test('解除平台授权与仅清除本机绑定相互独立，拒绝旧页面的解绑请求',async()=>{
  const h=harness(),body=await h.bind();
  assert.equal((await h.run('revoke',{binding:'old'})).phase,'error');
  h.queue.push({code:37010});
  assert.equal((await h.run('revoke',body)).phase,'error');
  assert.equal(h.calls.at(-1).path,'revoke');
  assert.equal((await h.run('status')).phase,'bound');
  const n=h.calls.length;
  assert.equal((await h.run('forget',body)).phase,'ready');
  assert.equal(h.calls.length,n);
  const fresh=await h.bind();
  h.queue.push({code:0,data:{open_id:credentials.open_id,already_revoked:false}});
  assert.equal((await h.run('revoke',fresh)).phase,'ready');
  assert.equal(await h.ctx.vault.read(),null);
});
test('只接受本机同源 JSON POST',()=>{
  const req={method:'POST',socket:{localAddress:'127.0.0.1',remoteAddress:'127.0.0.1',localPort:13024},
    headers:{host:'127.0.0.1:13024',origin:'http://127.0.0.1:13024','content-type':'application/json'}};
  assert.equal(permittedHere(req),true);
  assert.equal(permittedHere({...req,method:'GET'}),false);
  for(const change of [{origin:undefined},{origin:'https://example.org'},{'content-type':'text/plain'},{host:'localhost:8080'}])
    assert.equal(permittedHere({...req,headers:{...req.headers,...change}}),false);
  assert.equal(permittedHere({...req,socket:{...req.socket,remoteAddress:'192.168.1.2'}}),false);
});
