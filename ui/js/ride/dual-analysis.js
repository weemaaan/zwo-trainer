// Analysis of recorded 1 Hz samples. Missing readings are not zero watts.
const valid = v => Number.isFinite(v) && v >= 0;
const mean = a => a.length ? a.reduce((s,v) => s+v,0)/a.length : null;
export const durations = [5,15,30,60,120,300,600,1200,1800,3600];
// Do not bridge missing samples or workout seeks. Pauses are excluded from active time.
function windows(samples, key, n, visit) {
  let sum=0, run=0;
  for(let i=0;i<samples.length;i++) {
    const s=samples[i], v=s[key];
    if(!valid(v)) { sum=0; run=0; continue; }
    if(i && s.t !== samples[i-1].t+1) { sum=0; run=0; }
    sum+=v; run++;
    if(run>n) sum-=samples[i-n][key];
    if(run>=n) visit(sum/n);
  }
}
function metrics(samples,key,ftp) {
  const values=samples.map(s=>s[key]).filter(valid);
  let fourth=0,count=0;
  windows(samples,key,30,v=>{fourth+=v**4;count++;});
  const np=count ? (fourth/count)**.25 : null;
  const intensity=np!==null && ftp>0 ? np/ftp : null;
  // Do not extrapolate training stress over missing readings.
  const tss=intensity!==null && values.length===samples.length ? samples.length/3600*intensity**2*100 : null;
  const curve=durations.map(seconds=>{let best=null;windows(samples,key,seconds,v=>{best=best===null?v:Math.max(best,v);});return best;});
  return {average:mean(values),np,intensity,tss,coverage:samples.length?100*values.length/samples.length:0,curve,windows:count};
}
function paired(samples) {
  const both=samples.filter(s=>valid(s.p)&&valid(s.p2));
  const a=mean(both.map(s=>s.p)),b=mean(both.map(s=>s.p2));
  return {count:both.length, watts:a===null?null:b-a, percent:a>0?100*(b-a)/a:null};
}
export function dualAnalysis(samples,ftp) {
  const pair=paired(samples), n=samples.length;
  // Compare first and last quarters at comparable trainer power (25 W bands).
  const q=Math.floor(n/4), early=samples.slice(0,q), late=samples.slice(n-q);
  const bands=a=>{const m=new Map();for(const s of a)if(valid(s.p)&&valid(s.p2)&&s.p>=50){const k=Math.floor(s.p/25);const b=m.get(k)||[];b.push(s);m.set(k,b);}return m;};
  const a=bands(early), b=bands(late);let weight=0, change=0;
  for(const [k,x] of a){const y=b.get(k);if(x.length<30||!y||y.length<30)continue;const w=Math.min(x.length,y.length);change+=w*(paired(y).percent-paired(x).percent);weight+=w;}
  return {trainer:metrics(samples,'p',ftp),meter:metrics(samples,'p2',ftp),pair,pairedCoverage:n?100*pair.count/n:0,
    difference:samples.map(s=>valid(s.p)&&valid(s.p2)?s.p2-s.p:null),drift:weight?change/weight:null,driftSamples:weight};
}
