# AutoDrive accounts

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
