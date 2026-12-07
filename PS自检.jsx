#target photoshop
(function () {
    var base=File($.fileName).parent, report=new File(base.fsName+'/ps-selftest.txt');
    var oldDialogs=app.displayDialogs, oldUnits=app.preferences.rulerUnits, oldTool=app.currentTool;
    var oldDocument=app.documents.length ? app.activeDocument : null;
    var oldForeground=app.foregroundColor, oldBackground=app.backgroundColor;
    var folder=new Folder(Folder.temp.fsName+'/BEN3-selftest-'+new Date().getTime());
    var lines=['Photoshop '+app.version+' · BEN3 host self-test'];

    function parse(response) {
        var result=eval('('+response+')');
        if(!result.ok)throw Error(result.error);
        return result;
    }
    function flag(layer, name) {
        var r=new ActionReference(), key=stringIDToTypeID(name);
        r.putProperty(charIDToTypeID('Prpr'),key);
        r.putIdentifier(charIDToTypeID('Lyr '),layer.id);
        return executeActionGet(r).getBoolean(key);
    }
    function writeFixture(file, value, speck) {
        var mask=app.documents.add(96,64,72,'BEN3 自检蒙版',NewDocumentMode.GRAYSCALE,DocumentFill.WHITE);
        try {
            var ink=new SolidColor();ink.gray.gray=value;
            mask.selection.select([[0,0],[64,0],[64,64],[0,64]]);
            mask.selection.fill(ink);mask.selection.deselect();
            if(speck) {
                mask.selection.select([[80,32],[81,32],[81,33],[80,33]]);
                mask.selection.fill(ink);mask.selection.deselect();
            }
            mask.saveAs(file,new PNGSaveOptions(),true,Extension.LOWERCASE);
        } finally {mask.close(SaveOptions.DONOTSAVECHANGES);}
    }
    function sample(doc, x) {
        var probe=doc.colorSamplers.add([UnitValue(x,'px'),UnitValue(32,'px')]);
        try { return probe.color.rgb.red; }
        finally {probe.remove();}
    }
    function runCase(name, bits, locked, reuseMask) {
        var doc=app.documents.add(96,64,72,'BEN3 自检 '+name,NewDocumentMode.RGB,DocumentFill.WHITE);
        try {
            doc.bitsPerChannel=bits;
            var source=doc.activeLayer;
            if(locked==='pixels') {
                source.isBackgroundLayer=false;
                source.allLocked=true;
            }
            var input=new File(folder.fsName+'/input.png'), file=new File(folder.fsName+'/mask.png');
            writeFixture(file,100,true);
            app.activeDocument=doc;
            var capture=parse(BEN3PS.exportLayer(input.fsName));
            if(!input.exists)throw Error('没有导出临时 PNG。');
            parse(BEN3PS.applyMask(file.fsName,capture.documentId,capture.layerId,capture.history,
                {smooth:1,feather:0,shift:0}));
            var copy=doc.activeLayer;
            if(doc.layers.length!==3 || doc.layers[1].name!=='检查背景' || source.visible)throw Error('三层结构或原图保护失败。');
            if(!flag(copy,'hasUserMask') || app.currentTool!=='paintbrushTool')throw Error('缺少蒙版或未切换画笔。');
            // Sample visible pixels with RGB targeted. Mask is dark on the left and white on the right.
            doc.activeChannels=[doc.channels[0],doc.channels[1],doc.channels[2]];
            if(Math.abs(sample(doc,20)-128)>8 || sample(doc,80)<240)throw Error('蒙版方向、灰色填充或输出平滑错误。');
            if(reuseMask) {
                capture=parse(BEN3PS.exportLayer(input.fsName));
                writeFixture(file,75);
                app.activeDocument=doc;
                parse(BEN3PS.applyMask(file.fsName,capture.documentId,capture.layerId,capture.history));
                if(!flag(doc.activeLayer,'hasUserMask') || copy.visible)throw Error('已有蒙版的图层写回失败。');
                doc.activeChannels=[doc.channels[0],doc.channels[1],doc.channels[2]];
                if(Math.abs(sample(doc,20)-128)>8 || sample(doc,80)<240)throw Error('旧蒙版没有保留。');
            }
            var originalResult=doc.activeLayer, beforeRefining=doc.layers.length;
            parse(BEN3PS.refineMask(0,3));
            var refinedResult=doc.activeLayer;
            if(doc.layers.length!==beforeRefining+1 || refinedResult.id===originalResult.id ||
                !flag(refinedResult,'hasUserMask') || originalResult.visible || !refinedResult.visible) {
                throw Error('单独修边没有正确创建副本并保留原图层。');
            }
            doc.activeChannels=[doc.channels[0],doc.channels[1],doc.channels[2]];
            if(sample(doc,62)<240)throw Error('蒙版扩展方向或像素偏移错误。');
            refinedResult.visible=false;originalResult.visible=true;
            if(sample(doc,62)>140)throw Error('单独修边修改了原蒙版。');
            originalResult.visible=false;refinedResult.visible=true;
            doc.activeLayer=refinedResult;
            lines.push('PASS 修边副本与原蒙版保留 · '+name);
            parse(BEN3PS.refineMask(0,-6));
            doc.activeChannels=[doc.channels[0],doc.channels[1],doc.channels[2]];
            if(sample(doc,65)>140)throw Error('蒙版收缩方向或像素偏移错误。');
            parse(BEN3PS.refineMask(1.2,0));
            doc.activeChannels=[doc.channels[0],doc.channels[1],doc.channels[2]];
            var transition=sample(doc,67);
            if(transition<=136 || transition>=248)throw Error('羽化后未产生过渡灰阶。');
            parse(BEN3PS.refineMask(0,0));
            lines.push('PASS 扩展、收缩与可恢复羽化 · '+name);
            if(doc.channels.length!==3)throw Error('临时 Alpha 通道未清理。');
            lines.push('PASS '+name);
        } catch(e) {
            lines.push('FAIL '+name+' · '+e.message+(e.line ? ' · '+e.line : ''));
        } finally {doc.close(SaveOptions.DONOTSAVECHANGES);}
    }
    function runWideCanvas() {
        var doc=app.documents.add(9000,3000,72,'BEN3 自检大画布',NewDocumentMode.RGB,DocumentFill.WHITE);
        var exported=null;
        try {
            var file=new File(folder.fsName+'/wide.png');
            var capture=parse(BEN3PS.exportLayer(file.fsName));
            exported=app.open(file);
            if(capture.width!==9000 || capture.height!==3000 ||
                    capture.inputWidth!==2048 || capture.inputHeight!==683 ||
                    Math.round(exported.width.as('px'))!==capture.inputWidth ||
                    Math.round(exported.height.as('px'))!==capture.inputHeight) {
                throw Error('原画布或导出预览尺寸不正确。');
            }
            lines.push('PASS 9000 × 3000 export → 2048 × 683 inference preview');
        } catch(e) {lines.push('FAIL wide canvas · '+e.message);}
        finally {
            if(exported)exported.close(SaveOptions.DONOTSAVECHANGES);
            doc.close(SaveOptions.DONOTSAVECHANGES);
        }
    }
    try {
        if(!folder.create())throw Error('无法创建自检临时目录。');
        app.displayDialogs=DialogModes.NO;app.preferences.rulerUnits=Units.PIXELS;
        $.evalFile(new File(base.fsName+'/extension/jsx/host.jsx'));
        runCase('RGB 8-bit Background',BitsPerChannelType.EIGHT,'background',true);
        runCase('RGB 16-bit locked layer',BitsPerChannelType.SIXTEEN,'pixels',false);
        runWideCanvas();
    } catch(e) {lines.push('FAIL '+e.message);}
    finally {
        if(oldDocument)app.activeDocument=oldDocument;
        app.displayDialogs=oldDialogs;app.preferences.rulerUnits=oldUnits;
        app.currentTool=oldTool;app.foregroundColor=oldForeground;app.backgroundColor=oldBackground;
        var files=folder.getFiles();for(var i=0;i<files.length;i++)if(files[i] instanceof File)files[i].remove();
        folder.remove();
        report.encoding='UTF8';report.open('w');report.write(lines.join('\n'));report.close();
    }
    alert(lines.join('\n')+'\n'+report.fsName);
})();
