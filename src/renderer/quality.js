// Quality presets + hardware auto-detection for the VESPERA renderer.
export const QUALITY_LEVELS = ['low', 'medium', 'high'];

export const PRESETS = {
  low: {
    pixelRatioCap: 1.0,
    shadows: true,
    shadowMapSize: 1024,
    shadowRadius: 2,
    msaa: 0,
    bloom: false,
    bloomResolutionScale: 0.5,
    smaa: false,
    grain: true,
    chromatic: false,
    maxAnisotropy: 2,
    minRenderScale: 0.6,
  },
  medium: {
    pixelRatioCap: 1.5,
    shadows: true,
    shadowMapSize: 2048,
    shadowRadius: 3,
    msaa: 2,
    bloom: true,
    bloomResolutionScale: 0.5,
    smaa: false,
    grain: true,
    chromatic: true,
    maxAnisotropy: 4,
    minRenderScale: 0.7,
  },
  high: {
    pixelRatioCap: 2.0,
    shadows: true,
    shadowMapSize: 4096,
    shadowRadius: 4,
    msaa: 4,
    bloom: true,
    bloomResolutionScale: 0.5,
    smaa: false, // optional: renderer.setOption('smaa', true)
    grain: true,
    chromatic: true,
    maxAnisotropy: 8,
    minRenderScale: 0.75,
  },
};

/** Guess a sensible preset from the GPU string and device hints. */
export function detectQuality(gl) {
  let gpu = '';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
  } catch { /* ignore */ }
  const g = gpu.toLowerCase();
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const mobile = /android|iphone|ipad|ipod|mobile/i.test(nav.userAgent || '') || (nav.maxTouchPoints > 1 && /mac/i.test(nav.platform || '') && !/macintosh/i.test(nav.userAgent || '') );
  const mem = nav.deviceMemory || 8;
  const cores = nav.hardwareConcurrency || 4;
  let q = 'medium';
  if (/swiftshader|llvmpipe|softpipe|software|basic render/.test(g)) q = 'low';
  else if (mobile) q = mem >= 6 && /apple|adreno 7|mali-g7|mali-g6/.test(g) ? 'medium' : 'low';
  else if (/nvidia|geforce|rtx|gtx|radeon rx|radeon pro|apple m[1-9]|apple gpu/.test(g) && cores >= 6) q = 'high';
  else if (/intel/.test(g) && !/iris xe|arc/.test(g)) q = mem >= 8 ? 'medium' : 'low';
  else if (mem <= 4 || cores <= 2) q = 'low';
  return { quality: q, gpu, mobile };
}
