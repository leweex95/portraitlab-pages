# PortraitLab Pages frontend

Public TypeScript/Vite frontend for PortraitLab. GitHub Pages serves static files publicly; authentication, job metadata, image storage, and workflow dispatch belong in the backend Worker. The frontend keeps the short-lived session token in memory and sends it only as a bearer token to the configured Worker.

## Local development

Requirements: Node.js 22 and npm.

```powershell
npm ci
npm run check
npm run lint
npm test
npm run build
```

The production build uses `/portraitlab-pages/` as its Pages base path. `VITE_API_BASE_URL` in `.env.example` is public configuration only and must never contain credentials.

The initial operation is face detection and image-quality assessment (`face_quality` v1.0.0). The two images are assessed independently. The app does not compare images or verify identity. Browser checks are an early usability guard; the Worker/backend remains responsible for authoritative validation. Submit only images you are authorized to use. Until the Worker is deployed and OAuth/dispatch configuration is completed, live sign-in or job submission is unavailable.
