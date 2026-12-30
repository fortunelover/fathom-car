'use strict';
// Official device authorization. Kept separate from web browsing, scraping and source cookies.
// https://openaccount.xiaohongshu.com/docs/device-flow
const {randomUUID}=require('node:crypto');
const {qrDataUrl}=require('./xhs-qr');
const ORIGIN='https://openaccount.xiaohongshu.com';
const API=ORIGIN+'/api/sns/v1/oauth2/';
const invalidAccess=new Set([23000,23001,32000,32001]);
const inactive=new Set([23002,32002,32003,34000,34001]);
const reason={
  21000:'应用 ID 无效，请检查生产环境的应用配置。',
  21001:'未找到应用，请核对生产环境的应用 ID。',
  21002:'应用密钥无效，请在本机重新配置。',
  21003:'应用凭据无效，请在本机重新配置。',
  21004:'小红书已停用此应用，请到管理中心检查。',
  31002:'你已在手机上拒绝授权，没有绑定账号。',
  37000:'本次授权无效，请获取新的二维码。',
  37001:'二维码已过期，请重新获取。',
  37004:'这个二维码已使用，请重新获取。',
  37005:'验证码无效，请重新获取二维码。',
  37006:'验证次数已达上限，请稍后重新扫码。',
  37007:'应用未开通 Web 设备授权，请在开放平台确认接入方式。',
  37008:'获取二维码过于频繁，请稍后再试。',
  37010:'小红书未确认解绑。应用可能未开通主动解绑，请在小红书 App 内检查。',
  37011:'账号与应用不匹配，未解除授权。',
  37012:'平台未找到授权关系，请在小红书 App 内检查。',
  37014:'小红书暂时无法解绑，请稍后重试。',
};
const problem=error=>({phase:'error',error});
const failure=code=>problem(reason[code] || '小红书未完成本次请求，请稍后重试。');
const text=v=>typeof v==='string' && v.length>0 && v.length<=8192 && !/[\r\n]/.test(v);

async function officialRequest(path,body,bearer) {
  const headers={'Content-Type':'application/json','Accept':'application/json'};
  if (bearer) headers.Authorization='Bearer '+bearer;
  const res=await fetch(API+path,{method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(12000),
    body:body ? JSON.stringify(body) : undefined});
  const result=await res.json();
  if (!Number.isInteger(result?.code) || (result.code===0 && (!res.ok || result.success!==true)))
    throw new Error('Invalid OAuth response');
  return result;
}

// Only encode the exact, public verification URI. No redirects, third-party QR service or device secret.
function publicQR(data) {
  const {user_code,verification_uri_complete:raw}=data;
  if (!text(user_code) || !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(user_code) || !text(raw)) return null;
  let link;
  try {link=new URL(raw);} catch {return null;}
  if (link.origin!==ORIGIN || link.username || link.password || link.hash || link.pathname!=='/device'
      || [...link.searchParams].length!==1 || link.searchParams.get('user_code')!==user_code ||
      raw!==ORIGIN+'/device?user_code='+user_code) return null;
  return qrDataUrl(raw);
}

function permittedHere(req) {
  const {localAddress,localPort,remoteAddress}=req.socket;
  const local=address=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address);
  const {origin,host}=req.headers;
  const hosts=['127.0.0.1','localhost','[::1]'].map(h=>h+(localPort===80?'':':'+localPort));
  return req.method==='POST' && local(localAddress) && local(remoteAddress) && hosts.includes(host) &&
    origin==='http://'+host && /^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'') &&
    (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site']==='same-origin');
}

