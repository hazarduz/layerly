<img src="public/img/logo.svg" alt="" width="72">

# Layerly

A self-hosted, Canva-style design editor. Make social posts, presentations, posters, flyers,
business cards and more in the browser. Everything stays on your own server.

## Features

**Dashboard**
- 14 preset sizes (Instagram post/story, Facebook, X, LinkedIn, YouTube thumbnail, presentation, A4, Letter, poster, business card, logo, invitation, email header) plus custom sizes
- 12 built-in templates that adapt to any page size
- Your designs, with thumbnails, search, rename, duplicate and delete
- Designs other people shared with you, with who owns them and whether you can view or edit

**Editor**
- Drag-and-drop canvas with smart guides that snap to the page and to other elements
- Multi-page designs: add, duplicate, delete and reorder pages (drag the thumbnails)
- Elements: 20+ shapes, lines (solid, dashed, dotted), 32 icons and gradient blocks
- Text: 22 bundled Google fonts (self-hosted, no CDN), styles and font combinations, bold, italic, underline and strikethrough (on the whole box or only the selected characters), alignment, letter spacing, line height, case conversion, bullet lists, and 9 effects (shadow, lift, hollow, outline, neon, echo, glitch, background)
- Images: upload by button, drag and drop or paste. Drag an image from Uploads or Photos onto a corner of the page to fill the whole page with it. Double-click an image (or choose *Adjust crop*) to see the whole image and drag it into place or resize it inside its frame, like Canva. Cropping never deletes the hidden parts Filter presets and adjustments (brightness, contrast, saturation, vibrance, hue, blur, grain, pixelate, B&W, sepia, invert), crop, circle and rounded masks, borders, replace, set as background
- Fills: solid colour or linear gradient (two colours plus angle), borders, corner rounding, shadows, transparency
- Backgrounds: colours, gradients or images
- Freehand drawing: pencil, marker, highlighter, spray and circle brushes
- Charts (bar, line, pie, donut) you can edit after adding, and QR codes
- Brand tab: add your logos and brand text styles in one click, apply brand colours and fonts
- Upload your own fonts (TTF, OTF, WOFF, WOFF2)
- Layers panel: reorder by dragging, show/hide, lock, rename
- Group and ungroup, align and distribute, flip, bring forward and send back, exact position, size and rotation
- Undo and redo for each page, copy and paste (also between designs), right-click menu, keyboard shortcuts
- Resize a design, with an option to make a resized copy (like Magic Resize)
- Download as PNG or WEBP (with transparent background), JPG, PDF (multi-page), SVG, or a `.json` project file you can import again. Choose 0.5× to 3× resolution. Several pages download as a ZIP
- Present mode: full-screen slideshow
- Autosave

**Brand kit** (Settings → Brand kit)
- Upload your website's fonts and choose which are brand fonts. Brand fonts are listed first in every font menu
- Heading, subheading and body text styles: font, weight, size, letter spacing, colour, italic and uppercase
- Brand colours and logos

**Sharing** (Settings → Sharing, or *Share* in the editor and on each design)
- Give each person on your Layerly **Can view** or **Can edit** for any of your designs, for example "Hazarduz and Benjawi can edit" or "Hazarduz can edit, Benjawi can view"
- Settings → Sharing shows all your designs against all people in one table, with "set all" for a person
- *Can view*: open, present, download and make their own copy. *Can edit*: change the design too. Only the owner can change sharing or delete it
- Fonts you uploaded travel with your shared designs, so they look right for everyone
- If two people change the same design at once, the second save asks whether to load the other version, save as a copy, or replace it

**Accounts**
- Several people can use one Layerly. Each person has their own designs, uploads and brand kit, private unless they share a design
- The first person to open Layerly creates the admin account
- Admins invite friends with one-time links (which expire after 1, 7 or 30 days), or add accounts directly. They can also reset passwords, make someone an admin, or delete accounts
- Everyone can change their own password. This logs out their other devices
- Passwords are stored hashed (scrypt). Logins last 30 days. After 10 wrong passwords, logins from that address are paused for 15 minutes. Requests sent from other websites are blocked

**Optional**
- Stock photos: set `UNSPLASH_ACCESS_KEY` to search millions of free Unsplash photos from the Photos tab

## Run it

### With Node.js (18 or newer)

```bash
npm install
npm start
```

Open http://localhost:3000.

### With Docker (recommended for a home server)

Works on any machine that runs Docker: a Linux box, Raspberry Pi 4/5 (64-bit), Synology, Unraid,
TrueNAS or Portainer. A ready-made image (`ghcr.io/hazarduz/layerly`, for amd64 and arm64) is
published automatically by GitHub Actions, so nothing is built on your server.

