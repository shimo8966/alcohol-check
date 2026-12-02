'use strict';

// Paint the existing report layout at print resolution, including vertical Japanese text.
function paintReport(article){
  const bounds=article.getBoundingClientRect();
  const canvas=document.createElement('canvas');
  const scale=Math.min(3,Math.sqrt(10000000/(bounds.width*bounds.height)));
  canvas.width=Math.ceil(bounds.width*scale);
  canvas.height=Math.ceil(bounds.height*scale);
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.scale(scale,scale);
  ctx.translate(-bounds.left,-bounds.top);
  const range=document.createRange();
  const sides=['Top','Right','Bottom','Left'];
  const visible=color=>color!=='transparent'&&!/^rgba\(.+,\s*0\)$/.test(color);

  function paintElement(element){
    if(element.tagName==='STYLE')return;
    const style=getComputedStyle(element);
    if(style.display==='none'||style.visibility==='hidden')return;
    const box=element.getBoundingClientRect();
    if(visible(style.backgroundColor)){
      ctx.fillStyle=style.backgroundColor;
      ctx.fillRect(box.left,box.top,box.width,box.height);
    }
    const borders=sides.map(side=>parseFloat(style['border'+side+'Width']));
    if(element.classList.contains('chosenCircle')){
      ctx.beginPath();
      ctx.ellipse(box.left+box.width/2,box.top+box.height/2,
        (box.width-borders[0])/2,(box.height-borders[0])/2,0,0,Math.PI*2);
      ctx.strokeStyle=style.borderTopColor;
      ctx.lineWidth=borders[0];
      ctx.stroke();
    }else{
      const [top,right,bottom,left]=borders;
      const edges=[
        [box.left,box.top,box.width,top],
        [box.right-right,box.top,right,box.height],
        [box.left,box.bottom-bottom,box.width,bottom],
        [box.left,box.top,left,box.height]
      ];
      sides.forEach((side,i)=>{
        const color=style['border'+side+'Color'];
        if(!borders[i]||!visible(color))return;
        ctx.fillStyle=color;
        ctx.fillRect(...edges[i]);
      });
    }
    ctx.save();
    if(style.overflowX==='hidden'||style.overflowY==='hidden'){
      ctx.beginPath();
      ctx.rect(box.left,box.top,box.width,box.height);
      ctx.clip();
    }
    for(const child of element.childNodes){
      if(child.nodeType===Node.ELEMENT_NODE)paintElement(child);
      else if(child.nodeType===Node.TEXT_NODE&&child.textContent.trim())paintText(child,style);
    }
    ctx.restore();
  }

  function paintText(node,style){
    ctx.font=`${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    ctx.fillStyle=style.color;
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    const vertical=style.writingMode.startsWith('vertical');
    let offset=0;
    for(const glyph of node.textContent){
      range.setStart(node,offset);
      offset+=glyph.length;
      range.setEnd(node,offset);
      if(!glyph.trim())continue;
      const rect=range.getBoundingClientRect();
      if(!rect.width||!rect.height)continue;
      ctx.save();
      ctx.translate(rect.left+rect.width/2,rect.top+rect.height/2);
      if(vertical&&style.textOrientation!=='upright'&&/[\u0021-\u007e]/.test(glyph))ctx.rotate(Math.PI/2);
      ctx.fillText(glyph,0,0);
      ctx.restore();
    }
  }
  paintElement(article);
  return canvas;
}

function writeReportPdf(images){
  const encoder=new TextEncoder();
  const chunks=[];
  const offsets=[0];
  let size=0;
  const append=value=>{
    const bytes=typeof value==='string'?encoder.encode(value):value;
    chunks.push(bytes);
    size+=bytes.length;
  };
  function object(id,body){
    offsets[id]=size;
    append(id+' 0 obj\n');
    for(const part of body)append(part);
    append('\nendobj\n');
  }
  append('%PDF-1.4\n');
  object(1,['<< /Type /Catalog /Pages 2 0 R >>']);
  object(2,[`<< /Type /Pages /Count ${images.length} /Kids [${images.map((_,i)=>(3+i*3)+' 0 R').join(' ')}] >>`]);
  const width=841.89,height=595.28,margin=22.68;
  images.forEach(({jpeg,pixelWidth,pixelHeight},i)=>{
    const id=3+i*3;
    const scale=Math.min((width-2*margin)/pixelWidth,(height-2*margin)/pixelHeight);
    const w=pixelWidth*scale,h=pixelHeight*scale;
    const commands=`q ${w.toFixed(3)} 0 0 ${h.toFixed(3)} ${margin} ${(height-margin-h).toFixed(3)} cm /Report Do Q\n`;
    object(id,[`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Report ${id+1} 0 R >> >> /Contents ${id+2} 0 R >>`]);
    object(id+1,[`<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,jpeg,'\nendstream']);
    object(id+2,[`<< /Length ${commands.length} >>\nstream\n`,commands,'endstream']);
  });
  const xref=size;
  append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for(const offset of offsets.slice(1))append(String(offset).padStart(10,'0')+' 00000 n \n');
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks,{type:'application/pdf'});
}

async function makeReportPdf(pages){
  const container=document.createElement('div');
  container.style.cssText='position:fixed;left:-2600px;top:0;width:1062px;pointer-events:none';
  container.innerHTML=pages;
  document.body.append(container);
  try{
    await document.fonts.ready;
    const images=[];
    for(const article of container.querySelectorAll('.printPage')){
      const canvas=paintReport(article);
      const pixelWidth=canvas.width,pixelHeight=canvas.height;
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.96));
      canvas.width=canvas.height=1;
      if(!blob)throw Error('PDF画像を作成できませんでした。');
      images.push({jpeg:new Uint8Array(await blob.arrayBuffer()),pixelWidth,pixelHeight});
    }
    return writeReportPdf(images);
  }finally{
    container.remove();
  }
}
