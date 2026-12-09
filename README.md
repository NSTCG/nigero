# NIGERO — Bio-Lab Escape

A browser-based **co-op / solo survival-horror escape game** built with **TypeScript + Three.js + Vite**, running on **PC, mobile (touch), and WebXR VR** from a single codebase.

## Story

Earth is lost. Every surface on the planet is infected by **Specimens** — bio-mechanical parasites that consumed the biosphere. The last hope for humanity is a pair of subjects — **a couple sealed in cryo stasis pods** — awakened with **erased memories** inside an abandoned underground research lab. Around them, the facility still hums: monitors flicker, TVs play corrupted **voice logs** and project test recordings, scattered in bits and pieces across the sector. Each fragment they recover is a memory trigger — a reminder of who they were, what they agreed to, and why only they can carry the cure out.

Find the **BIO-KEY**, authenticate the **EXIT AIRLOCK** with dual biometric hand-scans, climb the stairwell to the flooded dock, and sail the rescue boat before the 8-minute containment purge incinerates the sector.

## Features

- **Procedural lab levels** — seeded maze generation, braided corridors, themed rooms, infinite escalating sectors with constant balanced difficulty.
- **Story mode** — cryo-pod awakening, memory-loss framing, wall-mounted **TVs streaming fragmented voice logs** & project test recordings that reconstruct the backstory.
- **Multiple locations** — settings let you change the facility sector; the entire scene re-skins procedurally (wall/floor/ceiling textures, shaders, lighting, prop meanings).
- **Unified 3D spatial UI** — one diegetic UI system for desktop, mobile and VR: a star-field hub in the sky sphere, buttons that pop forward on selection, blink transitions in and out of the game.
- **Tutorial** — in-UI controls guide for VR / PC / Mobile with a live-animated controller demonstration.
- **Co-op** — AI partner, split-screen local, or online rooms via PeerJS with 6-DoF hand syncing.
- **VR** — WebXR with realistic articulated hands, trigger/grip finger animation, laser pointer UI, snap/smooth turning, bio-watch radar.
- **Mobile** — free-floating twin joysticks, tap-to-interact raycasting, portrait-safe HUD.

## Run

```bash
npm install
npm run dev        # dev server
npm run build      # type-check + production build -> dist/
npm test           # vitest unit tests
```

Open the dev URL, choose a mode, and press **INITIATE AWAKENING**. In VR press **ENTER WEBXR VR** (Quest Browser / desktop WebXR runtime required).

## Controls

| Action | PC | Mobile | VR |
| --- | --- | --- | --- |
| Move | WASD | Left joystick | Left stick |
| Look | Mouse / drag | Right joystick (drag) | Right stick (turn) |
| Interact / revive | E / hold R | INTERACT / REVIVE buttons | Trigger |
| Bio-watch | Q / Tab | WATCH button | Left wrist |
| Menu / pause | Esc | ☰ MENU | B button |

## Tech

- Three.js (WebGL + WebXR), TypeScript, Vite, Vitest
- Procedural PBR canvas textures (no external assets), synthesized WebAudio soundtrack & SFX
- PeerJS data channels for online co-op; deterministic seeded PRNG for reproducible levels
