import { RhwpAdapter } from '../adapter.js';
import { siblingDocument } from '../core-runtime.js';
import { printSnapshot } from '../print-preview.js';

// Render the actual export, never the current viewport or a later revision.
// SVG-as-image is inert: no page DOM insertion, script or external resources.
export async function exportThumbnail(source: RhwpAdapter, bytes: Uint8Array) {
  try {
    const doc = siblingDocument(source.doc, bytes);
    const page = (() => {
      try { return printSnapshot(new RhwpAdapter(doc), '1').pages[0]; }
      finally { doc.free(); }
    })();
    if (!page || page.svg.length > 16 * 1024 * 1024) return;
    const width = 480;
    const height = Math.min(240, Math.ceil(width * page.height / page.width));
    const image = new Image();
    const url = URL.createObjectURL(new Blob([page.svg], {type:'image/svg+xml'}));
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      image.src = url;
      const decoded = await Promise.race([
        image.decode().then(() => true),
        new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), 1500); })
      ]);
      if (!decoded || !image.naturalWidth || !image.naturalHeight) return;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(image, 0, 0, width, width * page.height / page.width);
      const prefix = 'data:image/png;base64,';
      const data = canvas.toDataURL('image/png');
      if (!data.startsWith(prefix)) return;
      const base64 = data.slice(prefix.length);
      if (!base64 || atob(base64).length > 256 * 1024) return;
      return {mime:'image/png' as const, width, height, base64};
    } finally {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    }
  } catch {
    // Optional derivative. Failure must not invalidate the export ticket.
    return;
  }
}
