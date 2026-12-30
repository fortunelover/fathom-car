'use strict';
const {compare}=require('./series-peers');

const concrete=v=>typeof v==='string' && v.trim() && !/^(?:-|—|暂无|无|未知|●|○|选配|标配)$/.test(v);
function read(specs,...names) {
  return names.map(name=>specs[name]).find(concrete) || '';
}

const noEngine=s=>/纯电|燃料电池/.test(s['能源类型']) || /^纯电动$/.test(s['发动机']);
function facts(t) {
  const s=t.specs;
  const get=(...names)=>read(s,...names);
  const unit=(k,u)=>get(k) ? get(k)+' '+u : '';
  const range=['CLTC','WLTC','NEDC'].find(k=>get(k+'纯电续航里程(km)'));
  const motor=[get('驱动电机数'),unit('电动机总功率(kW)','kW')].filter(Boolean).join(' · ');
  return [
    ['能源类型',get('能源类型')],['发动机',!noEngine(s)&&get('发动机')],['电机',motor],
    ['标称续航',range && range+' '+unit(range+'纯电续航里程(km)','km')],
    ['电池能量',unit('电池能量(kWh)','kWh')],['变速箱',get('变速箱','变速箱类型')],
    ['最大功率',unit('最大功率(kW)','kW')],['官方零百',unit('官方0-100km/h加速(s)','秒')],
    ['综合油耗',get('WLTC综合油耗(L/100km)') && 'WLTC '+unit('WLTC综合油耗(L/100km)','L/100km')],
    ['车身',get('车身结构')],['轴距',unit('轴距(mm)','mm')],['发动机型号',!noEngine(s)&&get('发动机型号')],
  ].filter(([,v])=>v);
}

function overview(t,peers) {
  const s=t.specs;
  const get=(...names)=>read(s,...names);
  const notes=[];
  const body=get('车身结构'), width=Number(get('宽度(mm)')), length=Number(get('长度(mm)'));
  const gearbox=get('变速箱','变速箱类型'),engine=get('发动机'),engineCode=get('发动机型号');
  const battery=Number(get('电池能量(kWh)'));
  if(engine && !noEngine(s) && !/^(电动|纯电)/.test(engine)) {
    const line=[engineCode&&'代号 '+engineCode,gearbox&&'匹配'+gearbox].filter(Boolean).join('，');
    notes.push({title:'动力组合',body:'这款车搭载 '+engine+' 发动机'+(line?'，'+line:'')+'。'+
      (get('燃油标号')?'配置表标注的燃油标号为 '+get('燃油标号')+'。':'')});
  }
  if (battery>0) {
    const time=Number(get('电池快充时间(小时)')), band=get('电池快充电量范围(%)');
    const range=['CLTC','WLTC','NEDC'].find(k=>get(k+'纯电续航里程(km)'));
    const motor=[get('电机布局'),get('驱动电机数')].filter(Boolean).join('');
    const plug=/增程|插电/.test(get('能源类型'));
    notes.push({title:plug?'纯电通勤的边界':'电池与补能',body:(motor?'采用'+motor+'，':'')+
      '电池能量 '+battery+' kWh'+(range?'，'+range+' 纯电续航 '+get(range+'纯电续航里程(km)')+' km':'')+
      '。'+(band && time>0 ? '资料标注快充 '+band.replace(/%$/,'')+'% 约需 '+Number((time*60).toFixed(1))+' 分钟。':'')+
      (range?'判断能否跑完常走的路线，还要看低温、高速和空调下的实际电耗。':'')});
  }
  if(width>900 && length>1000) {
    const seats=Number(body.match(/(\d+)座/)?.[1]);
    notes.push({title:'日常用车',body:(body?'这款为'+body+'，':'')+'车长 '+length+' mm，车宽 '+width+' mm。'+
      (seats>=6?'看车时把所有座椅立起，再试试放常用行李。第三排进出和满员储物要一起看。':
       seats===2?'如果经常两人出行，带两件常用行李去试装，特别留意尾厢开口和收纳位置。':
       '量一下固定车位的净宽，预留两侧开门和后视镜的空间。')});
  }
  const best=(peers?.contrasts||[]).filter(c=>Math.abs(c.delta)>0).sort((a,b)=>Math.abs(b.delta/b.median)-Math.abs(a.delta/a.median))[0];
  if (best) {
    const word=best.label==='官方零百加速'?(best.delta>0?'多用':'少用'):(best.delta>0?'高出':'低于');
    const extra=best.label==='轴距'?'车内实际空间还取决于座椅位置和地板布局。':
      best.label==='最大功率'?'加速感受还受车重和传动系统影响。':'';
    notes.unshift({title:'同级差异',body:'在同一年款、同级别、同能源且指导价接近的 '+best.count+' 个其他车系中，'+best.label+
      '的中位数为 '+best.median+' '+best.unit+'。这款为 '+best.value+' '+best.unit+'，'+word+' '+Math.abs(best.delta)+' '+best.unit+'。'+extra});
  }
  return notes;
}

