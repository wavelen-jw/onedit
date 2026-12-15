/** The hosted test workspace grants browser-local file commands on the same origin. */
export function approvedLocalWorkspace(doc: Document): boolean {
  const view = doc.defaultView;
  if (!view || view.parent === view || view.location.pathname !== "/ai/editor/") return false;
  const markers = doc.head.querySelectorAll('meta[name="onedit-local-workspace"]');
  if (markers.length !== 1 || markers[0].getAttribute("content") !== view.location.origin) return false;
  try { return view.parent.location.origin === view.location.origin; }
  catch { return false; }
}
