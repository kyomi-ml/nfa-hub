import { useEffect, useRef } from 'react';

const SKY_VERT = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const SKY_FRAG = `#version 300 es
precision highp float;
uniform vec2 resolution;
uniform vec2 cursor;
uniform float time;
uniform float presence;
out vec4 color;

void main() {
  vec2 uv = gl_FragCoord.xy / resolution;
  vec2 aspect = vec2(resolution.x / resolution.y, 1.0);
  vec2 p = (uv - .5) * aspect;
  vec2 delta = (uv - cursor) * aspect;
  float proximity = presence * exp(-4.5 * dot(delta, delta));
  p -= proximity * (.19 * delta + vec2(.09, -.058));
  float t = time * .24;
  vec2 q = p / vec2(aspect.x, 1.);
  q.x += .065 * sin(4.2*q.y + t) + .036 * cos(5.*q.x - .73*t);
  q.y += .10 * sin(q.x * 5.2 + .76*t) - .055 * cos(q.y*4. - t);
  float sweep = q.y - .54*q.x + .14*sin(4.6*q.x - .53*t);
  vec2 left = vec2((q.x + .34 - .11*sin(.91*t)) * 1.62, (sweep - .29) * 3.32);
  vec2 right = vec2((q.x - .4 + .12*cos(.63*t)) * 1.86, (sweep + .32) * 2.92);
  float key = 1. - smoothstep(.0, 1., length(left));
  float fill = 1. - smoothstep(.0, 1., length(right));
  float silver = .57*key*key + .48*fill*fill + .14*(key + fill);
  silver += .16 * proximity * (key + fill);
  float noise = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711, .005837)))) - .5;
  color = vec4(silver*vec3(.925, .956, 1.) + noise/255. * smoothstep(0., .012, silver), 1.);
}`;

// Тот же «silver backdrop» шейдер, что на референсах: две мягкие линзы света на чёрном.
// Низкое разрешение (≤ 780k px), low-power WebGL2, пауза при скрытой вкладке, кадр ≤ 30 fps.
export function Sky() {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const gl =
      canvas &&
      canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'low-power',
        failIfMajorPerformanceCaveat: true,
      });
    if (!gl) return;
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.warn(gl.getShaderInfoLog(s));
        return null;
      }
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, SKY_VERT),
      fs = compile(gl.FRAGMENT_SHADER, SKY_FRAG);
    if (!vs || !fs) return;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    gl.bindVertexArray(gl.createVertexArray());
    const locRes = gl.getUniformLocation(prog, 'resolution'),
      locCur = gl.getUniformLocation(prog, 'cursor'),
      locTime = gl.getUniformLocation(prog, 'time'),
      locPres = gl.getUniformLocation(prog, 'presence');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0,
      last = 0,
      tick = 0,
      time = 0,
      sx = 0.58,
      sy = 0.57,
      tx = 0.58,
      ty = 0.57,
      pres = 0,
      tpres = 0;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1, Math.sqrt(780000 / (window.innerWidth * window.innerHeight)));
      const w = Math.max(1, Math.round(window.innerWidth * dpr)),
        h = Math.max(1, Math.round(window.innerHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
        gl.uniform2f(locRes, w, h);
      }
    };
    const draw = (t) => {
      raf = 0;
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
      last = t;
      if (!reduced) {
        time += dt;
        const k = 1 - Math.exp(-8 * dt);
        sx += (tx - sx) * k;
        sy += (ty - sy) * k;
        pres += (tpres - pres) * k;
      }
      gl.uniform2f(locCur, sx, sy);
      gl.uniform1f(locTime, time);
      gl.uniform1f(locPres, reduced ? 0 : pres);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const frame = (t) => {
      const t0 = t || performance.now();
      if (t0 - tick < 32) {
        if (raf) raf = requestAnimationFrame(frame);
        return;
      }
      tick = t0;
      draw(t0);
      if (!reduced) {
        if (raf) raf = requestAnimationFrame(frame);
      } else raf = 0;
    };
    const kick = () => {
      if (!raf && !document.hidden) raf = requestAnimationFrame(frame);
    };
    const onMove = (e) => {
      tx = e.clientX / Math.max(1, innerWidth);
      ty = 1 - e.clientY / Math.max(1, innerHeight);
      tpres = 1;
      if (reduced) kick();
    };
    const onVis = () => {
      last = 0;
      if (!document.hidden) kick();
    };
    addEventListener('resize', resize);
    addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('visibilitychange', onVis);
    resize();
    kick();
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('resize', resize);
      removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', onVis);
      gl.deleteProgram(prog);
    };
  }, []);
  return <canvas id="sky" ref={ref} aria-hidden="true" />;
}
