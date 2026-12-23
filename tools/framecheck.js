// 登山客「每一格只有一個人」：照遊戲的 js/art.js prep 量每張登山客圖（hiker_*.webp），看每一格實際畫出來的範圍裡，
// 除了人（最大那團）以外，有沒有碰到範圍左右邊或上緣、又比人的 1/10 小的一團（隔壁格的手、登山杖越過格線漏進來，轉彎時浮在旁邊）。
// 看的是量完、擦完的結果，不管 prep 怎麼寫。用法：node tools/framecheck.js [專案資料夾]；印出 JSON 陣列 [{ id, frame, px }]
// node 裡沒有畫布：假的畫布只做 prep 用到的（貼圖、讀像素、destination-out 擦掉）；補光圖（relit）的合成不做，不影響格子範圍和像素
const vm=require('vm'),fs=require('fs'),path=require('path'),{execFileSync}=require('child_process');
function canvas(){const c={width:0,height:0,data:null,toBlob:cb=>cb(null)};
  const g={globalCompositeOperation:'source-over',fillStyle:'#000',
    drawImage(s,...a){ if(a.length===2&&s.data){ if(!c.data||c.data.length!==c.width*c.height*4)c.data=new Uint8ClampedArray(c.width*c.height*4); c.data.set(s.data);} },
    getImageData(x,y,w,h){return {data:new Uint8ClampedArray(c.data)};},
    fillRect(x,y,w,h){ if(g.globalCompositeOperation!=='destination-out')return; for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)c.data[(j*c.width+i)*4+3]=0; }};
  g.createLinearGradient=()=>({addColorStop(){}});c.getContext=()=>g;return c;}
function load(root){
  const sb={console,Promise,Math,JSON,performance:{now:()=>0},navigator:{userAgent:''},setTimeout,clearTimeout,document:{createElement:canvas,addEventListener(){} ,hidden:false},addEventListener(){},location:{search:''},fetch:()=>new Promise(()=>{})};
  sb.window=sb;sb.SX={ART_GROUPS:{ids:()=>[],HTML:/^$/}};vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(root,'js/art.js'),'utf8'),sb,{filename:'js/art.js'});return sb.SX.art;}
function decode(p){const [w,h]=execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','csv=p=0',p]).toString().trim().split(',').map(Number);
  const d=execFileSync('ffmpeg',['-v','error','-i',p,'-frames:v','1','-f','rawvideo','-pix_fmt','rgba','-'],{maxBuffer:w*h*4+1e6});return {width:w,height:h,naturalWidth:w,naturalHeight:h,data:new Uint8ClampedArray(d)};}


async function scan(root){const A=load(root),out=[];
 for(const f of fs.readdirSync(path.join(root,'art')).filter(f=>/^hiker_.*\.webp$/.test(f))){
  const id=f.slice(0,-5),e=await A.prepTest({id,file:f},decode(path.join(root,'art',f))),d=e.img.data,W=e.img.width,seen=new Set();
  e.frames.forEach((r,i)=>{const k=[r.x,r.y,r.w,r.h].join();if(seen.has(k))return;seen.add(k);
   const lab=new Int32Array(r.w*r.h),q=new Int32Array(r.w*r.h),cs=[];
   for(let p=0;p<r.w*r.h;p++){const px=p%r.w,py=(p-px)/r.w;if(lab[p]||d[((r.y+py)*W+r.x+px)*4+3]<=24)continue;let qh=0,qt=0,edge=false;q[qt++]=p;lab[p]=1;
    while(qh<qt){const s=q[qh++],x=s%r.w,y=(s-x)/r.w;if(x===0||x===r.w-1||y===0)edge=true;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const X=x+dx,Y=y+dy;if(X<0||Y<0||X>=r.w||Y>=r.h)continue;const t=Y*r.w+X;if(!lab[t]&&d[((r.y+Y)*W+r.x+X)*4+3]>24){lab[t]=1;q[qt++]=t;}}}
    cs.push({n:qt,edge});}
   if(cs.length<2)return;const big=Math.max(...cs.map(c=>c.n));
   const bad=cs.filter(c=>c.n!==big&&c.edge&&c.n*10<big);
   if(bad.length)out.push({id,frame:i+1,px:bad.map(c=>c.n)});});
 }
 return out;}
scan(process.argv[2] || path.join(__dirname, '..')).then(r => console.log(JSON.stringify(r)), e => { console.error(e && e.stack || e); process.exit(2); });
