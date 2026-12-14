import qrcode from '../../vendor/qrcode.mjs';

/** An SVG element holding a QR code for `text`, scaling to fill its container. */
export function qrElement(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const svg = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const el = document.importNode(doc.documentElement, true);
  el.setAttribute('class', 'qr');
  el.setAttribute('aria-label', 'QR code to join the game');
  el.setAttribute('role', 'img');
  return el;
}
