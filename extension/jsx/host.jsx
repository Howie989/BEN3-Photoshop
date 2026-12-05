/* ExtendScript ES3. Original layer is preserved; result gets a mask and gray check background. */
var BEN3PS = (function () {
    var pending = null, captured = null, stage = '';
    function c(s) { return charIDToTypeID(s); }
    function s(v) { return stringIDToTypeID(v); }
    function quote(v) { return '"' + String(v).replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/\r/g,'\\r').replace(/\n/g,'\\n').replace(/\t/g,'\\t') + '"'; }
    function fail(e) { return '{"ok":false,"error":' + quote((stage ? '['+stage+'] ' : '')+(e.message || e)+'（PS '+app.version+(e.line ? '，行 '+e.line : '')+'）') + '}'; }
    function setVisible(layer,value) {
        // Photoshop can reject redundant Show on an already-visible background.
        // Channel/mask targeting must also be reset before layer visibility operations.
        if(layer.visible!==value)layer.visible=value;
    }
    function selectLayer(id) {
        var d=new ActionDescriptor(),r=new ActionReference(); r.putIdentifier(c('Lyr '),id); d.putReference(c('null'),r); d.putBoolean(c('MkVs'),false); executeAction(c('slct'),d,DialogModes.NO);
    }
    function layerFlag(id, name, defaultValue) {
        var r=new ActionReference();r.putIdentifier(c('Lyr '),id);
        var d=executeActionGet(r), key=s(name);
        return d.hasKey(key) ? d.getBoolean(key) : defaultValue;
    }
    function selectRGB(doc) {
        doc.activeChannels=[doc.channels[0],doc.channels[1],doc.channels[2]];
    }
    function selectMask() {
        var d=new ActionDescriptor(),r=new ActionReference();
        r.putEnumerated(c('Chnl'),c('Chnl'),c('Msk '));
        d.putReference(c('null'),r);d.putBoolean(c('MkVs'),false);
        executeAction(c('slct'),d,DialogModes.NO);
    }
    function makeMask(doc, layer) {
        var firstError;
        for(var attempt=0;attempt<2;attempt++) {
            selectLayer(layer.id);
            selectRGB(doc);
            var d=new ActionDescriptor(),r=new ActionReference();
            d.putClass(c('Nw  '),c('Chnl'));
            if(attempt===0)r.putEnumerated(c('Chnl'),c('Chnl'),c('Msk '));
            else r.putIdentifier(c('Lyr '),layer.id);
            d.putReference(c('At  '),r);
            d.putEnumerated(c('Usng'),c('UsrM'),c('RvlA'));
            try { executeAction(c('Mk  '),d,DialogModes.NO); }
            catch(e) { if(!firstError)firstError=e; }
            if(layerFlag(layer.id,'hasUserMask',false))return;
        }
        throw firstError || Error('Photoshop 未创建可编辑的图层蒙版。');
    }
    function writeMask(alpha, multiply) {
        var d=new ActionDescriptor(), blend=new ActionDescriptor(), r=new ActionReference();
        r.putName(c('Chnl'),alpha.name);
        blend.putReference(c('T   '),r);
        blend.putEnumerated(c('Clcl'),c('Clcn'),multiply ? c('Mltp') : c('Nrml'));
        blend.putUnitDouble(c('Opct'),c('#Prc'),100);
        blend.putBoolean(c('PrsT'),false);
        d.putObject(c('With'),c('Clcl'),blend);
        executeAction(c('AppI'),d,DialogModes.NO);
    }
    function enableMask() {
        var d=new ActionDescriptor(),r=new ActionReference(),properties=new ActionDescriptor();
        r.putEnumerated(c('Lyr '),c('Ordn'),c('Trgt'));
        d.putReference(c('null'),r);
        properties.putBoolean(s('userMaskEnabled'),true);
        d.putObject(c('T   '),c('Lyr '),properties);
        executeAction(c('setd'),d,DialogModes.NO);
    }
    function createGrayBackground(doc) {
        var d=new ActionDescriptor(),r=new ActionReference(),content=new ActionDescriptor(),color=new ActionDescriptor();
        r.putClass(s('contentLayer'));d.putReference(c('null'),r);
        color.putDouble(c('Rd  '),128);color.putDouble(c('Grn '),128);color.putDouble(c('Bl  '),128);
        content.putObject(c('Clr '),s('RGBColor'),color);var fill=new ActionDescriptor();fill.putObject(c('Type'),s('solidColorLayer'),content);
        d.putObject(c('Usng'),s('contentLayer'),fill);executeAction(c('Mk  '),d,DialogModes.NO);
        var layer=doc.activeLayer;layer.name='检查背景';return layer;
    }
    function readyToPaint(doc,layer) {
        selectLayer(layer.id);selectMask();
        var d=new ActionDescriptor(),r=new ActionReference();r.putProperty(c('Clr '),c('Clrs'));d.putReference(c('null'),r);executeAction(c('Rset'),d,DialogModes.NO);
        app.currentTool='paintbrushTool';
    }
    function singleLayer() {
        try { var r=new ActionReference(); r.putProperty(c('Prpr'),s('targetLayersIDs'));r.putEnumerated(c('Dcmn'),c('Ordn'),c('Trgt'));var d=executeActionGet(r);if(d.hasKey(s('targetLayersIDs')) && d.getList(s('targetLayersIDs')).count>1) throw Error('请只选择一个产品图层。'); }
        catch(e) { if(String(e.message).indexOf('请只')>=0) throw e; }
    }
    function isolate(container, selected) {
        for(var i=0;i<container.layers.length;i++) {
            var l=container.layers[i], p=selected, ancestor=false;
            while(p && p.typename!=='Document') { if(p.id===l.id){ancestor=true;break;}p=p.parent; }
            stage='导出：图层可见性 '+l.name;
            setVisible(l,ancestor);
            if(ancestor && l.typename==='LayerSet' && l.id!==selected.id) isolate(l,selected);
        }
    }
    function exportLayer(file) {
        var original=null,tmp=null,dialogs=app.displayDialogs;
        try {
            stage='检查文档';
            if(!app.documents.length) throw Error('请先打开产品图片。');
            singleLayer(); original=app.activeDocument;
            if(original.quickMaskMode===true)throw Error('请退出快速蒙版模式，再运行 BEN3。');
            if(original.mode!==DocumentMode.RGB) throw Error('第一版支持 RGB 文档，请先转换为 RGB 模式。');
            if(original.bitsPerChannel===BitsPerChannelType.THIRTYTWO) throw Error('第一版支持 8/16 位文档，请先转换位深。');
            var source=original.activeLayer;
            if(source.typename==='ArtLayer' && source.grouped) throw Error('请先将剪贴图层及其底图合并为智能对象，再抠图。');
            var id=original.id,lid=source.id,history=String(new Date().getTime())+'-'+String(Math.random());
            app.displayDialogs=DialogModes.NO;
            stage='复制临时文档';
            tmp=original.duplicate('__BEN3_INPUT__');
            app.activeDocument=tmp;
            selectRGB(tmp);
            isolate(tmp,tmp.activeLayer);
            stage='转换导出色彩';
            if(tmp.bitsPerChannel!==BitsPerChannelType.EIGHT)tmp.bitsPerChannel=BitsPerChannelType.EIGHT;
            tmp.convertProfile('sRGB IEC61966-2.1',Intent.RELATIVECOLORIMETRIC,true,false);
            var options=new ExportOptionsSaveForWeb();options.format=SaveDocumentType.PNG;options.PNG8=false;options.transparency=true;options.interlaced=false;
            stage='导出 PNG';
            tmp.exportDocument(new File(file),ExportType.SAVEFORWEB,options);
            tmp.close(SaveOptions.DONOTSAVECHANGES);tmp=null;app.activeDocument=original;
            captured={token:history,state:original.activeHistoryState,count:original.historyStates.length,documentId:id,layerId:lid,width:original.width.as('px'),height:original.height.as('px')};
            return '{"ok":true,"documentId":'+id+',"layerId":'+lid+',"history":'+quote(history)+'}';
        } catch(e) {return fail(e);} finally { if(tmp)try{tmp.close(SaveOptions.DONOTSAVECHANGES);}catch(_){} if(original)try{app.activeDocument=original;}catch(_){} app.displayDialogs=dialogs; }
    }
    function commit() {
        var p=pending,doc=app.activeDocument,source=doc.activeLayer,maskDoc=null,alpha=null,selection=null,copy=null,gray=null;
        var dialogs=app.displayDialogs;
        try {
            app.displayDialogs=DialogModes.NO;
            stage='保存选区';
            var hadSelection=false;
            try { hadSelection=!!doc.selection.bounds; }catch(_){}
            if(hadSelection) {
                selection=doc.channels.add();
                doc.selection.store(selection);
                doc.selection.deselect();
            }
            stage='读取蒙版';maskDoc=app.open(new File(p.file));
            if(maskDoc.width.as('px')!==doc.width.as('px') || maskDoc.height.as('px')!==doc.height.as('px'))throw Error('蒙版尺寸与原文档不同，操作已停止。');
            if(maskDoc.mode!==DocumentMode.GRAYSCALE)maskDoc.changeMode(ChangeMode.GRAYSCALE);
            if(maskDoc.bitsPerChannel!==doc.bitsPerChannel)maskDoc.bitsPerChannel=doc.bitsPerChannel;
            alpha=maskDoc.channels[0].duplicate(doc);
            maskDoc.close(SaveOptions.DONOTSAVECHANGES);maskDoc=null;
            app.activeDocument=doc;
            alpha.name='__BEN3_mask_'+p.history;
            selectRGB(doc);
            stage='创建抠图图层';
            copy=source.duplicate(source,ElementPlacement.PLACEBEFORE);
            if(copy.typename==='ArtLayer' && copy.isBackgroundLayer)copy.isBackgroundLayer=false;
            if(copy.allLocked)copy.allLocked=false;
            if(copy.typename==='ArtLayer' && copy.pixelsLocked)copy.pixelsLocked=false;
            if(copy.typename==='ArtLayer' && copy.positionLocked)copy.positionLocked=false;
            if(copy.typename==='ArtLayer' && copy.transparentPixelsLocked)copy.transparentPixelsLocked=false;
            copy.name='BEN3 抠图';setVisible(copy,true);
            selectLayer(copy.id);
            selectRGB(doc);
            var existing=layerFlag(copy.id,'hasUserMask',false);
            var enabled=existing && layerFlag(copy.id,'userMaskEnabled',true);
            stage='添加图层蒙版';
            if(!existing)makeMask(doc,copy);
            else if(!enabled)enableMask();
            stage='写入灰度蒙版';
            selectMask();
            // Apply Image writes channel values directly, including masks with no selected pixels.
            writeMask(alpha,enabled);
            selectRGB(doc);
            selectLayer(source.id);
            stage='创建灰色填充层';gray=createGrayBackground(doc);gray.move(copy,ElementPlacement.PLACEAFTER);
            setVisible(source,false);
            if(selection)doc.selection.load(selection,SelectionType.REPLACE);
            alpha.remove();alpha=null;if(selection){selection.remove();selection=null;}
            stage='准备修整蒙版';readyToPaint(doc,copy);
            p.result='{"ok":true}';
        } catch(e) {
            if(maskDoc)try{maskDoc.close(SaveOptions.DONOTSAVECHANGES);}catch(_){}
            p.result=fail(e);
        } finally { app.displayDialogs=dialogs; }
    }
    function applyMask(file,did,lid,history) {
        try {
            stage='检查写回目标';
            var doc=null;for(var i=0;i<app.documents.length;i++)if(app.documents[i].id===did)doc=app.documents[i];
            if(!doc)throw Error('原文档已关闭，未写入结果。');
            if(!captured || captured.token!==history || captured.documentId!==did || captured.layerId!==lid)throw Error('面板会话已改变，请重新抠图。');
            if(doc.activeHistoryState!=captured.state || doc.historyStates.length!==captured.count || doc.width.as('px')!==captured.width || doc.height.as('px')!==captured.height)throw Error('处理期间原文档发生变化，为避免错位没有写入。请重新抠图。');
            if(doc.quickMaskMode===true)throw Error('请退出快速蒙版模式，再重新抠图。');
            app.activeDocument=doc;
            var before=doc.activeHistoryState,previousLayer=doc.activeLayer.id,previousChannels=doc.activeChannels;
            selectLayer(lid);
            pending={file:file,history:history,result:null};
            try {
                doc.suspendHistory('BEN3 本地抠图','BEN3PS.commit()');
                if(!pending.result)throw Error('Photoshop 未执行蒙版写回。');
            } catch(e) { pending.result=fail(e); }
            var result=pending.result;
            if(result!=='{"ok":true}') {
                try {
                    app.activeDocument=doc;doc.activeHistoryState=before;
                    selectLayer(previousLayer);doc.activeChannels=previousChannels;
                } catch(_) { throw Error('写回失败，未能自动恢复原文档，请检查历史记录。原始错误：'+result); }
            }
            pending=null;captured=null;
            return result;
        }catch(e){pending=null;captured=null;return fail(e);}
    }
    function ping(){return '{"ok":true,"version":'+quote(app.version)+'}';}
    return {exportLayer:exportLayer,applyMask:applyMask,commit:commit,ping:ping};
})();
