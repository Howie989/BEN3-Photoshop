/* ExtendScript ES3. Original layer is preserved; result gets a mask and gray check background. */
var BEN3PS = (function () {
    var pending = null, refinement = null, captured = null, stage = '';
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
    function maskReference() {
        var r=new ActionReference();
        r.putEnumerated(c('Chnl'),c('Chnl'),c('Msk '));
        return r;
    }
    function maskState(doc) {
        try {
            var d=executeActionGet(maskReference());
            if(!d.hasKey(c('Hstg')))return 'unknown';
            var histogram=d.getList(c('Hstg')), occupied=0, total=0;
            for(var i=0;i<histogram.count;i++) {
                var count=histogram.getInteger(i);
                if(count>0)occupied++;
                total+=count;
            }
            if(occupied>1)return 'varied';
            // Cached or partial histograms cannot prove the entire mask is flat.
            if(occupied===1 && total===width(doc)*height(doc))return 'flat';
        } catch(_) {}
        return 'unknown';
    }
    function width(doc) { return Math.round(doc.width.as('px')); }
    function height(doc) { return Math.round(doc.height.as('px')); }
    function makeMask(doc, layer, mode) {
        var firstError;
        for(var attempt=0;attempt<2;attempt++) {
            selectLayer(layer.id);
            selectRGB(doc);
            var d=new ActionDescriptor(),r=new ActionReference();
            d.putClass(c('Nw  '),c('Chnl'));
            if(attempt===0)r.putEnumerated(c('Chnl'),c('Chnl'),c('Msk '));
            else r.putIdentifier(c('Lyr '),layer.id);
            d.putReference(c('At  '),r);
            d.putEnumerated(c('Usng'),c('UsrM'),c(mode));
            try { executeAction(c('Mk  '),d,DialogModes.NO); }
            catch(e) { if(!firstError)firstError=e; }
            if(layerFlag(layer.id,'hasUserMask',false))return;
        }
        throw firstError || Error('Photoshop 未创建可编辑的图层蒙版。');
    }
    function makeMaskFromAlpha(doc,layer,alpha) {
        selectLayer(layer.id);selectRGB(doc);
        if(layerFlag(layer.id,'hasUserMask',false)) {
            var d=new ActionDescriptor();
            d.putReference(c('null'),maskReference());
            d.putBoolean(c('Aply'),false);
            executeAction(c('Dlt '),d,DialogModes.NO);
        }
        doc.selection.load(alpha,SelectionType.REPLACE);
        try { makeMask(doc,layer,'RvlS'); }
        finally { doc.selection.deselect(); }
        selectMask();
        return maskState(doc);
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
    function saveSelection(doc) {
        try { var bounds=doc.selection.bounds; }catch(_) { return null; }
        if(!bounds)return null;
        var channel=doc.channels.add();
        doc.selection.store(channel);
        doc.selection.deselect();
        return channel;
    }
    function restoreSelection(doc, channel) {
        if(!channel)return;
        doc.selection.load(channel,SelectionType.REPLACE);
        channel.remove();
    }
    function duplicateEditable(source) {
        var copy=source.duplicate(source,ElementPlacement.PLACEBEFORE);
        if(copy.typename==='ArtLayer' && copy.isBackgroundLayer)copy.isBackgroundLayer=false;
        if(copy.allLocked)copy.allLocked=false;
        if(copy.typename==='ArtLayer' && copy.pixelsLocked)copy.pixelsLocked=false;
        if(copy.typename==='ArtLayer' && copy.positionLocked)copy.positionLocked=false;
        if(copy.typename==='ArtLayer' && copy.transparentPixelsLocked)copy.transparentPixelsLocked=false;
        return copy;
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
            var w=width(original), h=height(original), maxSide=2048;
            if(Math.max(w,h)>maxSide) {
                stage='缩放推理副本';
                var scale=maxSide/Math.max(w,h);
                tmp.resizeImage(UnitValue(Math.max(1,Math.round(w*scale)),'px'),
                    UnitValue(Math.max(1,Math.round(h*scale)),'px'),null,ResampleMethod.BICUBIC);
            }
            var inputWidth=width(tmp), inputHeight=height(tmp);
            stage='导出 PNG';
            tmp.saveAs(new File(file),new PNGSaveOptions(),true,Extension.LOWERCASE);
            tmp.close(SaveOptions.DONOTSAVECHANGES);tmp=null;app.activeDocument=original;
            captured={token:history,state:original.activeHistoryState,count:original.historyStates.length,documentId:id,layerId:lid,width:w,height:h};
            return '{"ok":true,"documentId":'+id+',"layerId":'+lid+',"history":'+quote(history)+',"width":'+w+',"height":'+h+
                ',"inputWidth":'+inputWidth+',"inputHeight":'+inputHeight+'}';
        } catch(e) {return fail(e);} finally { if(tmp)try{tmp.close(SaveOptions.DONOTSAVECHANGES);}catch(_){} if(original)try{app.activeDocument=original;}catch(_){} app.displayDialogs=dialogs; }
    }
    function commit() {
        var p=pending,doc=app.activeDocument,source=doc.activeLayer,maskDoc=null,alpha=null,selection=null,copy=null,gray=null;
        var dialogs=app.displayDialogs;
        try {
            app.displayDialogs=DialogModes.NO;
            stage='保存选区';
            selection=saveSelection(doc);
            stage='读取蒙版';maskDoc=app.open(new File(p.file));
            if(width(maskDoc)!==width(doc) || height(maskDoc)!==height(doc)) {
                throw Error('蒙版 '+width(maskDoc)+' × '+height(maskDoc)+'，原画布 '+width(doc)+' × '+height(doc)+'。尺寸不同，未写入。');
            }
            if(maskDoc.mode!==DocumentMode.GRAYSCALE)maskDoc.changeMode(ChangeMode.GRAYSCALE);
            if(maskDoc.bitsPerChannel!==doc.bitsPerChannel)maskDoc.bitsPerChannel=doc.bitsPerChannel;
            alpha=maskDoc.channels[0].duplicate(doc);
            maskDoc.close(SaveOptions.DONOTSAVECHANGES);maskDoc=null;
            app.activeDocument=doc;
            alpha.name='__BEN3_mask_'+p.history;
            selectRGB(doc);
            stage='创建抠图图层';
            copy=duplicateEditable(source);
            copy.name='BEN3 抠图';setVisible(copy,true);
            selectLayer(copy.id);
            selectRGB(doc);
            var existing=layerFlag(copy.id,'hasUserMask',false);
            var enabled=existing && layerFlag(copy.id,'userMaskEnabled',true);
            var state, primaryError=null;
            try {
                stage='添加图层蒙版';
                if(!existing)makeMask(doc,copy,'RvlA');
                else if(!enabled)enableMask();
                stage='写入灰度蒙版';
                selectMask();
                writeMask(alpha,enabled);
                state=maskState(doc);
                if(state==='flat')throw Error('Photoshop 蒙版只包含单一灰度。');
            } catch(e) {
                if(existing)throw e;
                primaryError=e;
            }
            if(primaryError) {
                stage='备用蒙版写回';
                try { state=makeMaskFromAlpha(doc,copy,alpha); }
                catch(e) { throw Error('应用图像：'+primaryError.message+'；从选区创建：'+e.message); }
                if(state==='flat' || (primaryError.message==='Photoshop 蒙版只包含单一灰度。' && state==='unknown')) {
                    throw Error('备用写回后仍无法确认蒙版包含有效内容。');
                }
            }
            if(p.edges) {
                var refinedState=applyRefinement(doc,copy.id,p.edges);
                if(refinedState)state=refinedState;
            }
            selectRGB(doc);
            selectLayer(source.id);
            stage='创建灰色填充层';gray=createGrayBackground(doc);gray.move(copy,ElementPlacement.PLACEAFTER);
            setVisible(source,false);
            restoreSelection(doc,selection);
            alpha.remove();alpha=null;
            stage='准备修整蒙版';readyToPaint(doc,copy);
            p.success=true;
            p.result='{"ok":true,"verified":'+(state==='varied')+'}';
        } catch(e) {
            if(maskDoc)try{maskDoc.close(SaveOptions.DONOTSAVECHANGES);}catch(_){}
            p.result=fail(e);
        } finally { app.displayDialogs=dialogs; }
    }
    function applyMask(file,did,lid,history,edges) {
        try {
            stage='检查写回目标';
            if(edges!=null)validateEdges(edges);
            var doc=null;for(var i=0;i<app.documents.length;i++)if(app.documents[i].id===did)doc=app.documents[i];
            if(!doc)throw Error('原文档已关闭，未写入结果。');
            if(!captured || captured.token!==history || captured.documentId!==did || captured.layerId!==lid)throw Error('面板会话已改变，请重新抠图。');
            if(doc.activeHistoryState!=captured.state || doc.historyStates.length!==captured.count || width(doc)!==captured.width || height(doc)!==captured.height)throw Error('处理期间原文档发生变化，为避免错位没有写入。请重新抠图。');
            if(doc.quickMaskMode===true)throw Error('请退出快速蒙版模式，再重新抠图。');
            app.activeDocument=doc;
            var before=doc.activeHistoryState,previousLayer=doc.activeLayer.id,previousChannels=doc.activeChannels;
            selectLayer(lid);
            pending={file:file,history:history,edges:edges,result:null};
            try {
                doc.suspendHistory('BEN3 本地抠图','BEN3PS.commit()');
                if(!pending.result)throw Error('Photoshop 未执行蒙版写回。');
            } catch(e) { pending.result=fail(e); }
            var result=pending.result;
            if(!pending.success) {
                try {
                    app.activeDocument=doc;doc.activeHistoryState=before;
                    selectLayer(previousLayer);doc.activeChannels=previousChannels;
                } catch(_) { throw Error('写回失败，未能自动恢复原文档，请检查历史记录。原始错误：'+result); }
            }
            pending=null;captured=null;
            return result;
        }catch(e){pending=null;captured=null;return fail(e);}
    }
    function validateEdges(edges) {
        var feather=edges.feather, shift=edges.shift, smooth=edges.smooth;
        if(typeof feather!=='number' || !isFinite(feather) || feather<0 || feather>30 ||
           typeof shift!=='number' || shift!==Math.round(shift) || Math.abs(shift)>30 ||
           typeof smooth!=='number' || smooth!==Math.round(smooth) || smooth<0 || smooth>20) {
            throw Error('平滑须为 0–20 的整数，羽化须为 0–30，边缘偏移须为 −30 到 30 的整数。');
        }
    }
    function applyRefinement(doc,layerId,edges) {
        var state=null;
        selectMask();
        if(edges.smooth>0) {
            stage='平滑蒙版';
            var median=new ActionDescriptor();
            median.putUnitDouble(c('Rds '),c('#Pxl'),edges.smooth);
            executeAction(c('Mdn '),median,DialogModes.NO);
        }
        if(edges.shift!==0) {
            stage=edges.shift>0?'扩展蒙版':'收缩蒙版';
            var filter=new ActionDescriptor(), shape=s('preserveShape');
            filter.putUnitDouble(c('Rds '),c('#Pxl'),Math.abs(edges.shift));
            filter.putEnumerated(shape,shape,s('roundness'));
            executeAction(s(edges.shift>0?'maximum':'minimum'),filter,DialogModes.NO);
        }
        if(edges.smooth>0 || edges.shift!==0) {
            state=maskState(doc);
            if(state==='flat')throw Error('调整后蒙版只剩单一灰度，请减小平滑或边缘偏移。');
        }
        stage='蒙版羽化';
        var d=new ActionDescriptor(),r=new ActionReference(),props=new ActionDescriptor();
        r.putIdentifier(c('Lyr '),layerId);
        props.putUnitDouble(s('userMaskFeather'),c('#Pxl'),edges.feather);
        d.putReference(c('null'),r);
        d.putObject(c('T   '),c('Lyr '),props);
        executeAction(c('setd'),d,DialogModes.NO);
        return state;
    }
    function commitRefinement() {
        var job=refinement, doc=app.activeDocument;
        try {
            stage='复制修边图层';
            var source=doc.activeLayer;
            var selection=job.edges.smooth>0 || job.edges.shift!==0 ? saveSelection(doc) : null;
            var copy=duplicateEditable(source);
            copy.name=source.name+'（修边）';
            selectLayer(copy.id);
            applyRefinement(doc,copy.id,job.edges);
            restoreSelection(doc,selection);
            stage='显示修边结果';
            var colors=[];
            for(var i=0;i<doc.channels.length;i++) {
                if(doc.channels[i].kind===ChannelType.COMPONENT)colors.push(doc.channels[i]);
            }
            if(colors.length)doc.activeChannels=colors;
            setVisible(copy,true);
            setVisible(source,false);
            selectMask();
            job.result='{"ok":true}';
        } catch(e) { job.result=fail(e); }
    }
    function refineMask(feather,shift,smooth) {
        try {
            stage='检查修边目标';
            var edges={feather:feather,shift:shift,smooth:smooth===undefined?0:smooth};
            validateEdges(edges);
            if(!app.documents.length)throw Error('请先打开一张图。');
            var doc=app.activeDocument, layer=doc.activeLayer;
            if(doc.quickMaskMode===true)throw Error('请先退出快速蒙版模式。');
            singleLayer();
            if(!layerFlag(layer.id,'hasUserMask',false))throw Error('请选择带像素蒙版的图层，例如 BEN3 抠图结果层。');
            if(!layerFlag(layer.id,'userMaskEnabled',true))throw Error('请先启用当前图层的蒙版。');
            var before=doc.activeHistoryState, previousChannels=doc.activeChannels;
            refinement={edges:edges,result:null};
            try {
                doc.suspendHistory('BEN3 复制图层并修边','BEN3PS.commitRefinement()');
                if(!refinement.result)throw Error('Photoshop 未执行修边。');
            } catch(e) { refinement.result=fail(e); }
            if(refinement.result!=='{"ok":true}') {
                doc.activeHistoryState=before;
                selectLayer(layer.id);
                doc.activeChannels=previousChannels;
            }
            return refinement.result;
        } catch(e) { return fail(e); }
        finally { refinement=null; }
    }
    function ping(){return '{"ok":true,"version":'+quote(app.version)+'}';}
    return {exportLayer:exportLayer,applyMask:applyMask,commit:commit,refineMask:refineMask,
        commitRefinement:commitRefinement,ping:ping};
})();
