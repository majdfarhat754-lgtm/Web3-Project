# AutoDrive accounts

Each localhost copy runs its own Django server and database. Sign-up uses the project's shared email sender. Rental and test drive notifications still use local SMTP.

## Run a collaborator's copy

From the repository root with the project dependencies installed, stop the old Django server and run

    git pull --ff-only origin main
    python backend/manage.py migrate
    python backend/manage.py runserver

In another terminal run `cd frontend` and `npm.cmd run dev`. Open the Vite URL, select Login, and sign up. Request a fresh code and check the recipient's inbox and spam folder. No Gmail setup is needed for sign-up. The Django server needs internet access. If the shared service is unavailable, sign-up reports an error without printing a fallback code.

## Shared sign-up sender (one-time setup by the project owner)

1. Sign in to the sender's Google account and create a private project at [Apps Script](https://script.google.com/home/projects/create). Replace the contents of Code.gs with [the project script](shared-email/Code.gs) and save.
2. No address list or script properties are required. The script generates the code and accepts a single recipient per request.
3. Choose **Deploy → New deployment → Web app**. Set **Execute as** to **Me** and **Who has access** to **Anyone** so localhost servers can make requests without a Google login. Authorize the mail permission and copy the deployed URL ending in `/exec`. If your Google administrator disables public web apps, this approach will not work on that account.
4. Set `DEPLOYMENT_ID` in `backend/backend/verification_deployment.py` to the public ID between `/s/` and `/exec` and commit that setting. Keep app passwords out of Git. Collaborators can then pull and restart Django normally.

The public endpoint sends only the fixed AutoDrive verification message. Anyone with its URL can request a code and consume the shared budget. Limits are one per minute and ten per UTC day per address, plus five per minute and fifty per UTC day across all recipients. Only the latest code works, for ten minutes and up to five guesses. People running their own Django copy control their own database and can modify local account rules.

The remaining local verification options apply when the deployment ID is blank.

## Receive real emails on Windows

Start from the repository root with the project's Python dependencies installed. Stop any existing Django server on port 8000 with Ctrl+C. Run these commands in PowerShell.

    python backend/manage.py migrate
    .\Start-Gmail.ps1

Enter your own Gmail address and a [Google app password](https://myaccount.google.com/apppasswords) for the sender account. Google requires two-step verification for app passwords. Keep the window open after Gmail connects. The script starts Django itself. Never share app passwords or commit them.

In another terminal run `cd frontend` and `npm.cmd run dev`. Open the Vite URL and request a fresh code. Check the recipient's Spam folder if needed. A code generated before the restart will not be sent retroactively.

## Test locally without email

Apply the database migrations from WEB3 before starting the updated app.

    python backend/manage.py migrate

Start Django and Vite in separate PowerShell terminals from WEB3.

    python backend/manage.py runserver

    cd frontend
    npm.cmd run dev

Open /login on the Vite URL. With the default development mailer, read the six-digit code in the Django terminal. Run Django in a visible terminal for this mode. Codes expire after ten minutes. Resend is available after one minute.

## Send real verification emails

Set these environment variables in the Django terminal before starting the server. Use your provider's STARTTLS settings and an authorized sender. Keep credentials out of Git.

- SMTP_HOST
- SMTP_PORT (defaults to 587)
- SMTP_USER
- SMTP_PASSWORD
- SMTP_FROM

Restart Django after changing settings. For deployment, route /api/ to Django on the site's origin, serve /media/ from uploaded media storage and /login and /my-cars through the React app. Configure HTTPS, secure cookies, a private Django secret, allowed hosts and DEBUG=False. Use a shared Django cache for rate limits across workers. The development proxy presents a single client address to Django.

Accounts use the normalized email as the Django username. Rentals and test drive requests require sign-in.

## Owner notifications

With SMTP configured, Django emails the owner after saving a test drive request or a rental and its receipt. Failed messages stay queued. To retry them, run the following in a dedicated PowerShell window from WEB3.

    .\Start-Gmail.ps1 -NotificationsOnly

Enter the sender Gmail address and app password in the local prompts. Keep the window open. The worker checks every five seconds and retries failed sends after five minutes until the requested test drive time or through the rental return date (UTC). It skips missing or placeholder addresses. The sender credentials live only in the process environment.
