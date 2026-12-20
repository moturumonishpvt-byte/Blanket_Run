# Blanket Run — AWS Backend (Python Lambda + API Gateway + DynamoDB)

This folder provides the AWS SAM template and Python Lambda handler matching the local development API in `server/index.mjs`.

## Local Development

The frontend defaults to `/api` (proxied to `http://localhost:8787` running `server/index.mjs`, which uses an atomic JSON store with full conflict detection).

```bash
npm run dev:full
```

## Deploying to AWS

```bash
cd backend
sam build
sam deploy --guided
```

Then set `VITE_API_BASE_URL` in your frontend `.env` to the `ApiEndpoint` output value.
