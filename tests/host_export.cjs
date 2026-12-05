// Regression: do not issue Photoshop Show for an already-visible background;
// activate the returned duplicate explicitly before changing visibility.
const vm=require('vm'),fs=require('fs'),assert=require('assert');
const code=fs.readFileSync(require('path').join(__dirname,'../extension/jsx/host.jsx'),'utf8');
for(const [initiallyVisible, canvasWidth, canvasHeight] of [[true,1000,1000],[false,9000,3000]]) {
  let changes=0,exported=false;
  const history={name:'Open'}, unit=value=>({as:()=>value});
  const original={id:1,mode:'RGB',bitsPerChannel:8,historyStates:[history],activeHistoryState:history,width:unit(canvasWidth),height:unit(canvasHeight)};
  const temp={...original,id:2,typename:'Document',channels:[{},{},{}],convertProfile:()=>{},close:()=>{},
    resizeImage(w,h){this.width=w;this.height=h;},saveAs:()=>{exported=true;}};
  const app={documents:[original],activeDocument:original,displayDialogs:1};
  const selected={id:8,typename:'ArtLayer',name:'背景',parent:temp};
  let visible=initiallyVisible;
  Object.defineProperty(selected,'visible',{get:()=>visible,set:v=>{assert.equal(app.activeDocument,temp);if(visible===v)throw Error('命令显示当前不可用');visible=v;changes++;}});
  temp.layers=[selected];temp.activeLayer=selected;
  original.activeLayer={id:7,typename:'ArtLayer',grouped:false};original.duplicate=()=>temp;
  const env={app,DocumentMode:{RGB:'RGB'},BitsPerChannelType:{THIRTYTWO:32,EIGHT:8},DialogModes:{NO:0},Intent:{RELATIVECOLORIMETRIC:0},PNGSaveOptions:function(){},Extension:{LOWERCASE:0},UnitValue:unit,ResampleMethod:{BICUBIC:0},File:function(p){this.path=p;},SaveOptions:{DONOTSAVECHANGES:0},ActionReference:function(){this.putProperty=()=>{};this.putEnumerated=()=>{};},executeActionGet:()=>({hasKey:()=>false}),charIDToTypeID:x=>x,stringIDToTypeID:x=>x};
  vm.createContext(env);vm.runInContext(code,env);
  const result=JSON.parse(env.BEN3PS.exportLayer('test.png'));
  assert.equal(result.ok,true,JSON.stringify(result));assert.equal(exported,true);
  assert.equal(result.width,canvasWidth);assert.equal(result.height,canvasHeight);
  assert.equal(result.inputWidth,Math.min(canvasWidth,2048));
  assert.equal(result.inputHeight,canvasWidth>2048?683:canvasHeight);
  assert.equal(changes,initiallyVisible?0:1);assert.equal(app.activeDocument,original);assert.equal(app.displayDialogs,1);
}
console.log('PASS: visible background and hidden layer export regressions (simulated Photoshop).');
