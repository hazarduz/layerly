/* Shared presets: design sizes, shapes, icons, colors, text styles. */
(function (global) {
  const SIZES = [
    { id: 'ig-post', name: 'Instagram Post', w: 1080, h: 1080, group: 'Social' },
    { id: 'ig-story', name: 'Instagram Story', w: 1080, h: 1920, group: 'Social' },
    { id: 'fb-post', name: 'Facebook Post', w: 1200, h: 630, group: 'Social' },
    { id: 'x-post', name: 'X / Twitter Post', w: 1600, h: 900, group: 'Social' },
    { id: 'li-banner', name: 'LinkedIn Banner', w: 1584, h: 396, group: 'Social' },
    { id: 'yt-thumb', name: 'YouTube Thumbnail', w: 1280, h: 720, group: 'Video' },
    { id: 'presentation', name: 'Presentation', w: 1920, h: 1080, group: 'Business' },
    { id: 'a4', name: 'A4 Document', w: 2480, h: 3508, group: 'Print' },
    { id: 'letter', name: 'US Letter Flyer', w: 2550, h: 3300, group: 'Print' },
    { id: 'poster', name: 'Poster (18×24)', w: 2700, h: 3600, group: 'Print' },
    { id: 'bizcard', name: 'Business Card', w: 1050, h: 600, group: 'Print' },
    { id: 'logo', name: 'Logo', w: 500, h: 500, group: 'Brand' },
    { id: 'invite', name: 'Invitation', w: 1500, h: 2100, group: 'Print' },
    { id: 'email-header', name: 'Email Header', w: 1200, h: 400, group: 'Marketing' },
  ];

  function polygonPoints(n, r = 50, rotate = -Math.PI / 2) {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = rotate + (i * 2 * Math.PI) / n;
      pts.push({ x: r + r * Math.cos(a), y: r + r * Math.sin(a) });
    }
    return pts;
  }
  function starPoints(n, outer = 50, inner = 22) {
    const pts = [];
    for (let i = 0; i < n * 2; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = -Math.PI / 2 + (i * Math.PI) / n;
      pts.push({ x: outer + r * Math.cos(a), y: outer + r * Math.sin(a) });
    }
    return pts;
  }
  const ptsToSvg = (pts) => pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');

  // Each shape: id, name, kind (rect|circle|ellipse|triangle|polygon|path|line), and data.
  const SHAPES = [
    { id: 'square', name: 'Square', kind: 'rect' },
    { id: 'rounded', name: 'Rounded square', kind: 'rect', rx: 18 },
    { id: 'circle', name: 'Circle', kind: 'circle' },
    { id: 'triangle', name: 'Triangle', kind: 'triangle' },
    { id: 'ellipse', name: 'Ellipse', kind: 'ellipse' },
    { id: 'pentagon', name: 'Pentagon', kind: 'polygon', points: polygonPoints(5) },
    { id: 'hexagon', name: 'Hexagon', kind: 'polygon', points: polygonPoints(6, 50, 0) },
    { id: 'octagon', name: 'Octagon', kind: 'polygon', points: polygonPoints(8, 50, Math.PI / 8) },
    { id: 'diamond', name: 'Diamond', kind: 'polygon', points: [{ x: 50, y: 0 }, { x: 100, y: 50 }, { x: 50, y: 100 }, { x: 0, y: 50 }] },
    { id: 'star', name: 'Star', kind: 'polygon', points: starPoints(5) },
    { id: 'star4', name: 'Sparkle', kind: 'polygon', points: starPoints(4, 50, 14) },
    { id: 'burst', name: 'Burst', kind: 'polygon', points: starPoints(12, 50, 38) },
    { id: 'arrow', name: 'Arrow', kind: 'polygon', points: [{ x: 0, y: 32 }, { x: 60, y: 32 }, { x: 60, y: 10 }, { x: 100, y: 50 }, { x: 60, y: 90 }, { x: 60, y: 68 }, { x: 0, y: 68 }] },
    { id: 'chevron', name: 'Chevron', kind: 'polygon', points: [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 100, y: 50 }, { x: 60, y: 100 }, { x: 0, y: 100 }, { x: 40, y: 50 }] },
    { id: 'plus', name: 'Cross', kind: 'polygon', points: [{ x: 35, y: 0 }, { x: 65, y: 0 }, { x: 65, y: 35 }, { x: 100, y: 35 }, { x: 100, y: 65 }, { x: 65, y: 65 }, { x: 65, y: 100 }, { x: 35, y: 100 }, { x: 35, y: 65 }, { x: 0, y: 65 }, { x: 0, y: 35 }, { x: 35, y: 35 }] },
    { id: 'parallelogram', name: 'Parallelogram', kind: 'polygon', points: [{ x: 25, y: 0 }, { x: 100, y: 0 }, { x: 75, y: 100 }, { x: 0, y: 100 }] },
    { id: 'heart', name: 'Heart', kind: 'path', d: 'M50 92 C50 92 6 64 6 34 C6 16 20 6 33 6 C42 6 48 11 50 18 C52 11 58 6 67 6 C80 6 94 16 94 34 C94 64 50 92 50 92 Z' },
    { id: 'bubble', name: 'Speech bubble', kind: 'path', d: 'M10 8 H90 Q96 8 96 14 V62 Q96 68 90 68 H40 L22 90 L26 68 H10 Q4 68 4 62 V14 Q4 8 10 8 Z' },
    { id: 'blob', name: 'Blob', kind: 'path', d: 'M52 4 C74 4 96 18 94 44 C92 70 78 96 50 96 C22 96 4 78 6 52 C8 26 30 4 52 4 Z' },
    { id: 'arch', name: 'Arch', kind: 'path', d: 'M10 100 V45 A40 40 0 0 1 90 45 V100 Z' },
    { id: 'ring', name: 'Ring', kind: 'circle', ring: true },
    { id: 'line', name: 'Line', kind: 'line' },
    { id: 'dashed', name: 'Dashed line', kind: 'line', dash: [14, 10] },
    { id: 'dotted', name: 'Dotted line', kind: 'line', dash: [1, 12], cap: 'round' },
  ];

  function shapeSvg(s) {
    const st = 'fill="#8b5cf6"';
    switch (s.kind) {
      case 'rect': return `<svg viewBox="0 0 100 100"><rect x="8" y="8" width="84" height="84" rx="${s.rx || 0}" ${st}/></svg>`;
      case 'circle': return s.ring
        ? '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="38" fill="none" stroke="#8b5cf6" stroke-width="12"/></svg>'
        : `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" ${st}/></svg>`;
      case 'ellipse': return `<svg viewBox="0 0 100 100"><ellipse cx="50" cy="50" rx="46" ry="30" ${st}/></svg>`;
      case 'triangle': return `<svg viewBox="0 0 100 100"><polygon points="50,6 94,94 6,94" ${st}/></svg>`;
      case 'polygon': return `<svg viewBox="0 0 100 100"><polygon points="${ptsToSvg(s.points)}" ${st}/></svg>`;
      case 'path': return `<svg viewBox="0 0 100 100"><path d="${s.d}" ${st}/></svg>`;
      case 'line': return `<svg viewBox="0 0 100 100"><line x1="6" y1="50" x2="94" y2="50" stroke="#8b5cf6" stroke-width="6" stroke-linecap="${s.cap || 'butt'}" ${s.dash ? `stroke-dasharray="${s.dash.map((n) => n / 2).join(' ')}"` : ''}/></svg>`;
      default: return '';
    }
  }

  // Line icons drawn on a 24×24 grid (stroked).
  const ICONS = {
    heart: 'M12 20.5s-7.5-4.6-9.2-9.3C1.6 7.8 3.6 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.4 0 5.4 3.3 4.2 6.7-1.7 4.7-9.2 9.3-9.2 9.3z',
    star: 'M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 16.9 6.4 20l1.3-6.2L3 9.5l6.3-.7z',
    check: 'M4 12.5l5 5L20 6.5',
    close: 'M6 6l12 12M18 6L6 18',
    plus: 'M12 5v14M5 12h14',
    arrow: 'M3 12h16M13 6l6 6-6 6',
    home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
    mail: 'M3 6h18v12H3z M3 7l9 6 9-6',
    pin: 'M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
    search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z M15.5 15.5L21 21',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0',
    bell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z M10 20a2 2 0 0 0 4 0',
    sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M12 2v2 M12 20v2 M2 12h2 M20 12h2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4',
    moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
    cloud: 'M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6 9.5 4.25 4.25 0 0 0 7 18z',
    bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
    music: 'M9 18V5l11-2v13 M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0z M20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
    cart: 'M3 4h2l2.5 11h11l2-8H6.2 M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z M18 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
    camera: 'M4 8h3l2-3h6l2 3h3v11H4z M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
    calendar: 'M4 6h16v15H4z M4 10h16 M8 3v5 M16 3v5',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 3',
    chat: 'M4 5h16v11H9l-5 4z',
    globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M3 12h18 M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z',
    leaf: 'M5 19C5 10 10 5 20 4c-1 10-6 15-15 15z M5 19l8-8',
    bulb: 'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z',
    tag: 'M3 12V3h9l9 9-9 9z M7.5 7.5h.01',
    gift: 'M3 9h18v4H3z M5 13h14v8H5z M12 9v12 M12 9c-2-4-6-4-6-1.5S12 9 12 9z M12 9c2-4 6-4 6-1.5S12 9 12 9z',
    phone: 'M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z',
    play: 'M7 4l13 8-13 8z',
    flag: 'M5 21V4 M5 4h12l-2 4 2 4H5',
    trophy: 'M8 4h8v6a4 4 0 0 1-8 0z M8 6H4a4 4 0 0 0 4 4 M16 6h4a4 4 0 0 1-4 4 M12 14v4 M8 21h8 M9 18h6',
    sparkle: 'M12 3l1.8 6.2L20 11l-6.2 1.8L12 19l-1.8-6.2L4 11l6.2-1.8z',
  };
  const iconSvg = (d, color = '#1b1d26') => `<svg viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;

  const GRADIENTS = [
    ['#7c3aed', '#06b6d4'], ['#f97316', '#ec4899'], ['#22c55e', '#14b8a6'], ['#0ea5e9', '#6366f1'],
    ['#fde047', '#f97316'], ['#f43f5e', '#8b5cf6'], ['#111827', '#4b5563'], ['#fbcfe8', '#c4b5fd'],
    ['#a7f3d0', '#bfdbfe'], ['#fef3c7', '#fecaca'], ['#1e3a8a', '#0f172a'], ['#d946ef', '#fb7185'],
  ];

  const PALETTES = [
    { name: 'Default', colors: ['#000000', '#ffffff', '#545454', '#a6a6a6', '#ff3131', '#ff5757', '#ff66c4', '#cb6ce6', '#8c52ff', '#5e17eb', '#0097b2', '#0cc0df', '#5ce1e6', '#38b6ff', '#004aad', '#00bf63', '#7ed957', '#c1ff72', '#ffde59', '#ffbd59', '#ff914d'] },
    { name: 'Pastel', colors: ['#fde2e4', '#fad2e1', '#e2ece9', '#bee1e6', '#f0efeb', '#dfe7fd', '#cddafd', '#fff1e6'] },
    { name: 'Earthy', colors: ['#264653', '#2a9d8f', '#e9c46a', '#f4a261', '#e76f51', '#606c38', '#283618', '#fefae0'] },
    { name: 'Neon', colors: ['#f72585', '#b5179e', '#7209b7', '#560bad', '#3a0ca3', '#4361ee', '#4cc9f0', '#39ff14'] },
  ];

  const TEXT_STYLES = [
    { label: 'Add a heading', text: 'Add a heading', fontFamily: 'Inter', fontWeight: 700, size: 0.075, css: 'font:700 24px Inter' },
    { label: 'Add a subheading', text: 'Add a subheading', fontFamily: 'Inter', fontWeight: 600, size: 0.045, css: 'font:600 18px Inter' },
    { label: 'Add a little bit of body text', text: 'Add a little bit of body text', fontFamily: 'Inter', fontWeight: 400, size: 0.028, css: 'font:400 14px Inter' },
  ];
  const TEXT_COMBOS = [
    { text: 'BIG BOLD', fontFamily: 'Anton', fontWeight: 400, size: 0.12, charSpacing: 40, css: 'font:400 26px Anton;letter-spacing:1px' },
    { text: 'Elegant Serif', fontFamily: 'Playfair Display', fontWeight: 700, fontStyle: 'italic', size: 0.08, css: 'font:italic 700 24px "Playfair Display"' },
    { text: 'Hello script', fontFamily: 'Pacifico', fontWeight: 400, size: 0.08, css: 'font:400 22px Pacifico' },
    { text: 'Handwritten note', fontFamily: 'Caveat', fontWeight: 700, size: 0.07, css: 'font:700 24px Caveat' },
    { text: 'DISPLAY CAPS', fontFamily: 'Bebas Neue', fontWeight: 400, size: 0.1, charSpacing: 200, css: 'font:400 26px "Bebas Neue";letter-spacing:4px' },
    { text: 'Retro Vibes', fontFamily: 'Lobster', fontWeight: 400, size: 0.08, css: 'font:400 24px Lobster' },
    { text: 'Modern Clean', fontFamily: 'Montserrat', fontWeight: 700, size: 0.07, css: 'font:700 22px Montserrat' },
    { text: 'Marker Text', fontFamily: 'Permanent Marker', fontWeight: 400, size: 0.07, css: 'font:400 22px "Permanent Marker"' },
    { text: 'Statement', fontFamily: 'Abril Fatface', fontWeight: 400, size: 0.09, css: 'font:400 24px "Abril Fatface"' },
  ];

  global.LayerlyPresets = { SIZES, SHAPES, shapeSvg, ICONS, iconSvg, GRADIENTS, PALETTES, TEXT_STYLES, TEXT_COMBOS };
})(window);
