# Changelog

Each version's section becomes its GitHub Release notes. When an admin opens Layerly,
it shows every section between the version they're running and the latest.

## [0.4.2] - 2026-12-15

- The Uploads and Background panels now show your 15 most recent images, so they open instantly even with a big library. Press **Show 15 more** or **Show all** to see older ones.

## [0.4.1] - 2026-12-15

- Layerly is much faster with lots of uploaded photos. The Uploads, Background and Brand panels now show small previews instead of downloading every full-size photo (in our test with 40 photos the Uploads panel went from about 13 seconds and 82 MB to about 1 second and under 1 MB). Previews for photos you uploaded earlier are made automatically the first time you open those panels.
- The home page and editor open faster: your list of designs is a fraction of the size, and your browser now keeps uploads, design thumbnails, fonts and scripts instead of downloading them again on every visit.

## [0.4.0] - 2026-12-09

- New **Download Now** button in the editor: one click saves your design with the default settings (WEBP at original size, all pages; PNG in Safari), however you last set the download options.
- The old **Download** button is now called **Download Options** and works exactly as before, for choosing the file type, size, transparency and pages.

## [0.3.2] - 2026-12-09

- Layerly now checks for updates every time an admin opens or refreshes the home page or Settings, and every 30 minutes while it's open, so a new version shows up straight away. **Update Later** closes the window until the next time you open Layerly.
- Settings → Updates has a switch to turn automatic update checks off, and **Check now** to check any time.

## [0.3.1] - 2026-12-09

- A cleaner home page: section titles now have a small arrow to close or open them, and one **Reorder** button above the sections turns them into cards you drag into place (or move with the arrows). Press **Done** to keep the order.
- After an update, your browser now always loads Layerly's new look straight away instead of mixing in old saved copies of its styles.

## [0.3.0] - 2026-12-09

- Tidy up your home page: click a section's title (Start a new design, Your designs, Shared with you, Starter Templates) to close or open it, and drag the **⋮⋮** handle or use the **↑ ↓** buttons next to it to change the order. Layerly remembers your layout on your account, so it's the same on every device. While you search, closed sections open so no results are hidden.

## [0.2.0] - 2026-12-09

- **Update Now**: Layerly tells admins when a new version is out, shows what changed, and installs it in one click when the Docker socket is shared with it (see the README). Otherwise it shows how to redeploy. Settings → Updates checks on demand.
- Download designs as **WEBP**, now the default image format. It keeps transparent backgrounds like PNG. Safari can't save WEBP, so it starts on PNG there.
- Drag an image from Uploads or Photos onto a corner of the page to fill the whole page with it.
- Double-click an image (or choose **Adjust crop…**) to see the whole image and drag or resize it inside its frame, like Canva. Cropping never deletes the hidden parts.

## [0.1.0] - 2026-12-04

- First release: designs, templates, brand kits, sharing and user accounts.
