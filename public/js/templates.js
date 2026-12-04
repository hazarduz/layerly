/* Built-in templates. Coordinates are fractions of the page so every template
   adapts to any design size. Font sizes are fractions of the page width. */
(function (global) {
  function linear(c1, c2, angleDeg, w, h) {
    const a = ((angleDeg || 0) * Math.PI) / 180;
    const cx = w / 2, cy = h / 2;
    const len = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a));
    const dx = (Math.sin(a) * len) / 2, dy = (-Math.cos(a) * len) / 2;
    return {
      type: 'linear', gradientUnits: 'pixels',
      coords: { x1: cx - dx, y1: cy - dy, x2: cx + dx, y2: cy + dy },
      colorStops: [{ offset: 0, color: c1 }, { offset: 1, color: c2 }],
    };
  }

  const T = [
    {
      id: 'quote', name: 'Inspirational Quote', category: 'Social', size: [1080, 1080],
      bg: { gradient: ['#7c3aed', '#06b6d4', 135] },
      items: [
        { t: 'circle', cx: 0.86, cy: 0.12, r: 0.22, fill: '#ffffff', opacity: 0.12 },
        { t: 'circle', cx: 0.1, cy: 0.92, r: 0.16, fill: '#ffffff', opacity: 0.1 },
        { t: 'text', text: '“', x: 0.1, y: 0.12, w: 0.3, size: 0.28, font: 'Playfair Display', weight: 700, color: '#ffffff', opacity: 0.5 },
        { t: 'text', text: 'Creativity is intelligence having fun.', x: 0.1, y: 0.34, w: 0.8, size: 0.085, font: 'Playfair Display', weight: 700, color: '#ffffff', lh: 1.1 },
        { t: 'rect', x: 0.1, y: 0.73, w: 0.12, h: 0.008, fill: '#ffffff' },
        { t: 'text', text: 'ALBERT EINSTEIN', x: 0.1, y: 0.77, w: 0.8, size: 0.032, font: 'Montserrat', weight: 700, color: '#ffffff', ls: 300 },
      ],
    },
    {
      id: 'sale', name: 'Flash Sale', category: 'Marketing', size: [1080, 1080],
      bg: { color: '#111827' },
      items: [
        { t: 'rect', x: -0.1, y: 0.62, w: 1.3, h: 0.22, fill: '#facc15', angle: -8 },
        { t: 'text', text: 'FLASH', x: 0.08, y: 0.1, w: 0.84, size: 0.2, font: 'Anton', color: '#ffffff', align: 'center', ls: 50 },
        { t: 'text', text: 'SALE', x: 0.08, y: 0.32, w: 0.84, size: 0.24, font: 'Anton', color: '#facc15', align: 'center', ls: 50 },
        { t: 'text', text: 'UP TO 50% OFF', x: 0.05, y: 0.67, w: 0.9, size: 0.085, font: 'Anton', color: '#111827', align: 'center', angle: -8 },
        { t: 'text', text: 'This weekend only · shop.example.com', x: 0.1, y: 0.9, w: 0.8, size: 0.03, font: 'Inter', color: '#9ca3af', align: 'center' },
      ],
    },
    {
      id: 'event', name: 'Event Poster', category: 'Print', size: [1500, 2100],
      bg: { gradient: ['#fde68a', '#fb7185', 180] },
      items: [
        { t: 'circle', cx: 0.5, cy: 0.33, r: 0.33, fill: '#ffffff', opacity: 0.35 },
        { t: 'text', text: 'SUMMER', x: 0.08, y: 0.12, w: 0.84, size: 0.17, font: 'Bebas Neue', color: '#7c2d12', align: 'center', ls: 100 },
        { t: 'text', text: 'Music Festival', x: 0.08, y: 0.26, w: 0.84, size: 0.11, font: 'Pacifico', color: '#ffffff', align: 'center' },
        { t: 'rect', x: 0.2, y: 0.58, w: 0.6, h: 0.002, fill: '#7c2d12' },
        { t: 'text', text: 'JULY 18 – 20', x: 0.08, y: 0.62, w: 0.84, size: 0.07, font: 'Montserrat', weight: 700, color: '#7c2d12', align: 'center', ls: 200 },
        { t: 'text', text: 'Riverside Park · Live bands · Food trucks', x: 0.1, y: 0.7, w: 0.8, size: 0.035, font: 'Inter', color: '#7c2d12', align: 'center' },
        { t: 'rect', x: 0.3, y: 0.82, w: 0.4, h: 0.06, fill: '#7c2d12', rx: 0.03 },
        { t: 'text', text: 'GET TICKETS', x: 0.3, y: 0.835, w: 0.4, size: 0.035, font: 'Montserrat', weight: 700, color: '#ffffff', align: 'center', ls: 150 },
      ],
    },
    {
      id: 'pres-title', name: 'Presentation Title', category: 'Business', size: [1920, 1080],
      bg: { color: '#0f172a' },
      items: [
        { t: 'rect', x: 0.62, y: 0, w: 0.38, h: 1, fill: '#6366f1' },
        { t: 'circle', cx: 0.62, cy: 0.5, r: 0.2, fill: '#06b6d4' },
        { t: 'text', text: 'QUARTERLY REVIEW', x: 0.07, y: 0.28, w: 0.5, size: 0.018, font: 'Montserrat', weight: 700, color: '#38bdf8', ls: 400 },
        { t: 'text', text: 'Building the future, together', x: 0.07, y: 0.35, w: 0.48, size: 0.045, font: 'Inter', weight: 700, color: '#ffffff', lh: 1.1 },
        { t: 'text', text: 'Presented by the Strategy Team', x: 0.07, y: 0.68, w: 0.5, size: 0.014, font: 'Inter', color: '#94a3b8' },
      ],
    },
    {
      id: 'pres-content', name: 'Presentation — Three Points', category: 'Business', size: [1920, 1080],
      bg: { color: '#ffffff' },
      items: [
        { t: 'text', text: 'Our three priorities', x: 0.07, y: 0.1, w: 0.86, size: 0.035, font: 'Inter', weight: 700, color: '#0f172a' },
        { t: 'rect', x: 0.07, y: 0.35, w: 0.26, h: 0.45, fill: '#eef2ff', rx: 0.02 },
        { t: 'rect', x: 0.37, y: 0.35, w: 0.26, h: 0.45, fill: '#ecfeff', rx: 0.02 },
        { t: 'rect', x: 0.67, y: 0.35, w: 0.26, h: 0.45, fill: '#fdf2f8', rx: 0.02 },
        { t: 'text', text: '01', x: 0.09, y: 0.39, w: 0.2, size: 0.03, font: 'Montserrat', weight: 700, color: '#6366f1' },
        { t: 'text', text: '02', x: 0.39, y: 0.39, w: 0.2, size: 0.03, font: 'Montserrat', weight: 700, color: '#0891b2' },
        { t: 'text', text: '03', x: 0.69, y: 0.39, w: 0.2, size: 0.03, font: 'Montserrat', weight: 700, color: '#db2777' },
        { t: 'text', text: 'Delight customers with faster, simpler experiences.', x: 0.09, y: 0.52, w: 0.22, size: 0.0135, font: 'Inter', color: '#334155', lh: 1.3 },
        { t: 'text', text: 'Grow into two new markets with focused launches.', x: 0.39, y: 0.52, w: 0.22, size: 0.0135, font: 'Inter', color: '#334155', lh: 1.3 },
        { t: 'text', text: 'Invest in our people, tools and culture.', x: 0.69, y: 0.52, w: 0.22, size: 0.0135, font: 'Inter', color: '#334155', lh: 1.3 },
      ],
    },
    {
      id: 'yt', name: 'YouTube Thumbnail', category: 'Video', size: [1280, 720],
      bg: { gradient: ['#f43f5e', '#8b5cf6', 90] },
      items: [
        { t: 'rect', x: 0.55, y: 0.1, w: 0.4, h: 0.8, fill: '#ffffff', opacity: 0.15, rx: 0.03, angle: 6 },
        { t: 'text', text: '10 TIPS', x: 0.05, y: 0.14, w: 0.55, size: 0.13, font: 'Anton', color: '#fde047', stroke: '#111827', sw: 0.006 },
        { t: 'text', text: 'YOU NEED TO KNOW', x: 0.05, y: 0.45, w: 0.55, size: 0.065, font: 'Anton', color: '#ffffff', lh: 1 },
        { t: 'rect', x: 0.05, y: 0.75, w: 0.25, h: 0.1, fill: '#111827', rx: 0.02 },
        { t: 'text', text: 'WATCH NOW ▶', x: 0.05, y: 0.775, w: 0.25, size: 0.025, font: 'Montserrat', weight: 700, color: '#ffffff', align: 'center' },
      ],
    },
    {
      id: 'bizcard', name: 'Business Card', category: 'Print', size: [1050, 600],
      bg: { color: '#fafaf9' },
      items: [
        { t: 'rect', x: 0, y: 0, w: 0.035, h: 1, fill: '#0d9488' },
        { t: 'text', text: 'Alex Morgan', x: 0.1, y: 0.22, w: 0.8, size: 0.07, font: 'DM Serif Display', color: '#1c1917' },
        { t: 'text', text: 'CREATIVE DIRECTOR', x: 0.1, y: 0.4, w: 0.8, size: 0.022, font: 'Montserrat', weight: 700, color: '#0d9488', ls: 300 },
        { t: 'rect', x: 0.1, y: 0.55, w: 0.2, h: 0.005, fill: '#d6d3d1' },
        { t: 'text', text: 'alex@example.com\n+1 (555) 010-2030\nexample.com', x: 0.1, y: 0.62, w: 0.6, size: 0.024, font: 'Inter', color: '#57534e', lh: 1.4 },
      ],
    },
    {
      id: 'birthday', name: 'Birthday Invite', category: 'Print', size: [1500, 2100],
      bg: { color: '#fdf2f8' },
      items: [
        { t: 'circle', cx: 0.15, cy: 0.1, r: 0.12, fill: '#f9a8d4' },
        { t: 'circle', cx: 0.9, cy: 0.2, r: 0.08, fill: '#a5b4fc' },
        { t: 'circle', cx: 0.85, cy: 0.9, r: 0.14, fill: '#fde68a' },
        { t: 'circle', cx: 0.08, cy: 0.82, r: 0.06, fill: '#99f6e4' },
        { t: 'text', text: "You're invited!", x: 0.08, y: 0.25, w: 0.84, size: 0.1, font: 'Dancing Script', weight: 700, color: '#be185d', align: 'center' },
        { t: 'text', text: "MIA'S 30TH", x: 0.08, y: 0.4, w: 0.84, size: 0.13, font: 'Bebas Neue', color: '#1e1b4b', align: 'center', ls: 100 },
        { t: 'text', text: 'BIRTHDAY PARTY', x: 0.08, y: 0.5, w: 0.84, size: 0.05, font: 'Montserrat', weight: 700, color: '#1e1b4b', align: 'center', ls: 300 },
        { t: 'text', text: 'Saturday, March 14 · 7 PM\nThe Garden Rooftop', x: 0.1, y: 0.62, w: 0.8, size: 0.04, font: 'Inter', color: '#4c1d95', align: 'center', lh: 1.4 },
        { t: 'text', text: 'RSVP to Sam · 555-0100', x: 0.1, y: 0.78, w: 0.8, size: 0.03, font: 'Inter', weight: 700, color: '#be185d', align: 'center' },
      ],
    },
    {
      id: 'story', name: 'Story Announcement', category: 'Social', size: [1080, 1920],
      bg: { gradient: ['#0f172a', '#1e3a8a', 180] },
      items: [
        { t: 'tri', x: 0.55, y: 0.05, w: 0.6, h: 0.3, fill: '#38bdf8', opacity: 0.25, angle: 20 },
        { t: 'text', text: 'NEW', x: 0.1, y: 0.3, w: 0.8, size: 0.24, font: 'Anton', color: '#38bdf8' },
        { t: 'text', text: 'Collection drop', x: 0.1, y: 0.47, w: 0.8, size: 0.12, font: 'Playfair Display', fontStyle: 'italic', weight: 700, color: '#ffffff', lh: 1 },
        { t: 'text', text: 'Swipe up to explore the full range →', x: 0.1, y: 0.78, w: 0.8, size: 0.04, font: 'Inter', color: '#cbd5e1' },
      ],
    },
    {
      id: 'minimal', name: 'Minimal Announcement', category: 'Social', size: [1080, 1080],
      bg: { color: '#f5f5f4' },
      items: [
        { t: 'rect', x: 0.08, y: 0.08, w: 0.84, h: 0.84, fill: '', stroke: '#1c1917', sw: 0.003 },
        { t: 'text', text: 'we are', x: 0.1, y: 0.33, w: 0.8, size: 0.06, font: 'Caveat', weight: 700, color: '#78716c', align: 'center' },
        { t: 'text', text: 'OPEN', x: 0.1, y: 0.4, w: 0.8, size: 0.2, font: 'DM Serif Display', color: '#1c1917', align: 'center', ls: 200 },
        { t: 'text', text: 'MON – SAT · 9AM – 6PM', x: 0.1, y: 0.66, w: 0.8, size: 0.03, font: 'Montserrat', weight: 700, color: '#1c1917', align: 'center', ls: 300 },
      ],
    },
    {
      id: 'linkedin', name: 'Professional Banner', category: 'Social', size: [1584, 396],
      bg: { gradient: ['#0ea5e9', '#6366f1', 90] },
      items: [
        { t: 'circle', cx: 0.9, cy: 0.1, r: 0.12, fill: '#ffffff', opacity: 0.15 },
        { t: 'circle', cx: 0.78, cy: 1.0, r: 0.1, fill: '#ffffff', opacity: 0.1 },
        { t: 'text', text: 'Product Designer · Speaker · Mentor', x: 0.35, y: 0.32, w: 0.6, size: 0.028, font: 'Montserrat', weight: 700, color: '#ffffff' },
        { t: 'text', text: 'Helping teams build products people love', x: 0.35, y: 0.55, w: 0.6, size: 0.017, font: 'Inter', color: '#e0f2fe' },
      ],
    },
    {
      id: 'recipe', name: 'Recipe Card', category: 'Print', size: [1500, 2100],
      bg: { color: '#fffbeb' },
      items: [
        { t: 'rect', x: 0, y: 0, w: 1, h: 0.18, fill: '#ea580c' },
        { t: 'text', text: 'Grandma’s Apple Pie', x: 0.07, y: 0.05, w: 0.86, size: 0.075, font: 'Lobster', color: '#fff7ed' },
        { t: 'text', text: 'INGREDIENTS', x: 0.07, y: 0.23, w: 0.4, size: 0.03, font: 'Montserrat', weight: 700, color: '#9a3412', ls: 200 },
        { t: 'text', text: '• 6 apples\n• 1 cup sugar\n• 2 tsp cinnamon\n• 2 pie crusts\n• 2 tbsp butter', x: 0.07, y: 0.28, w: 0.4, size: 0.03, font: 'Inter', color: '#431407', lh: 1.5 },
        { t: 'text', text: 'METHOD', x: 0.52, y: 0.23, w: 0.4, size: 0.03, font: 'Montserrat', weight: 700, color: '#9a3412', ls: 200 },
        { t: 'text', text: '1. Preheat oven to 220°C.\n2. Slice apples and toss with sugar and cinnamon.\n3. Fill the crust, dot with butter, cover.\n4. Bake 45 minutes until golden.', x: 0.52, y: 0.28, w: 0.41, size: 0.028, font: 'Inter', color: '#431407', lh: 1.5 },
      ],
    },
  ];

  function build(tpl, W, H) {
    const objects = [];
    for (const it of tpl.items) {
      const base = { opacity: it.opacity ?? 1, angle: it.angle || 0 };
      if (it.t === 'rect' || it.t === 'tri') {
        objects.push({
          ...base, type: it.t === 'tri' ? 'triangle' : 'rect', left: it.x * W, top: it.y * H, width: it.w * W, height: it.h * H,
          fill: it.fill === '' ? '' : it.fill, stroke: it.stroke || null, strokeWidth: it.sw ? it.sw * W : 0,
          rx: it.rx ? it.rx * W : 0, ry: it.rx ? it.rx * W : 0,
        });
      } else if (it.t === 'circle') {
        const r = it.r * Math.min(W, H);
        objects.push({ ...base, type: 'circle', left: it.cx * W - r, top: it.cy * H - r, radius: r, fill: it.fill, strokeWidth: 0 });
      } else if (it.t === 'line') {
        objects.push({
          ...base, type: 'line', x1: it.x1 * W, y1: it.y1 * H, x2: it.x2 * W, y2: it.y2 * H,
          left: Math.min(it.x1, it.x2) * W, top: Math.min(it.y1, it.y2) * H - (it.sw * W) / 2,
          stroke: it.stroke, strokeWidth: it.sw * W,
        });
      } else if (it.t === 'text') {
        objects.push({
          ...base, type: 'textbox', text: it.text, left: it.x * W, top: it.y * H, width: it.w * W,
          fontSize: it.size * W, fontFamily: it.font || 'Inter', fontWeight: it.weight || 400, fontStyle: it.fontStyle || 'normal',
          fill: it.color || '#000', textAlign: it.align || 'left', charSpacing: it.ls || 0, lineHeight: it.lh || 1.16,
          stroke: it.stroke || null, strokeWidth: it.sw ? it.sw * W : 0, paintFirst: it.stroke ? 'stroke' : 'fill',
          splitByGrapheme: false, styles: [],
        });
      }
    }
    let background = '#ffffff';
    if (tpl.bg.color) background = tpl.bg.color;
    if (tpl.bg.gradient) background = linear(tpl.bg.gradient[0], tpl.bg.gradient[1], tpl.bg.gradient[2], W, H);
    return { version: '5.3.0', objects, background };
  }

  function fontsUsed(tpl) {
    return [...new Set(tpl.items.filter((i) => i.t === 'text').map((i) => `${i.fontStyle || 'normal'} ${i.weight || 400} 20px "${i.font || 'Inter'}"`))];
  }

  global.LayerlyTemplates = { list: T, build, linear, fontsUsed };
})(window);
