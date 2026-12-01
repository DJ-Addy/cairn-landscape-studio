/** Small WebGL2 helpers: shader compilation with readable errors, programs, render targets. */

/** Where each named chunk of a concatenated shader starts, for mapping error line numbers. */
export interface ShaderChunk {
  name: string;
  /** 1-based line of the chunk's first line in the full source. */
  firstLine: number;
  lines: number;
}

export interface ShaderSource {
  code: string;
  chunks: ShaderChunk[];
}

export function assembleShader(parts: { name: string; code: string }[]): ShaderSource {
  const chunks: ShaderChunk[] = [];
  const out: string[] = [];
  let line = 1;
  for (const part of parts) {
    const text = part.code.endsWith('\n') ? part.code : part.code + '\n';
    const n = text.split('\n').length - 1;
    chunks.push({ name: part.name, firstLine: line, lines: n });
    out.push(text);
    line += n;
  }
  return { code: out.join(''), chunks };
}

function locate(src: ShaderSource, line: number): string {
  for (const c of src.chunks) {
    if (line >= c.firstLine && line < c.firstLine + c.lines) return `${c.name}:${line - c.firstLine + 1}`;
  }
  return `line ${line}`;
}

/** Turns "ERROR: 0:123: ..." log lines into "terrain.glsl:42: ..." and adds the offending source lines. */
function explainLog(log: string, src: ShaderSource): { summary: string; detail: string } {
  const sourceLines = src.code.split('\n');
  const detail: string[] = [];
  let summary = '';
  for (const raw of log.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(ERROR|WARNING):\s*\d+:(\d+):\s*(.*)$/.exec(line);
    if (!m) {
      detail.push(line);
      continue;
    }
    const n = Number(m[2]);
    const where = locate(src, n);
    const msg = `${m[1]} ${where}: ${m[3]}`;
    if (!summary && m[1] === 'ERROR') summary = msg;
    detail.push(msg);
    for (let k = Math.max(1, n - 2); k <= Math.min(sourceLines.length, n + 1); k++) {
      detail.push(`  ${k === n ? '>' : ' '} ${String(k).padStart(4)} | ${sourceLines[k - 1]}`);
    }
  }
  return { summary: summary || log.split('\n')[0] || 'unknown error', detail: detail.join('\n') };
}

export function createShader(
  gl: WebGL2RenderingContext,
  type: GLenum,
  src: ShaderSource,
  label: string,
  check = true,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error(`Could not create the ${label} shader (is the WebGL context lost?)`);
  gl.shaderSource(shader, src.code);
  gl.compileShader(shader);
  if (check) checkShader(gl, shader, src, label);
  return shader;
}

export function checkShader(gl: WebGL2RenderingContext, shader: WebGLShader, src: ShaderSource, label: string): void {
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) || gl.isContextLost()) return;
  const log = gl.getShaderInfoLog(shader) ?? '';
  const { summary, detail } = explainLog(log, src);
  console.error(`[cairn] ${label} shader failed to compile:\n${detail}`);
  throw new Error(`The ${label} shader failed to compile (${summary})`);
}

export function createProgram(
  gl: WebGL2RenderingContext,
  vs: WebGLShader,
  fs: WebGLShader,
  label: string,
  check = true,
): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new Error(`Could not create the ${label} program (is the WebGL context lost?)`);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (check) checkProgram(gl, program, label);
  return program;
}

export function checkProgram(gl: WebGL2RenderingContext, program: WebGLProgram, label: string): void {
  if (gl.getProgramParameter(program, gl.LINK_STATUS) || gl.isContextLost()) return;
  const log = gl.getProgramInfoLog(program) ?? '';
  console.error(`[cairn] ${label} program failed to link:\n${log}`);
  throw new Error(`The ${label} shader program failed to link (${log.split('\n')[0]})`);
}

/** A linked program with a cached uniform-location lookup. */
export class Program {
  private readonly locations = new Map<string, WebGLUniformLocation | null>();
  constructor(
    readonly gl: WebGL2RenderingContext,
    readonly program: WebGLProgram,
  ) {}

  loc(name: string): WebGLUniformLocation | null {
    let l = this.locations.get(name);
    if (l === undefined) {
      l = this.gl.getUniformLocation(this.program, name);
      this.locations.set(name, l);
    }
    return l;
  }

  use(): void {
    this.gl.useProgram(this.program);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
  }
}

export interface Target {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  width: number;
  height: number;
}

export function createTarget(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  internalFormat: GLenum,
  filter: GLenum,
): Target {
  const tex = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!tex || !fbo) throw new Error('Could not allocate a render target (is the WebGL context lost?)');
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, internalFormat, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) {
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
    throw new Error(`Render target ${width}x${height} is incomplete (status 0x${status.toString(16)})`);
  }
  return { fbo, tex, width, height };
}

export function deleteTarget(gl: WebGL2RenderingContext, t: Target | null): void {
  if (!t) return;
  gl.deleteFramebuffer(t.fbo);
  gl.deleteTexture(t.tex);
}

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);

/** IEEE half from a float (round to nearest, clamps to the half range; fine for heights in [0, 1]). */
export function toHalf(x: number): number {
  f32[0] = x;
  const b = u32[0];
  const sign = (b >>> 16) & 0x8000;
  let exp = ((b >>> 23) & 0xff) - 127 + 15;
  let mant = b & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant |= 0x800000;
    const shift = 14 - exp;
    return sign | ((mant + (1 << (shift - 1))) >>> shift);
  }
  if (exp >= 31) return sign | 0x7bff;
  mant += 0x1000; // round
  if (mant & 0x800000) {
    mant = 0;
    exp += 1;
    if (exp >= 31) return sign | 0x7bff;
  }
  return sign | (exp << 10) | (mant >>> 13);
}

/** readPixels rows run bottom-up; image rows run top-down. Returns a new top-down copy. */
export function flipRows(pixels: Uint8Array, width: number, height: number): Uint8ClampedArray {
  const row = width * 4;
  const out = new Uint8ClampedArray(row * height);
  for (let y = 0; y < height; y++) out.set(pixels.subarray((height - 1 - y) * row, (height - y) * row), y * row);
  return out;
}
