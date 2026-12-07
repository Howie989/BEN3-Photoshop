/* CEP Node integration. No listener, shell command, remote image transfer or telemetry. */
'use strict';
const nreq = typeof cep_node !== 'undefined' ? cep_node.require : require;
const fs = nreq('fs'), path = nreq('path'), os = nreq('os');
const spawn = nreq('child_process').spawn;
const root = decodeURI(window.__adobe_cep__.getSystemPath('extension')).replace(/^file:\/\//, '').replace(/^\/(\w:)/, '$1');
const configPath = path.join(root, 'config.json');
let child = null, busy = false, deviceInitialized = false;
const $ = id => document.getElementById(id);
function status(t) { $('status').textContent = t; }
function state(v) {
  busy = v;
  ['run','check','device','refine','smooth','feather','edge-shift','auto-refine'].forEach(id => { $(id).disabled = v; });
  $('cancel').disabled = !v;
}
function edgeSettings() {
  const settings = {
    smooth: parseFloat($('smooth').value),
    feather: parseFloat($('feather').value),
    shift: parseFloat($('edge-shift').value)
  };
  if (!Number.isInteger(settings.smooth) || settings.smooth < 0 || settings.smooth > 20 ||
      !Number.isFinite(settings.feather) || settings.feather < 0 || settings.feather > 30 ||
      !Number.isInteger(settings.shift) || Math.abs(settings.shift) > 30) {
    throw Error('平滑输入 0–20 的整数，羽化输入 0–30，边缘偏移输入 −30 到 30 的整数。');
  }
  return settings;
}
function edgeSummary(settings) {
  const {smooth, feather, shift} = settings;
  const edge = shift ? ' · ' + (shift > 0 ? '扩展 ' : '收缩 ') + Math.abs(shift) + ' px' : '';
  return '平滑 ' + smooth + ' px · 羽化 ' + feather + ' px' + edge;
}
function config() {
  if (!fs.existsSync(configPath)) throw Error('尚未安装。请先运行安装.cmd，然后重新打开面板。');
  const c = JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''));
  for (const key of ['python', 'worker', 'model', 'source']) if (!c[key] || !fs.existsSync(c[key])) throw Error('找不到 ' + key + '，请重新运行安装.cmd。');
  if (!deviceInitialized) { if (c.default_device === 'cpu') $('device').value = 'cpu'; deviceInitialized = true; }
  return c;
}
function jsx(code) {
  return new Promise((resolve, reject) => window.__adobe_cep__.evalScript(code, r => {
    try { const obj = JSON.parse(r); if (!obj.ok) throw Error(obj.error || 'Photoshop 操作失败'); resolve(obj); }
    catch (e) { reject(Error(e.message + (r === 'EvalScript error.' ? '（请重新打开面板）' : ''))); }
  }));
}
function worker(c, args) {
  return new Promise((resolve, reject) => {
    let buffer = '', errors = '', result = null, ended = false;
    const decoder = new (nreq('string_decoder').StringDecoder)('utf8');
    const proc = child = spawn(c.python, [c.worker].concat(args), {windowsHide:true, shell:false,
      env:Object.assign({}, nreq('process').env, {PYTHONUTF8:'1', PYTHONIOENCODING:'utf-8', HF_HUB_OFFLINE:'1', TRANSFORMERS_OFFLINE:'1'})});
    const timeout = setTimeout(() => { proc.kill(); }, 15 * 60 * 1000);
    proc.stdout.on('data', b => {
      buffer += decoder.write(b); const lines = buffer.split('\n'); buffer = lines.pop();
      lines.forEach(line => { try { const m = JSON.parse(line); if (m.status) status(m.status); if (m.ok !== undefined) result = m; } catch (_) {} });
    });
    proc.stderr.on('data', b => { errors = (errors + b.toString('utf8')).slice(-5000); });
    proc.on('error', e => { if (ended) return; ended = true; clearTimeout(timeout); child = null; reject(e); });
    proc.on('close', code => {
      if (ended) return; ended = true; clearTimeout(timeout); child = null;
      if (code === 0 && result && result.ok) resolve(result);
      else reject(Error(result && result.error || (code === null ? '任务已取消或超时，模型进程已退出。' : '推理失败：' + errors.slice(-1500))));
    });
  });
}
async function check() {
  if (busy) return; state(true);
  try { const host = await jsx('BEN3PS.ping()'); const c = config(); status('检查依赖…'); const r = await worker(c, ['--check', '--source', c.source, '--model', c.model]); status('Photoshop ' + host.version + ' 连接正常\n' + r.message); }
  catch(e) { status(e.message); } finally { state(false); }
}
async function run() {
  if (busy) return; state(true); let dir = null;
  try {
    const edges = $('auto-refine').checked ? edgeSettings() : null;
    const c = config(); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'BEN3-PS-'));
    const input = path.join(dir, 'input.png'), output = path.join(dir, 'mask.png');
    status('读取选中图层…');
    const capture = await jsx('BEN3PS.exportLayer(' + JSON.stringify(input) + ')');
    const r = await worker(c, ['--source', c.source, '--model', c.model, '--input', input, '--output', output,
      '--device', $('device').value, '--input-size', String(capture.inputWidth), String(capture.inputHeight),
      '--canvas-size', String(capture.width), String(capture.height)]);
    if (!fs.existsSync(output)) throw Error('没有生成蒙版文件。');
    status(edges ? '正在修边并生成蒙版…' : '将蒙版写回 Photoshop…');
    const result = await jsx('BEN3PS.applyMask(' + [output,capture.documentId,capture.layerId,capture.history,edges].map(value => JSON.stringify(value)).join(',') + ')');
    const device = r.precision || r.device;
    const fallback = r.fallback_from && r.fallback_from.length ? '（自动回退）' : '';
    const details = '完成 · ' + device + fallback + ' · ' + r.seconds + ' 秒\n蒙版 ' + r.mask_size.join(' × ') + ' · 灰度 ' + r.mask_range.join('–');
    const refined = edges ? '\n已应用修边 · ' + edgeSummary(edges) : '';
    status(details + refined + '\n' + (result.verified ? '已选中蒙版并切换画笔，可直接修边。' : '已写入蒙版，请检查缩略图。本机 Photoshop 未返回可用的蒙版像素统计。'));
  } catch (e) { status(e.message); }
  finally {
    if (dir) { ['input.png','mask.png','mask.part.png'].forEach(f=> { try { fs.unlinkSync(path.join(dir,f)); } catch (_) {} }); try { fs.rmdirSync(dir); } catch (_) {} }
    state(false);
  }
}
async function refine() {
  if (busy) return;
  state(true);
  $('cancel').disabled = true;
  try {
    const edges = edgeSettings();
    status('正在复制图层并修边…');
    await jsx('BEN3PS.refineMask(' + edges.feather + ',' + edges.shift + ',' + edges.smooth + ')');
    status('修边副本已生成 · ' + edgeSummary(edges) + '\n切换原图层和副本的可见性可对比。');
  } catch (e) { status(e.message); }
  finally { state(false); }
}
$('run').onclick = run;
$('refine').onclick = refine;
$('cancel').onclick = () => { if (child) { status('正在取消…'); child.kill(); } };
$('check').onclick = check;
window.addEventListener('beforeunload', () => { if(child) child.kill(); });
check();
