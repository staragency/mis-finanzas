/* =========================================================
   LARGE 3D MORPHING DOTS BACKGROUND ENGINE (60 FPS CANVAS)
   ========================================================= */
var dots3DEnabled = true;
var dotsIsLoading = false;
var dotsShapeIndex = 0;

(function init3DDots() {
  var canvas = document.getElementById('dots3dCanvas');
  if (!canvas) return;
  var ctx = canvas.getContext('2d');
  var w = 0, h = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);

  var NUM_DOTS = 320;
  var dots = [];
  var palette = ['#FFFFFF', '#E8EBEF', '#C9CFD6'];  /* solo blanco / plata; la profundidad la da la opacidad */

  for (var i = 0; i < NUM_DOTS; i++) {
    var phi = Math.acos(-1 + (2 * i) / NUM_DOTS);
    var theta = Math.sqrt(NUM_DOTS * Math.PI) * phi;
    dots.push({
      idx: i,
      phi: phi,
      theta: theta,
      gx: (i % 20) - 9.5,
      gz: Math.floor(i / 20) - 7.5,
      x: 0, y: 0, z: 0,
      color: palette[i % palette.length],
      size: 3.0 + (i % 4) * 1.15
    });
  }

  var mouseX = 0, mouseY = 0, targetMouseX = 0, targetMouseY = 0;
  var scrollFactor = 0;
  var rotY = 0, rotX = 0.25;
  var time = 0;

  function resize() {
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  window.addEventListener('resize', resize);
  resize();

  window.addEventListener('mousemove', function (e) {
    targetMouseX = (e.clientX / Math.max(1, w) - 0.5) * 2;
    targetMouseY = (e.clientY / Math.max(1, h) - 0.5) * 2;
  }, { passive: true });

  var appScrollEl = document.getElementById('appScroll');
  if (appScrollEl) appScrollEl.addEventListener('scroll', function () {
    var maxScroll = Math.max(1, appScrollEl.scrollHeight - appScrollEl.clientHeight);
    scrollFactor = Math.min(1, Math.max(0, appScrollEl.scrollTop / maxScroll));
  }, { passive: true });

  function computeTargetPos(d, shapeMode, t) {
    var tx = 0, ty = 0, tz = 0;
    var spanScale = Math.max(1, Math.min(w, h) / 720);

    if (dotsIsLoading) {
      var angle = (d.idx / NUM_DOTS) * Math.PI * 2 + t * 2.5;
      var ringR = (290 + Math.sin(d.idx * 0.35 + t * 4) * 24) * spanScale;
      tx = Math.cos(angle) * ringR;
      ty = Math.sin(angle * 2) * 55 * spanScale;
      tz = Math.sin(angle) * ringR;
    } else if (shapeMode === 0) {
      tx = d.gx * 78 * spanScale;
      tz = d.gz * 78 * spanScale;
      ty = (Math.sin(d.gx * 0.42 + t * 1.35) * 85 + Math.cos(d.gz * 0.42 + t * 1.05) * 85) * spanScale;
    } else if (shapeMode === 1) {
      var r = (360 + Math.sin(d.phi * 5 + t * 2) * 26) * spanScale;
      tx = r * Math.sin(d.phi) * Math.cos(d.theta + t * 0.38);
      ty = r * Math.cos(d.phi);
      tz = r * Math.sin(d.phi) * Math.sin(d.theta + t * 0.38);
    } else if (shapeMode === 2) {
      var u = (d.idx / NUM_DOTS) * Math.PI * 2;
      var v = (d.idx % 16) / 16 * Math.PI * 2 + t;
      var R = 330 * spanScale, r2 = 115 * spanScale;
      tx = (R + r2 * Math.cos(v)) * Math.cos(u);
      ty = r2 * Math.sin(v) * 1.35;
      tz = (R + r2 * Math.cos(v)) * Math.sin(u);
    } else {
      var strand = d.idx % 2 === 0 ? 0 : Math.PI;
      var progress = (d.idx / NUM_DOTS) * Math.PI * 4 + t * 1.15;
      tx = Math.cos(progress + strand) * 265 * spanScale;
      tz = Math.sin(progress + strand) * 265 * spanScale;
      ty = ((d.idx / NUM_DOTS) - 0.5) * 560 * spanScale;
    }
    return { x: tx, y: ty, z: tz };
  }

  function animate() {
    requestAnimationFrame(animate);
    ctx.clearRect(0, 0, w, h);
    if (!dots3DEnabled) return;

    time += 0.012;
    mouseX += (targetMouseX - mouseX) * 0.06;
    mouseY += (targetMouseY - mouseY) * 0.06;

    var scrollShape = Math.floor(scrollFactor * 3.99);
    var activeShape = (dotsShapeIndex + scrollShape) % 4;

    rotY += (dotsIsLoading ? 0.024 : 0.0035) + mouseX * 0.013;
    rotX += ((0.24 + mouseY * 0.38 + scrollFactor * 0.65) - rotX) * 0.05;

    var cosY = Math.cos(rotY), sinY = Math.sin(rotY);
    var cosX = Math.cos(rotX), sinX = Math.sin(rotX);
    var fov = 680;
    var cx = w * 0.5;
    var cy = h * 0.5;

    var projected = [];
    for (var i = 0; i < NUM_DOTS; i++) {
      var d = dots[i];
      var target = computeTargetPos(d, activeShape, time);
      d.x += (target.x - d.x) * 0.06;
      d.y += (target.y - d.y) * 0.06;
      d.z += (target.z - d.z) * 0.06;

      var x1 = d.x * cosY - d.z * sinY;
      var z1 = d.z * cosY + d.x * sinY;
      var y2 = d.y * cosX - z1 * sinX;
      var z2 = z1 * cosX + d.y * sinX;

      var depth = fov + z2 + 320;
      if (depth <= 40) continue;
      var scale = fov / depth;
      var sx = cx + x1 * scale;
      var sy = cy + y2 * scale;

      var pmx = (mouseX * 0.5 + 0.5) * w;
      var pmy = (mouseY * 0.5 + 0.5) * h;
      var dx = sx - pmx;
      var dy = sy - pmy;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 180 && dist > 1) {
        var push = (1 - dist / 180) * 26;
        sx += (dx / dist) * push;
        sy += (dy / dist) * push;
      }

      projected.push({
        sx: sx,
        sy: sy,
        z: z2,
        radius: Math.max(1.4, d.size * scale),
        alpha: Math.min(0.68, Math.max(0.16, scale * 0.52)),
        color: d.color
      });
    }

    projected.sort(function (a, b) { return b.z - a.z; });

    for (var j = 0; j < projected.length; j++) {
      var p = projected[j];
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, p.radius * 2.1, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = p.alpha * 0.18;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(p.sx, p.sy, p.radius, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = p.alpha;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  animate();
})();