**Portainer:** go to *Stacks → Add stack → Web editor*, paste the contents of
[`docker-compose.yml`](docker-compose.yml), and change the data folder line to a full path on your
server, for example `/srv/layerly/data:/data`. Add any settings from `.env.example` under
*Environment variables*, then click *Deploy the stack*. To update, open the stack and choose
*Update the stack* with *Re-pull image* turned on.

**Command line:**

```bash
mkdir layerly && cd layerly
curl -O https://raw.githubusercontent.com/hazarduz/layerly/HEAD/docker-compose.yml
curl -o .env https://raw.githubusercontent.com/hazarduz/layerly/HEAD/.env.example   # optional: edit it
docker compose up -d
```

Open `http://<your-server-ip>:3000` and create the admin account straight away. Until you do,
anyone who can reach the page could create it (or set `LAYERLY_ADMIN_USERNAME` and
`LAYERLY_ADMIN_PASSWORD` to have it created on start-up). Then go to **Settings → People & invites**.

Designs, uploads and accounts are kept in `./data` (or the `LAYERLY_DATA` folder you choose).
Back up that folder.

To update: `docker compose pull && docker compose up -d`

To build the image yourself instead of downloading it, clone the repository and run
`docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`.

**Notes**
- Set `PUID`/`PGID` to the user that should own the data folder (run `id` on the server).
  Common values: most Linux 1000/1000, Synology 1026/100, Unraid 99/100. The container fixes
  the folder's ownership at start-up and then runs as that user, not as root.
- The container has a health check (`/healthz`), and logs are capped at 30 MB.

### Settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DATA_DIR` | `./data` | Where designs, uploads and the brand kit are stored |
| `LAYERLY_ADMIN_USERNAME` / `LAYERLY_ADMIN_PASSWORD` | *(empty)* | Creates the admin account on first start, if there are no accounts yet |
| `TRUST_PROXY` | *(empty)* | Set to `1` behind a reverse proxy, so login limits see real addresses and cookies are marked secure on HTTPS |
| `PUID` / `PGID` | `1000` / `1000` | Docker only: user and group that own the data folder |
| `LAYERLY_PORT` / `LAYERLY_DATA` | `3000` / `./data` | Docker Compose only: port and folder on your server |
| `UNSPLASH_ACCESS_KEY` | *(empty)* | Turns on stock photo search |

If friends reach it over the internet, put it behind HTTPS (for example Caddy, nginx or a
Cloudflare Tunnel) and set `TRUST_PROXY=1`. Without HTTPS, passwords travel unencrypted.

**Upgrading from a version without accounts:** your existing designs, uploads and brand kit
move to the admin account when you create it. `LAYERLY_PASSWORD` is no longer used.

**Forgot a password?** An admin can reset anyone's password under **Settings → People & invites**. If the admin
forgot theirs, run this on the server, then restart Layerly:

```bash
docker exec layerly node scripts/reset-password.js <username> <new-password>
```

Without Docker, run `node scripts/reset-password.js <username> <new-password>`.

## How it works

- **Backend:** `server.js`, a small Express app. Designs are stored as JSON files in `data/designs/`, uploads in `data/uploads/`, accounts in `data/users.json`. There is no database to set up.
- **Frontend:** plain JavaScript with [Fabric.js](http://fabricjs.com/) 5 for the canvas, jsPDF for PDF export, JSZip for multi-page downloads and qrcode-generator for QR codes. All libraries and fonts are served from your own server.

```
server.js            API + static hosting
lib/auth.js          accounts, sessions, invites
public/login.html    log in / first-run setup / invite sign-up
public/settings.html account, brand kit, sharing, people and invites (admins)
public/index.html    dashboard
public/editor.html   editor
public/js/editor.js  editor logic
public/js/share.js   share dialog
public/js/presets.js sizes, shapes, icons, colours, text styles
public/js/templates.js built-in templates
public/css/app.css   styles
```

## Not included (compared with Canva)

Canva is built by thousands of engineers. These are **not** in Layerly:

- Real-time co-editing (seeing each other's changes live) and comments. Shared designs can be edited by several people, but not at the same moment
- Sharing by public link with people who have no account
- AI tools (Magic Write, background remover, Magic Edit, text-to-image)
- Video editing, animations and audio
- Canva's library of stock graphics, videos and premium templates
- Printing and delivery, content scheduling, and social media publishing
- Websites, whiteboards, docs and spreadsheets
- Curved text, image frames and grids, and tables
- Mobile apps
