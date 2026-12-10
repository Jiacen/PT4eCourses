import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { pdfBytes } from "./helpers.mjs";

const require=createRequire(import.meta.url);
const root=path.dirname(require.resolve("pdfjs-dist/package.json"));
const parameters=(bytes)=>({data:new Uint8Array(bytes),verbosity:0,
  standardFontDataUrl:path.join(root,"standard_fonts").replaceAll("\\","/")+"/",cMapUrl:path.join(root,"cmaps").replaceAll("\\","/")+"/",wasmUrl:path.join(root,"wasm").replaceAll("\\","/")+"/"});

test("PDF.js 6 renders a valid textbook page to a canvas with visible text",async()=>{
  const task=getDocument(parameters(pdfBytes("TEXTBOOK SECURITY UPGRADE TEST")));
  const pdf=await task.promise;
  try {
    assert.equal(pdf.numPages,1);
    const page=await pdf.getPage(1);
    const viewport=page.getViewport({scale:0.6});
    const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
    await page.render({canvas,viewport}).promise;
    const pixels=canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data;
    let darkPixels=0;
    for(let offset=0;offset<pixels.length;offset+=4) if(pixels[offset]<180 && pixels[offset+1]<180 && pixels[offset+2]<180 && pixels[offset+3]>0) darkPixels++;
    assert.ok(darkPixels>30,"Expected rendered textbook text, not an empty canvas");
  } finally {await task.destroy();}
});

test("Malformed PDF content is rejected without hanging the PDF worker",async()=>{
  const task=getDocument(parameters(Buffer.from("%PDF-1.7\nnot a valid document\n%%EOF")));
  await assert.rejects(task.promise);
  await task.destroy();
});
