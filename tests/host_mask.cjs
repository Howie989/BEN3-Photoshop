const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const code = fs.readFileSync(path.join(__dirname, '../extension/jsx/host.jsx'), 'utf8');

function run({existing = false, retry = false, writeFails = false, maskPixels}) {
  const trace = [];
  const size = {as: () => 32};
  const history = {name: 'Original'};
  const rgb = [{}, {}, {}];
  const source = {id: 7, name: 'Background', typename: 'ArtLayer', visible: true, allLocked: true};
  const copy = {...source, id: 8, isBackgroundLayer: true, hasMask: existing};
  source.duplicate = () => copy;
  const alpha = {name: 'Gray', remove() { trace.push('remove-alpha'); }};
  const selection = {
    get bounds() { throw Error('No selection'); },
    load() { throw Error('Model alpha must not be loaded as a selection'); }
  };
  const doc = {
    id: 1, mode: 'RGB', bitsPerChannel: 8, width: size, height: size, activeLayer: source,
    activeHistoryState: history, historyStates: [history], channels: rgb, activeChannels: rgb, selection,
    duplicate: () => temp
  };
  const temp = {...doc, typename: 'Document', convertProfile() {}, close() {}, exportDocument() {}};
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
    putUnitDouble() {}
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
    DialogModes: {NO: 0}, Intent: {}, ExportOptionsSaveForWeb: function () {},
    SaveDocumentType: {}, ExportType: {}, File: function () {}, SaveOptions: {},
    ElementPlacement: {}, ActionDescriptor: Descriptor, ActionReference: Reference,
    charIDToTypeID: x => x, stringIDToTypeID: x => x,
    executeActionGet: r => ({
      hasKey: key => r.id === copy.id && key === 'hasUserMask',
      getBoolean: () => copy.hasMask
    }),
    executeAction(event, d) {
      if (event === 'slct') {
        if (d.null.id) doc.activeLayer = d.null.id === copy.id ? copy : source;
        activeChannel = d.null.enumeration;
      } else if (event === 'Mk  ' && d['Nw  '] === 'Chnl') {
        assert.equal(doc.activeLayer, copy);
        assert.equal(copy.allLocked, false);
        assert.equal(copy.isBackgroundLayer, false);
        assert.equal(d.Usng, 'RvlA');
        trace.push('make');
        if (retry && !d['At  '].id) throw Error('Make currently unavailable');
        copy.hasMask = true;
      } else if (event === 'AppI') {
        assert.equal(activeChannel, 'Msk ');
        assert.equal(d.With['T   '].name, alpha.name);
        assert.equal(d.With.Clcl, existing ? 'Mltp' : 'Nrml');
        trace.push('write');
        if (writeFails) throw Error('Apply Image unavailable');
        copy.maskPixels = maskPixels;
      } else if (event === 'Mk  ' && d.null.className === 'contentLayer') {
        doc.activeLayer = {move() {}};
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
  const result = JSON.parse(env.BEN3PS.applyMask('mask.png', 1, 7, capture.history));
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
  assert.equal(trace.filter(item => item === 'make').length, existing ? 0 : retry ? 2 : 1);
}

run({maskPixels: [0, 0, 0]});
run({retry: true, maskPixels: [0, 20, 90]});
run({existing: true, maskPixels: [0, 64, 255]});
run({writeFails: true, maskPixels: [0, 64, 255]});
console.log('PASS: mask writeback, locked copy, alternative Make target, existing mask and rollback (simulated Photoshop).');
