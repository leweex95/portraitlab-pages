# PortraitLab Pages frontend

Public TypeScript/Vite shell for PortraitLab. GitHub Pages serves static files publicly; all authentication and privileged actions belong in the backend Worker. The app intentionally shows a setup notice until authentication and processing tasks are implemented and verified.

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

Do not upload images without authorization. PortraitLab reports non-biometric visual similarity, not identity verification.
