// Small previews of uploaded images, so panels full of uploads load quickly.
// The browser makes them (from the file being uploaded, or once for older uploads) and the
// server keeps them next to the originals.
(function () {
  const MAX = 320;
  const skip = (u) => u.kind !== 'image' || u.thumb || /\.svg$/i.test(u.file || u.url || '');

  const toBlob = (canvas, type, q) => new Promise((res) => canvas.toBlob(res, type, q));

  async function loadImage(src) {
    const img = new Image();
    img.decoding = 'async';
    img.src = src;
    await img.decode();
    return img;
  }

  // Returns a small WebP (or PNG/JPEG where WebP can't be made) of an image, or null if the
  // original is already small enough to use as it is.
  async function make(source, { size = 0, jpegLike = false } = {}) {
    const url = source instanceof Blob ? URL.createObjectURL(source) : source;
    try {
      const img = await loadImage(url);
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      if (!w || !h) return null;
      if (Math.max(w, h) <= MAX && size && size < 80 * 1024) return null;
      const s = Math.min(1, MAX / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * s));
      c.height = Math.max(1, Math.round(h * s));
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, c.width, c.height);
      let blob = await toBlob(c, 'image/webp', 0.8);
      if (!blob || blob.type !== 'image/webp') blob = jpegLike ? await toBlob(c, 'image/jpeg', 0.82) : await toBlob(c, 'image/png');
      return blob;
    } finally {
      if (source instanceof Blob) URL.revokeObjectURL(url);
    }
  }

  async function save(u, blob) {
    const r = await fetch(`/api/uploads/${encodeURIComponent(u.id)}/thumb`, { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob });
    if (!r.ok) throw new Error(`Could not save preview (${r.status})`);
    u.thumb = (await r.json()).thumb;
  }

  const isJpeg = (u) => /\.jpe?g$/i.test(u.file || u.url || '');

  // After uploading: make previews from the files the person picked (no extra download).
  async function forUploads(added, files) {
    const byName = new Map([...files].map((f) => [f.name, f]));
    for (const u of added) {
      if (skip(u)) continue;
      const f = byName.get(u.name);
      try {
        const blob = await make(f || u.url, { size: u.size, jpegLike: isJpeg(u) });
        if (blob) await save(u, blob);
      } catch (e) { console.warn(e); }
    }
  }

  // Older uploads without a preview: make them in the background, a couple at a time.
  const tried = new Set();
  function backfill(list, onDone) {
    const todo = list.filter((u) => !skip(u) && !tried.has(u.id));
    if (!todo.length) return;
    todo.forEach((u) => tried.add(u.id));
    let made = 0;
    const worker = async () => {
      for (let u = todo.shift(); u; u = todo.shift()) {
        try {
          const blob = await make(u.url, { size: u.size, jpegLike: isJpeg(u) });
          if (blob) { await save(u, blob); made++; }
        } catch (e) { console.warn(e); }
      }
    };
    Promise.all([worker(), worker()]).then(() => { if (made && onDone) onDone(); });
  }

  // The picture to show in a tile.
  const src = (u) => u.thumb || u.url;

  window.LayerlyThumbs = { make, forUploads, backfill, src };
})();
