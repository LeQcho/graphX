const maxDecoded = 768 * 1024 * 1024;

// Prepare on the graphics renderer. PNG decodes, network reads and allocations finish before timing starts.
export function createSequenceCache() {
  const entries = new Map();
  let queue = Promise.resolve();
  async function load(url) {
    const signal = AbortSignal.timeout(90000);
    const response = await fetch(url, { signal });
    if (!response.ok) throw Error('Stinger ProRes à préparer dans les réglages de régie.');
    const { width, height, durationMs, frames } = await response.json();
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 ||
        width > 1920 || height > 1080 || !Array.isArray(frames) || !frames.length || frames.length > 300 ||
        width * height * 4 * frames.length > maxDecoded || !Number.isFinite(durationMs) || durationMs <= 0 ||
        durationMs > 10000 || frames[0] < 0 || frames[0] >= 1 ||
        !frames.every((pts,i) => Number.isFinite(pts) && pts < durationMs && (!i || pts > frames[i-1]))) {
      throw Error('Manifeste ProRes hors limites.');
    }
    const images = [];
    try {
      for (let i=0; i<frames.length; ++i) {
        const res = await fetch(new URL(i + '.png', url), { signal });
        if (!res.ok) throw Error('Trame ProRes absente.');
        const bitmap = await createImageBitmap(await res.blob());
        if (bitmap.width !== width || bitmap.height !== height) { bitmap.close(); throw Error('Dimensions ProRes incohérentes.'); }
        images.push(bitmap);
      }
    } catch (error) { images.forEach(image => image.close()); throw error; }
    return { width, height, durationMs, pts:frames, images, close:() => images.forEach(image=>image.close()) };
  }
  return function prepare(input) {
    const url = new URL(input, location.href);
    if (url.origin !== location.origin || !/^\/api\/v2\/stingers\/[0-9a-f]{64}\/manifest\.json$/.test(url.pathname)) {
      return Promise.reject(Error('Source de stinger inconnue.'));
    }
    const key = url.href;
    const existing = entries.get(key);
    if (existing) { entries.delete(key); entries.set(key,existing); return existing; }
    const task = queue.then(async () => {
      while (entries.size > 2) {
        const [old, value] = entries.entries().next().value;
        entries.delete(old);
        value.then(sequence=>sequence.close(),()=>{});
      }
      return load(url);
    });
    entries.set(key, task);
    queue = task.catch(() => { if (entries.get(key) === task) entries.delete(key); });
    return task;
  };
}

export function sampleAt(pts, time) {
  let lo=0, hi=pts.length;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (pts[mid] <= time) lo = mid;
    else hi = mid;
  }
  return lo;
}
