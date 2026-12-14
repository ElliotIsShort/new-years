import { h, initials, colorFor } from './util.js';

/**
 * A round avatar: the player's selfie if they took one, otherwise coloured initials.
 * player: { name }, id: player ID (picks the colour), selfie: data URL or undefined.
 */
export function avatar(id, player, selfie, extraClass = '') {
  const name = player?.name || '?';
  const cls = ['avatar', extraClass].filter(Boolean).join(' ');
  if (selfie) {
    return h('div', { class: cls, title: name, style: { '--avatar-color': colorFor(id) } },
      h('img', { src: selfie, alt: name, draggable: 'false' }));
  }
  return h('div', { class: `${cls} avatar-initials`, title: name, style: { '--avatar-color': colorFor(id) } },
    h('span', null, initials(name)));
}
