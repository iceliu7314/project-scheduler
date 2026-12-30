const h=require('http'),f=require('fs'),p=require('path'),R=p.join(__dirname,'..');
h.createServer((q,s)=>{const u=new URL(q.url,'http://x').pathname;const T={'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png'};
if(u=='/two'){s.setHeader('content-type','text/html');return s.end('<body style="margin:0;display:flex;height:100vh"><iframe src="/?u=u1" style="flex:1;border:0"></iframe><iframe src="/?u=u2" style="flex:1;border:0"></iframe>')}
const n=u=='/'?'docs/index.html':u=='/store.js'&&!process.env.LIVE?'dev/store.mock.js':'docs/'+p.basename(u);
try{let b=f.readFileSync(p.join(R,n));s.setHeader('content-type',(T[p.extname(n)]||'text/plain')+';charset=utf-8');s.setHeader('cache-control','no-store');s.end(b)}catch{s.statusCode=404;s.end()}}).listen(process.env.PORT||4173,'127.0.0.1');
