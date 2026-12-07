const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const code = fs.readFileSync(path.join(__dirname, '../extension/jsx/host.jsx'), 'utf8');

function run({existing = false, retry = false, writeFails = false, silentWrite = false, testEdge = false, edges, maskPixels}) {
  const trace = [];
  const size = {as: () => 32};
  const history = {name: 'Original'};
  const rgb = Array.from({length:3}, () => ({kind:'component'}));
  const source = {id: 7, name: 'Background', typename: 'ArtLayer', visible: true, allLocked: true};
  const copy = {...source, id: 8, isBackgroundLayer: true, hasMask: existing};
  const layers = new Map([[source.id,source],[copy.id,copy]]);
  let nextId=9;
  function duplicate() {
    assert.equal(this,doc.activeLayer);
    const layer={...this,id:nextId++,maskPixels:this.maskPixels.slice()};
    layers.set(layer.id,layer);
    return layer;
  }
  source.duplicate = () => copy;
  copy.duplicate=duplicate;
  const alpha = {name: 'Gray', remove() { trace.push('remove-alpha'); }};
  const selection = {
    get bounds() { throw Error('No selection'); },
    load(channel) { assert.equal(channel,alpha); trace.push('load-alpha'); },
    deselect() {}
  };
  const doc = {
    id: 1, mode: 'RGB', bitsPerChannel: 8, width: size, height: size, activeLayer: source,
    activeHistoryState: history, historyStates: [history], channels: rgb, activeChannels: rgb, selection,
    duplicate: () => temp
  };
  const temp = {...doc, typename: 'Document', convertProfile() {}, close() {}, saveAs() {}};
  temp.activeLayer = {...source, parent: temp};
  temp.layers = [temp.activeLayer];
  const mask = {mode: 'GRAY', bitsPerChannel: 8, width: size, height: size,
    channels: [{duplicate: () => alpha}], close() {}};
  const app = {version: '26.1.1', documents: [doc], activeDocument: doc, open: () => mask};
  class Descriptor {
    putReference(key, value) { this[key] = value; }
    putBoolean(key, value) { this[key] = value; }
    putEnumerated(key, type, value) { this[key] = value; }
    putClass(key, value) { this[key] = value; }
    putDouble() {}
    putUnitDouble(key, unit, value) { this[key] = value; }
    putObject(key, type, value) { this[key] = value; }
  }
  class Reference {
    putProperty() {}
    putClass(value) { this.className = value; }
    putName(type, name) { this.name = name; }
    putEnumerated(type, key, value) { this.enumeration = value; }
    putIdentifier(type, id) { this.id = id; }
  }
  let activeChannel = null;
  const env = vm.createContext({
    app, DocumentMode: {RGB: 'RGB', GRAYSCALE: 'GRAY'}, BitsPerChannelType: {EIGHT: 8, THIRTYTWO: 32},
    DialogModes: {NO: 0}, Intent: {}, PNGSaveOptions: function () {},
    Extension: {}, File: function () {}, SaveOptions: {}, SelectionType: {}, ChannelType:{COMPONENT:'component'},
    ElementPlacement: {}, ActionDescriptor: Descriptor, ActionReference: Reference,
    charIDToTypeID: x => x, stringIDToTypeID: x => x,
    executeActionGet: r => ({
      hasKey: key => (layers.has(r.id) && key === 'hasUserMask') || (r.enumeration==='Msk ' && key==='Hstg'),
      getBoolean: () => layers.get(r.id)?.hasMask,
      getList: () => {
        const counts = new Array(256).fill(0);
        if(doc.activeLayer.maskPixels) for (const v of doc.activeLayer.maskPixels) counts[v]++;
        else counts[255]=1024;
        return {count:256,getInteger:i=>counts[i]};
      }
    }),
    executeAction(event, d) {
      if (event === 'slct') {
        if (d.null.id) doc.activeLayer = layers.get(d.null.id);
        activeChannel = d.null.enumeration;
      } else if (event === 'Mk  ' && d['Nw  '] === 'Chnl') {
        assert.equal(doc.activeLayer, copy);
        assert.equal(copy.allLocked, false);
        assert.equal(copy.isBackgroundLayer, false);
        trace.push('make');
        if (retry && !d['At  '].id) throw Error('Make currently unavailable');
        copy.hasMask = true;
        if(d.Usng==='RvlS')copy.maskPixels=maskPixels;
        else assert.equal(d.Usng,'RvlA');
      } else if (event === 'Dlt ') {
        assert.equal(d.Aply,false);
        copy.hasMask = false;
      } else if (event === 'AppI') {
        assert.equal(activeChannel, 'Msk ');
        assert.equal(d.With['T   '].name, alpha.name);
        assert.equal(d.With.Clcl, existing ? 'Mltp' : 'Nrml');
        trace.push('write');
        if (writeFails) throw Error('Apply Image unavailable');
        if(!silentWrite)copy.maskPixels = maskPixels;
      } else if (event === 'Mk  ' && d.null.className === 'contentLayer') {
        doc.activeLayer = {move() {}};
      } else if (event === 'Mdn ') {
        assert.equal(activeChannel,'Msk ');
        trace.push(['median',d['Rds ']]);
      } else if (event === 'maximum' || event === 'minimum') {
        assert.equal(activeChannel,'Msk ');
        assert.equal(d.preserveShape,'roundness');
        trace.push([event,d['Rds ']]);
      } else if (event === 'setd') {
        assert.equal(d.null.id,doc.activeLayer.id);
        doc.activeLayer.feather=d['T   '].userMaskFeather;
        trace.push(['feather',d['T   '].userMaskFeather]);
      }
    }
  });
  doc.suspendHistory = (label, expression) => {
    doc.activeHistoryState = {name: label};
    vm.runInContext(expression, env);
  };
  vm.runInContext(code, env);
  const capture = JSON.parse(env.BEN3PS.exportLayer('input.png'));
  assert.equal(capture.ok, true, capture.error);
  const result = JSON.parse(env.BEN3PS.applyMask('mask.png', 1, 7, capture.history, edges));
  assert.equal(result.ok, !writeFails, result.error);
  assert.equal(source.allLocked, true);
  assert.equal(source.visible, writeFails);
  if (writeFails) {
    assert.equal(doc.activeHistoryState, history);
    assert.equal(doc.activeLayer, source);
    assert.match(result.error, /写入灰度蒙版.*26\.1\.1/);
  } else {
    assert.deepEqual(copy.maskPixels, maskPixels);
    assert.equal(app.currentTool, 'paintbrushTool');
    assert.equal(doc.activeLayer, copy);
    assert.equal(activeChannel, 'Msk ');
    assert.ok(trace.includes('remove-alpha'));
  }
  assert.equal(trace.filter(item => item === 'make').length, existing ? 0 : retry || silentWrite ? 2 : 1);
  assert.equal(trace.includes('load-alpha'),silentWrite);
  if (edges) {
    assert.deepEqual(trace.slice(-4),[['median',1],['minimum',1],['feather',0.8],'remove-alpha']);
    assert.equal(doc.activeHistoryState.name,'BEN3 本地抠图');
  }
  if (testEdge) {
    assert.equal(JSON.parse(env.BEN3PS.refineMask(1.2,2,1)).ok,true);
    const first=doc.activeLayer;
    assert.notEqual(first.id,copy.id);
    assert.equal(first.name,'BEN3 抠图（修边）');
    assert.equal(first.visible,true);
    assert.equal(copy.visible,false);
    assert.equal(copy.feather,0.8);
    assert.equal(first.feather,1.2);
    assert.equal(activeChannel,'Msk ');
    assert.equal(JSON.parse(env.BEN3PS.refineMask(0,-1)).ok,true);
    assert.equal(first.visible,false);
    assert.equal(first.feather,1.2);
    assert.equal(JSON.parse(env.BEN3PS.refineMask(2,0)).ok,true);
    assert.deepEqual(trace.slice(-6),[['median',1],['maximum',2],['feather',1.2],['minimum',1],['feather',0],['feather',2]]);
    assert.equal(JSON.parse(env.BEN3PS.refineMask(1,100)).ok,false);
  }
}

run({testEdge: true, edges: {smooth:1, feather:0.8, shift:-1}, maskPixels: [0, 90, 255]});
run({retry: true, maskPixels: [0, 20, 90]});
run({existing: true, maskPixels: [0, 64, 255]});
run({existing: true, writeFails: true, maskPixels: [0, 64, 255]});
run({silentWrite: true, maskPixels: [0, 64, 255]});
console.log('PASS: mask writeback, locked copy, alternative Make target, existing mask and rollback (simulated Photoshop).');
