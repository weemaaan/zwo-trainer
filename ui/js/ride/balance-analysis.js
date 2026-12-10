const positive = v => Number.isFinite(v) && v > 0;
export const validBalance = s => positive(s.p2) && Number.isFinite(s.b2) && s.b2 >= 0 && s.b2 <= 100;
export function balanceStats(samples) {
  let count=0, eligible=0, weight=0, left=0;
  for (const s of samples) {
    if (positive(s.p2)) eligible++;
    if (!validBalance(s)) continue;
    count++; weight+=s.p2; left+=s.p2*s.b2;
  }
  return {left:weight?left/weight:null,count,eligible,coverage:eligible?100*count/eligible:null};
}
export function balanceAnalysis(samples, ftp, zones) {
  const half=Math.floor(samples.length/2), first=balanceStats(samples.slice(0,half)), last=balanceStats(samples.slice(half));
  const edges=Array.isArray(zones)&&zones.length&&zones.every((v,i)=>Number.isFinite(v)&&v>0&&(!i||v>zones[i-1]))?zones:[];
  const power=positive(ftp)&&edges.length?Array.from({length:edges.length+1},(_,i)=>balanceStats(samples.filter(s=>positive(s.p2)&& (i===0||100*s.p2/ftp>=edges[i-1])&&(i===edges.length||100*s.p2/ftp<edges[i])))):[];
  const cadence=[0,60,80,90,100].map((lo,i,a)=>balanceStats(samples.filter(s=>positive(s.c)&&s.c>=lo&&(i===a.length-1||s.c<a[i+1]))));
  return {overall:balanceStats(samples),first,last,drift:first.left===null||last.left===null?null:last.left-first.left,power,cadence};
}
