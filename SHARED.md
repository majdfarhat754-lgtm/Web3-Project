# Shared inventory

A Vite frontend can run on each laptop. All shared frontends must proxy requests to the same Django service. Running a separate SQLite server on each laptop keeps those inventories separate.

## Local development

Run `npm ci` and `npm run dev` in `frontend`. Open `http://localhost:5173`. Set `AUTODRIVE_API` in `frontend/.env.local` to the deployed HTTPS origin without a trailing slash, then restart Vite. For an isolated development copy, use `AUTODRIVE_API=http://127.0.0.1:8000` and run Django locally with its default settings.

Only the API origin belongs in frontend configuration. Keep all database credentials, Django secrets, and SMTP credentials on the backend.

## Server

Install `backend/requirements.txt` in a virtual environment. The Render blueprint uses `backend.production`, a server-generated Django secret, and Supabase's session pooler. Set the application role password as the secret `PGPASSWORD` on the service. The server verifies the pooler hostname against the public certificate from Supabase Database Settings.

The database owner manages migrations separately. Use the private `autodrive` schema with public access revoked. Give the application login schema usage, table read/write privileges and sequence usage in that schema. Run migrations with the schema owner before deploying changes. The service does not run migrations or seed data on startup.

The one-time import runs from the original laptop with `python backend/copy_inventory.py --import` using backend-only environment variables `PGHOST`, `PGUSER`, `PGPASSWORD` and `DJANGO_SECRET_KEY`. It reads SQLite in read-only mode and rejects an occupied destination. Run `python backend/copy_inventory.py --rehearse` for an in-memory check. Photos live in the same schema as the cars. Only attached photos are served. No sessions transfer.

Sign-up uses the existing verification service. Owner notifications require SMTP. With no SMTP on the web service, run the existing notification worker on a trusted host with shared database settings and SMTP configured. Check pending records before starting the worker to avoid sending old requests.

## Verify after deployment

Open the local frontend on two computers. Sign in separately. Add a listing on one computer, refresh the other and confirm its photo loads. Only the owner should have editing controls in My Cars.
