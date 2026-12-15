const {chromium}=require('playwright');const fs=require('fs');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1080,height:1350}});
const L=JSON.parse(fs.readFileSync(__dirname+'/lista.json'));
for(const k in L){for(const f of L[k]){await p.goto('file://'+f);await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:f.replace('.html','.jpg'),type:'jpeg',quality:92});}}
await b.close();})();
