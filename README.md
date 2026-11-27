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
npm run check:artifact
npx playwright install chromium
npm run test:e2e
```

The production build uses `/portraitlab-pages/` as its Pages base path. `VITE_API_BASE_URL` in `.env.example` is public configuration only and must never contain credentials.

The initial operation is face detection and image-quality assessment (`face_quality` v1.0.0). The two images are assessed independently. The app does not compare images or verify identity. Browser checks are an early usability guard; the Worker/backend remains responsible for authoritative validation. Submit only images you are authorized to use. Until the Worker is deployed and OAuth/dispatch configuration is completed, live sign-in or job submission is unavailable.

## CI and Pages deployment

The Pages workflow checks types, lint, unit tests, the production build, artifact contents, dependency advisories, and a Chromium smoke test before it can publish anything. Deployment is restricted to tested pushes on `master` and runs only after the repository variable `PAGES_DEPLOY_ENABLED` is set to `true`; enable the repository's Pages source as **GitHub Actions** first. The optional `VITE_API_BASE_URL` repository variable is a public HTTPS API origin only, never a credential. With that variable unset, the public site clearly keeps authentication and job submission unavailable.

To roll back a bad static release, revert the faulty commit on `master` and let the same verify-then-deploy workflow publish the tested revert. Do not force-push or manually upload a build that did not pass CI. Setting `PAGES_DEPLOY_ENABLED` to anything other than `true` disables new deployments without changing the currently served Pages version.