function inspect(t) {
  const s=t.specs, checks=[];
  const get=(...names)=>read(s,...names);
  const add=(label,proof,body)=>checks.push({label,proof,body});
  const fitted=k=>s[k]==='●'||s[k]==='标配'||s[k]==='支持';
  const body=get('车身结构');
  const gearbox=get('变速箱','变速箱类型');
  const engine=noEngine(s)?'':get('发动机型号','发动机');
  const battery=get('电池能量(kWh)');
  if(/敞篷/.test(body)) add('开合车顶',body,'让卖家完整演示开合，检查锁止和密封条，再看看座椅后方、尾厢及地毯下有没有水迹。');
  if(battery) add('核实电池记录',battery+' kWh','索取与这辆车车架号对应的电池检测和维修记录。确认报告日期、里程和是否换过电池包，区分标称容量与当前检测值。');
  if(fitted('快充功能')||fitted('高压快充')) add('确认实际补能条件',get('快充接口位置')||'支持快充','看充电口盖和接口状况，请卖家演示充电。把常用车位、桩位和线长一起核对。');
  if(engine) add('核对动力版本',engine,'对照随车资料、保养单与实车标识，确认发动机型号和维修历史。请卖家保留冷车状态，观察启动后仪表提示。');
  if(gearbox && !/电动|固定齿比|单速/.test(gearbox)) {
    const prompt=/双离合|DCT/.test(gearbox)?'试乘时留意低速跟车、起步和倒车的衔接。':
      /CVT|无级/.test(gearbox)?'试乘时比较缓加速和收油时的响应，留意转速变化与异常振动。':'试乘时留意冷车与热车时的换挡衔接。';
    add('核实传动系统',gearbox,prompt+'对照原厂保养要求查看相关工单。');
  }
  if(fitted('空气悬架')) add('检查悬架功能','标配空气悬架','请卖家演示车身高度调节，查看各侧高度是否一致，询问是否更换过相关部件。');
  const drive=get('驱动方式');
  if((/四驱/.test(t.title)&&/前驱|后驱|两驱/.test(drive))||(/两驱/.test(t.title)&&/四驱/.test(drive)))
    add('核对驱动形式',drive,'款名与驱动方式记录不一致，请按原厂车辆信息核实。');
  else if(/四驱/.test(drive+' '+t.title)) add('辨认四驱版本',get('驱动方式')||'款名标注四驱','对照车辆识别信息和出厂配置，核实四驱结构及相应维修项目，尤其留意卖家对驱动形式的描述。');
  const tire=get('前轮胎规格'),rear=get('后轮胎规格');
  if (tire) add('核对轮胎和轮圈',tire+(rear&&rear!==tire?' / '+rear:''),'核对前后轴实际规格和生产日期，向卖家确认有无改装轮圈，记录下一次更换的预算。');
  if(/(?:6|7|8|9)座/.test(body)) add('试用后排座椅',body,'按日常乘坐人数调整前两排，再实际进出第三排。检查座椅滑轨、折叠及复位是否正常。');
  const options=Object.keys(s).filter(k=>s[k]==='○').slice(0,3);
  if(options.length) add('查选装清单',options.join('、'),'这些项目在资料中列为选装。请卖家出示原始配置清单，并逐项确认实车功能。');
  const assist=['遥控泊车','并线辅助','车道保持辅助系统','倒车影像','全景摄像头','自动泊车入位'].filter(fitted);
  if(assist.length) add('核实辅助功能',assist.join('、'),'核对配置菜单和维修记录，询问摄像头、雷达或玻璃更换后有没有校准记录。');
  if(!engine && !battery) add('确认版本身份',t.title,'请卖家提供车辆识别信息和出厂配置，分别记录生产日期、车型年款与首次上牌日期。');
  add('交叉核实里程',t.year?t.year+' 款':'年款待核','按时间排列保养、维修和检测记录，对照里程变化。对异常空档或读数回退，请卖家说明。');
  return checks;
}

function guide(row,index,groups) {
  const t=row.trims[index];
  if(!t) return {index:null,facts:[],notes:[],checks:[],peers:null};
  const peers=compare(row,index,groups);
  return {index,facts:facts(t),notes:overview(t,peers),checks:inspect(t),peers};
}
module.exports={guide};
