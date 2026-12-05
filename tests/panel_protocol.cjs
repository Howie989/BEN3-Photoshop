// Exercise the real panel's process lifecycle with a simulated Photoshop host and worker.
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const {EventEmitter} = require('events');
const assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'BEN3-panel-test-'));
const elements = new Map();
function el(id) { if(!elements.has(id)) elements.set(id, {disabled:false,value:'auto',textContent:''}); return elements.get(id); }
let mode='check', applied=0, proc;
try {
  ['python.exe','worker.py','model.pth','source'].forEach(n=>fs.writeFileSync(path.join(tmp,n), 'test'));
  const cfg={python:path.join(tmp,'python.exe'),worker:path.join(tmp,'worker.py'),model:path.join(tmp,'model.pth'),source:path.join(tmp,'source'),default_device:'cpu'};
  fs.writeFileSync(path.join(tmp,'config.json'),JSON.stringify(cfg));
  const adobe={getSystemPath:()=>tmp,evalScript:(code, cb)=>{
    if(code.startsWith('BEN3PS.ping'))return cb('{"ok":true,"version":"27.11"}');
    if(code.startsWith('BEN3PS.exportLayer')) {const file=JSON.parse(code.slice(code.indexOf('(')+1,-1));fs.writeFileSync(file,'input');return cb('{"ok":true,"documentId":3,"layerId":7,"history":"token","width":9000,"height":3000,"inputWidth":2048,"inputHeight":683}');}
    if(code.startsWith('BEN3PS.applyMask')) {
      const args=JSON.parse('['+code.slice(code.indexOf('(')+1,-1)+']');
      assert.deepEqual(args[4],el('auto-refine').checked ? {smooth:1,feather:0.8,shift:-1} : null);
      applied++;
      return cb('{"ok":true,"verified":true}');
    }
    if(code==='BEN3PS.refineMask(0.8,-1,1)')return cb('{"ok":true}');
    throw Error(code);
  }};
  function fakeSpawn(executable,args,options) {
    assert.equal(executable,cfg.python);assert.equal(options.shell,false);assert.equal(options.windowsHide,true);
    assert.equal(options.env.HF_HUB_OFFLINE,'1');
    proc=new EventEmitter();proc.stdout=new EventEmitter();proc.stderr=new EventEmitter();proc.kill=()=>{setImmediate(()=>proc.emit('close',null));};
    const current=proc, outcome=mode;
    setImmediate(()=>{
      if(outcome==='cancel')return;
      if(outcome==='error'){current.stdout.emit('data',Buffer.from('{"ok":false,"error":"OOM test"}\n'));current.emit('close',1);return;}
      const oi=args.indexOf('--output');if(oi>=0)fs.writeFileSync(args[oi+1],'mask');
      if(oi>=0)assert.deepEqual(Array.from(args.slice(-6)),['--input-size','2048','683','--canvas-size','9000','3000']);
      const data=Buffer.from(JSON.stringify({ok:true,message:'中文环境就绪',device:'CPU',seconds:1,mask_size:[9000,3000],mask_range:[0,255]})+'\n');
      const split=data.indexOf(Buffer.from('中'))+1;
      current.stdout.emit('data',data.subarray(0,split));current.stdout.emit('data',data.subarray(split));current.emit('close',0);
    });return current;
  }
  const context=vm.createContext({require:n=>n==='child_process'?{spawn:fakeSpawn}:require(n),window:{__adobe_cep__:adobe,addEventListener:()=>{}},document:{getElementById:el},setTimeout,clearTimeout,console});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension/panel.js'),'utf8'),context);
  async function settle() {for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));}
  (async()=>{
    await settle();assert.match(el('status').textContent,/连接正常/);assert.match(el('status').textContent,/中文环境就绪/);assert.equal(el('device').value,'cpu');
    mode='success';el('auto-refine').checked=true;
    el('smooth').value='1';el('feather').value='0.8';el('edge-shift').value='-1';
    await el('run').onclick();assert.equal(applied,1);assert.match(el('status').textContent,/已应用修边.*平滑 1 px/);assert.equal(el('run').disabled,false);
    await el('refine').onclick();assert.match(el('status').textContent,/收缩 1 px/);assert.equal(el('edge-shift').value,'-1');
    mode='error';await el('run').onclick();assert.equal(applied,1);assert.match(el('status').textContent,/OOM test/);
    mode='cancel';const pending=el('run').onclick();await settle();el('cancel').onclick();await pending;assert.equal(applied,1);assert.equal(el('run').disabled,false);
    assert.equal(fs.readdirSync(os.tmpdir()).filter(n=>n.startsWith('BEN3-PS-')).length,0);
    console.log('PASS: host ping, chunked worker protocol, successful writeback, failure protection, cancellation and cleanup (simulated host/model).');
  })().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(tmp,{recursive:true,force:true}));
} catch(e){fs.rmSync(tmp,{recursive:true,force:true});throw e;}
