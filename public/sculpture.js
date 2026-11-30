// A local canvas illustration, rendered at the display's native resolution.
export function paintSculpture(canvas) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const draw = () => {
    const {width, height} = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const scale = Math.min(width / 550, height / 330);
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (width - 550 * scale) / 2, dpr * (height - 330 * scale) / 2);
    ctx.translate(268, 163);
    ctx.rotate(-0.095);
    // Each ribbon follows the same continuous folded silhouette. The paired
    // face and bevel gradients bring out its changing orientation.
    const sections = [
      [[-201,43],[-140,63],[-112,48],[-76,-12], ['#886b3d','#e8cc85','#af9057']],
      [[-76,-12],[-40,-75],[-5,-78],[26,-51], ['#997b44','#e7c874','#f1deb1']],
      [[26,-51],[65,-12],[88,9],[119,-30], ['#ad9157','#f5e4b6','#b29662']],
      [[119,-30],[150,-73],[165,-96],[189,-88], ['#7c643f','#cfb166','#fff1bf']]
    ];
    const depth = 77, count = 41;
    for (let i = 0; i < count; i++) {
      const u = i/(count-1), dx = -u*depth*.62, dy = u*depth;
      for (const [a,b,c,d,colors] of sections) {
        const g = ctx.createLinearGradient(a[0]+dx,a[1]+dy,d[0]+dx,d[1]+dy);
        colors.forEach((s,k)=>g.addColorStop(k/2,s));
        ctx.beginPath();
        ctx.moveTo(a[0]+dx,a[1]+dy);
        ctx.bezierCurveTo(b[0]+dx,b[1]+dy,c[0]+dx,c[1]+dy,d[0]+dx,d[1]+dy);
        ctx.lineTo(d[0]+dx+8,d[1]+dy+18);
        ctx.bezierCurveTo(c[0]+dx+8,c[1]+dy+18,b[0]+dx+8,b[1]+dy+18,a[0]+dx+8,a[1]+dy+18);
        ctx.closePath();
        ctx.fillStyle = '#56452b'; ctx.fill();
        ctx.beginPath();
        ctx.moveTo(a[0]+dx,a[1]+dy);
        ctx.bezierCurveTo(b[0]+dx,b[1]+dy,c[0]+dx,c[1]+dy,d[0]+dx,d[1]+dy);
        ctx.lineWidth = 1.55;
        ctx.strokeStyle = g; ctx.stroke();
      }
    }
  };
  draw();
  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  return () => observer.disconnect();
}
