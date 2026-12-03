#target photoshop
(function(){
    var base=File($.fileName).parent, report=new File(base.fsName+'/ps-selftest.txt');
    var before=app.documents.length,doc=null,mask=null,error=null,result='';
    var oldDialogs=app.displayDialogs,oldUnits=app.preferences.rulerUnits;
    var folder=new Folder(Folder.temp.fsName+'/BEN3-selftest-'+new Date().getTime());folder.create();
    try{
        app.displayDialogs=DialogModes.NO;app.preferences.rulerUnits=Units.PIXELS;
        $.evalFile(new File(base.fsName+'/extension/jsx/host.jsx'));
        doc=app.documents.add(320,240,72,'BEN3 自检 临时文档',NewDocumentMode.RGB,DocumentFill.TRANSPARENT);
        var product=doc.activeLayer;product.name='原图';
        var blue=new SolidColor();blue.rgb.red=30;blue.rgb.green=60;blue.rgb.blue=140;
        doc.selection.select([[40,50],[280,50],[280,210],[40,210]]);doc.selection.fill(blue);doc.selection.deselect();
        var input=new File(folder.fsName+'/input.png');var exported=eval('('+BEN3PS.exportLayer(input.fsName)+')');
        if(!exported.ok)throw Error(exported.error);
        if(!input.exists)throw Error('临时导出文件不存在');
        mask=app.documents.add(320,240,72,'BEN3 自检 灰度蒙版',NewDocumentMode.GRAYSCALE,DocumentFill.WHITE);
        var black=new SolidColor();black.gray.gray=100;
        mask.selection.select([[0,0],[160,0],[160,240],[0,240]]);mask.selection.fill(black);mask.selection.deselect();
        var file=new File(folder.fsName+'/mask.png');mask.saveAs(file,new PNGSaveOptions(),true,Extension.LOWERCASE);mask.close(SaveOptions.DONOTSAVECHANGES);mask=null;
        app.activeDocument=doc;
        var applied=eval('('+BEN3PS.applyMask(file.fsName,exported.documentId,exported.layerId,exported.history)+')');
        if(!applied.ok)throw Error(applied.error);
        if(doc.layers.length!==3 || doc.layerSets.length!==0 || product.visible!==false)throw Error('三层结构或原图保护检查失败');
        if(doc.layers[0].name!=='BEN3 抠图' || doc.layers[1].name!=='检查背景')throw Error('图层顺序不正确');
        if(app.currentTool!=='paintbrushTool')throw Error('未切换至画笔工具');
        var r=new ActionReference();r.putProperty(stringIDToTypeID('property'),stringIDToTypeID('hasUserMask'));r.putIdentifier(charIDToTypeID('Lyr '),doc.activeLayer.id);
        if(!executeActionGet(r).getBoolean(stringIDToTypeID('hasUserMask')))throw Error('没有生成图层蒙版');
        result='PASS: PS '+app.version+'; export / three-layer structure / layer mask / brush tool / original layer preservation.\n模型推理不在此自检范围。';
    }catch(e){error=e;result='FAIL: '+e.message+' (line '+e.line+')';}
    finally{
        if(mask)try{mask.close(SaveOptions.DONOTSAVECHANGES);}catch(_){}
        if(doc)try{doc.close(SaveOptions.DONOTSAVECHANGES);}catch(_){}
        app.displayDialogs=oldDialogs;app.preferences.rulerUnits=oldUnits;
        report.encoding='UTF8';report.open('w');report.write(result);report.close();
        var files=folder.getFiles();for(var i=0;i<files.length;i++)if(files[i] instanceof File)files[i].remove();folder.remove();
    }
    alert(result+'\n报告：'+report.fsName);
})();
