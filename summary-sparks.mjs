const palette = {revenue:'#59a5ff',expenses:'#fa7786',profit:'#41d29d',stock:'#a490ec'};

export function renderSummarySparkline(host,values,series,label) {
  if (!host) return;
  const known = values.filter(Number.isFinite);
  if (!known.length) { host.replaceChildren(); return; }
  const low = Math.min(...known), high = Math.max(...known);
  const points = values.map((value,index)=>Number.isFinite(value) ?
    {x:4+112*index/Math.max(1,values.length-1),y:high===low ? 17 : 30-(value-low)/(high-low)*25} : null);
  const groups = [];
  let group = [];
  for (const point of points) {
    if (point) group.push(point);
    else if (group.length) { groups.push(group); group = []; }
  }
  if (group.length) groups.push(group);
  const stroke = palette[series];
  const lines = groups.map(entries=>{
    if (entries.length===1) return `<circle class="executive-spark-point" cx="${entries[0].x}" cy="${entries[0].y}" r="3" fill="${stroke}"/>`;
    let d = `M ${entries[0].x} ${entries[0].y}`;
    for (let index=1;index<entries.length;index++) {
      const {x,y} = entries[index], before = entries[index-1];
      const middle = (before.x+x)/2;
      d += ` C ${middle} ${before.y}, ${middle} ${y}, ${x} ${y}`;
    }
    return `<path class="executive-spark-area" d="${d} L ${entries.at(-1).x} 34 L ${entries[0].x} 34 Z" fill="${stroke}"/>
      <path class="executive-spark-path" d="${d}" stroke="${stroke}"/>`;
  }).join('');
  host.innerHTML = `<svg viewBox="0 0 120 36" role="img"><title></title>${lines}</svg>`;
  host.querySelector('title').textContent = label;
}