function createAccount({vault,request=officialRequest,now=Date.now}) {
  let flow=null, busy=false, nextIssue=0;
  const secs=()=>Math.floor(now()/1000);
  const expired=()=>({phase:'expired',error:reason[37001]});
  const status=a=>({phase:'bound',binding:a.binding,name:a.name || '',checkedAt:a.checkedAt || 0,
    boundAt:a.boundAt, needsCheck:a.expire_time<=secs(), needsLogin:a.refresh_expire_time<=secs()});
  const waiting=f=>({phase:f.scanned?'scanned':'waiting',attempt:f.attempt,
    ttl:Math.max(0,f.deadline-now()),after:Math.max(0,f.next-now())});

  async function issue(app) {
    if (now()<nextIssue) return problem('刚刚申请过二维码，请稍等几秒再试。');
    flow=null;
    const issued=now();
    nextIssue=issued+3000;
    const attempt=randomUUID();
    const {code,data:d}=await request('device/code',{...app,scopes:['basic_info'],scene:'web',
      client_name:'Fathom 看车',device_id:attempt});
    if (code!==0) {
      if (code===37008) nextIssue=now()+30000;
      return failure(code);
    }
    const qr=d && publicQR(d);
    if (!qr || !text(d.device_code) || !Number.isSafeInteger(d.expires_in) || d.expires_in<1 ||
        !Number.isSafeInteger(d.interval) || d.interval<1) return problem('官方授权信息不完整，未展示二维码。');
    const deadline=issued+d.expires_in*1000;
    if (now()>=deadline) return expired();
    const interval=Math.max(3000,d.interval*1000);
    flow={app,attempt,device:d.device_code,deadline,interval,next:now()+interval};
    return {...waiting(flow),userCode:d.user_code,qr};
  }

  function accountData(app,d,old) {
    if (!text(d?.open_id) || (old && old.open_id!==d.open_id) || !text(d.access_token) ||
        !text(d.refresh_token) || !Number.isSafeInteger(d.expire_time) || d.expire_time<=secs() ||
        !Number.isSafeInteger(d.refresh_expire_time) || d.refresh_expire_time<=secs() ||
        !Array.isArray(d.scope) || !d.scope.includes('basic_info')) return null;
    return {app_id:app.app_id, binding:old?.binding || randomUUID(),open_id:d.open_id,
      access_token:d.access_token,refresh_token:d.refresh_token,expire_time:d.expire_time,
      refresh_expire_time:d.refresh_expire_time,boundAt:old?.boundAt || now(),name:old?.name || '',checkedAt:0};
  }
  async function identify(a) {
    const {code,data}=await request('batch_get_min_user_info',null,a.access_token);
    if (code!==0) return code;
    if (data?.open_id!==a.open_id) return -1;
    a.name=typeof data.nickname==='string'?data.nickname.slice(0,100):'';
    a.checkedAt=now();
    await vault.write(a);
    return 0;
  }
  async function poll(attempt) {
    const f=flow;
    if (!f || f.attempt!==attempt) return expired();
    if (now()>=f.deadline) {flow=null;return expired();}
    if (now()<f.next) return waiting(f);
    f.next=now()+f.interval;
    const {code,data}=await request('device/token',{...f.app,device_code:f.device});
    if (flow!==f) return {phase:'cancelled'};
    if ([37002,37009,37003].includes(code)) {
      if (now()>=f.deadline) {flow=null;return expired();}
      if (code===37003) f.interval+=5000;
      if (code===37009) f.scanned=true;
      f.next=now()+f.interval;
      return waiting(f);
    }
    flow=null; // The code is single-use, even when the subsequent profile lookup fails.
    if (code===37001) return expired();
    if (code!==0) return failure(code);
    const account=accountData(f.app,data);
    if (!account) return problem('授权信息无效或未获得基本资料权限，请重新授权。');
    await vault.write(account);
    try {
      const check=await identify(account);
      if (inactive.has(check) || check===-1) return invalidate();
    } catch { /* Token exchange succeeded. Nickname can be retrieved on the next check. */ }
    return status(account);
  }
  async function invalidate() {
    await vault.clear();
    return {phase:'ready',notice:'本机授权已失效，请重新扫码。'};
  }
  async function useAccount(action,app,a) {
    if (a.refresh_expire_time<=secs()) return invalidate();
    let renew=a.expire_time<=secs();
    if (!renew && action==='check') {
      const code=await identify(a);
      if (code===0) return status(a);
      if (inactive.has(code)) return invalidate();
      if (!invalidAccess.has(code)) return failure(code);
      renew=true;
    }
    if (renew) {
      const {code,data}=await request('refresh_token',{app_id:app.app_id,refresh_token:a.refresh_token});
      if (inactive.has(code) || invalidAccess.has(code)) return invalidate();
      if (code!==0) return failure(code);
      const updated=accountData(app,data,a);
      if (!updated) return problem('刷新后的身份或权限不匹配，请在小红书 App 内检查授权。');
      await vault.write(updated);
      a=updated;
      if (action==='check') {
        const result=await identify(a);
        if (inactive.has(result)) return invalidate();
        return result===0?status(a):failure(result);
      }
    }
    const {code,data}=await request('revoke',{...app,access_token:a.access_token,reason:'user_unbind'});
    if (code!==0 && code!==37013) return failure(code);
    if (data?.open_id && data.open_id!==a.open_id) return problem('平台返回的账号不一致，请手动核对授权。');
    await vault.clear();
    return {phase:'ready',notice:'已解除小红书授权并清除本机绑定。'};
  }

  async function run(action,body={}) {
    if (!vault.supported) return {phase:'unsupported'};
    if (flow && now()>=flow.deadline) flow=null;
    if (action==='cancel') {
      if (flow && flow.attempt===body?.attempt) flow=null;
      return {phase:'cancelled'};
    }
    if (busy) return problem('已有账号操作正在执行，请稍后重试。');
    busy=true;
    try {
      if (action==='poll') return await poll(body?.attempt);
      const account=await vault.read();
      if (action==='status' && account) return status(account);
      if (['forget','revoke','check'].includes(action) && (!account || body?.binding!==account.binding))
        return problem('本机绑定已变化，请重新查看账号。');
      if (action==='forget') {
        await vault.clear();
        return {phase:'ready',notice:'已清除本机绑定。平台授权可在小红书 App 内解除。'};
      }
      const configured=await vault.app();
      if (!configured) return {phase:'setup'};
      const app={app_id:configured.app_id,app_secret:configured.app_secret};
      if (account && account.app_id!==app.app_id) return problem('应用配置已变更，请先清除原来的本机绑定。');
      if (action==='status') return {phase:'ready'};
      if (action==='start') return account?status(account):await issue(app);
      if (action==='check' || action==='revoke') return await useAccount(action,app,account);
      return problem('不支持的账号操作。');
    } catch {
      // Never forward or log raw network, vault or provider errors.
      if (action==='poll') flow=null;
      return problem('未完成操作。请检查网络及当前 Windows 用户的本机凭据，再查看绑定状态。');
    } finally {busy=false;}
  }
  return {run};
}
module.exports={createAccount,permittedHere};
