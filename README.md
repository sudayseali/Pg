# Payvora Admin Console

Operations dashboard for Payvora treasury governance, withdrawals, micro-task proof verification, offerwall partner splits, advertiser escrow administration, anti-fraud intelligence, and RBAC team management.

## Environment Variables

Copy `.env.example` to `.env` and configure the public Supabase credentials for your Payvora backend:

- `VITE_SUPABASE_URL` — Supabase project HTTPS URL (e.g. `https://<project-ref>.supabase.co`).
- `VITE_SUPABASE_ANON_KEY` — Public anon key. Never place `service_role` or backend secrets in the frontend.

Ensure your deployed admin origin is allowlisted in the Supabase Edge Function `ADMIN_ALLOWED_ORIGINS` secret so `admin_api` CORS validation permits requests.

## Commands

```bash
npm install
npm run dev
npm run lint
npm test
npm run build
```
