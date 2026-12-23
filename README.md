# AirTouch — Finger & Hand Camera Control

Control floating physics objects with your fingers using your webcam. Built with zero build steps using vanilla HTML/CSS/JS and [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) for real-time 21-point 3D hand tracking on both hands simultaneously.

## Run Locally

Webcam access requires `http://localhost` (or `https://`). Serve this folder with any static server:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080` in Chrome, Edge, Safari, or Firefox and click **Start Camera**.

## Hand Gestures

| Gesture | Action |
| --- | --- |
| **Pinch** (Thumb + Index) | Grab, drag, spin, and throw an object |
| **Two-Hand Pinch** | Grab an object with both hands to resize & rotate it |
| **Point** (Index extended) | Magnetic attract toward your fingertip |
| **Open Palm** | Push & scatter nearby objects |
| **Closed Fist** | Create a swirling gravity vortex |
| **Peace Sign** (Index + Middle) | Spawn a new object between your fingers |

Mouse and touch dragging/flinging also works anytime as a fallback.

## Privacy

All video frames are processed locally inside your browser; nothing is recorded or uploaded.
