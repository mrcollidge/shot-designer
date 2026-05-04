# Shot Designer

A simple, classroom-friendly web app for blocking shots in short films. Built for Year 10 film classes.

Students lay out their shots on a top-down floor plan with actors (colour-coded circles), camera positions, arrows, walls and doors, then export the whole sequence as a PDF (six shots per A4 page) to take into a shoot.

## Features

- **Actors** — colour-coded circles with named roles, managed from a single roster
- **Camera positions** — directional camera icons with labels and rotation
- **Arrows & movement arrows** — solid arrows for blocking, dashed blue for actor movement
- **Floor plans** — walls, doors, and nameable rectangular objects (desk, chair, etc.)
- **Text labels** — drop free-text notes anywhere on the canvas
- **Multiple shots per project** — automatically numbered, with title, description and dialogue
- **Script import** — drop in a StudioBinder PDF and pick which dialogue lines belong to each shot
- **Save / open** — auto-saves to the browser; download a `.json` file to back up or share
- **PDF export** — A4 portrait, 6 shots per page, ready to print

## Running locally

It's a static site — no build step.

```sh
# from the project folder
python3 -m http.server 8080
# then open http://localhost:8080
```

Or just open `index.html` directly in a browser. (PDF script import requires serving over `http://` because of how the PDF.js worker loads — but everything else works offline.)

## Deploying to Render

The project ships with a `render.yaml` for one-click deployment.

1. **Push to GitHub** (see below).
2. Sign in at [render.com](https://render.com) → **New** → **Blueprint** → connect your GitHub account → pick this repo.
3. Render reads `render.yaml`, creates a free static site, and deploys it. Done.

You'll get a URL like `https://shot-designer-xyz.onrender.com` to share with your class.

### Manual setup (if you prefer)
- New → **Static Site**
- Connect this repo
- Build command: *leave empty*
- Publish directory: `.`

## Pushing to GitHub

From this folder, in a terminal:

```sh
git init
git add .
git commit -m "Initial commit"

# Create a new empty repo on github.com first (e.g. "shot-designer")
git branch -M main
git remote add origin https://github.com/<your-username>/shot-designer.git
git push -u origin main
```

After that, every push to `main` triggers a redeploy on Render.

## How students use it

1. **Add actors** in the bottom-left roster — give each role a name and colour.
2. Drop **actors** and a **camera** onto the canvas using the toolbar.
3. Use **arrows** for camera direction and **dashed arrows** for actor movement.
4. Build a quick **floor plan** with walls, doors and labelled objects (desk, chair…).
5. Add a **shot title** and **description** in the right-hand panel.
6. (Optional) Click **Import script…** and select a StudioBinder PDF. Then "Add dialogue line" on each shot to pick which lines are spoken.
7. **+ Add shot** to make the next shot. Repeat until done.
8. **Save** to download a `.json` file (so they can keep working at home).
9. **Export PDF** to hand in or take onto set.

## Keyboard shortcuts

| Key | Tool |
|-----|------|
| V | Select / move |
| A | Actor |
| C | Camera |
| R | Arrow |
| M | Movement arrow |
| W | Wall |
| D | Door |
| O | Object |
| T | Text |
| Delete / Backspace | Delete selected |
| Esc | Deselect |
| Shift (while dragging a wall) | Snap horizontal/vertical |

## Tech notes

- Pure HTML/JS/CSS, no build step
- SVG canvas (great for printing — vector-clean)
- [pdf.js](https://mozilla.github.io/pdf.js/) for parsing StudioBinder PDFs
- [jsPDF](https://github.com/parallax/jsPDF) for export
- Browser `localStorage` for autosave

## License

MIT — free to use and remix in your classroom.
