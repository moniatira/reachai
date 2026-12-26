# ReachAI

Self-serve AI front desk for appointment-based businesses. **Free during early access.**

ReachAI answers website visitors 24/7 in web chat and books real appointments into Google Calendar, Outlook, or Calendly. Voice is in testing and is not available on new accounts yet.

Live site: [https://reachaiapp.com](https://reachaiapp.com)

## What's in this repo

```
index.html                         Landing page
demo.html                          Live interactive salon widget + setup preview
pricing.html                       Free early access
integrations.html                  Calendar integrations
guides.html                        SEO guide hub
ai-appointment-booking-chat.html   AI booking chat guide
google-calendar-ai-booking.html    Google Calendar booking guide
squarespace-ai-booking.html        Squarespace embed guide
wix-ai-booking.html                Wix embed guide
shopify-ai-booking.html            Shopify conversational booking guide
get-started.html                   Setup wizard
provider.html                      Provider dashboard
privacy.html                       Privacy policy
terms.html                         Terms of service
404.html                           Not-found page
og-image.png                       Social preview image (1200×630)
styles.css                         Shared design system
wizard.js                          Onboarding wizard
```

## Brand

- Name: **ReachAI**
- Tagline: **Your business, always answered.**
- Primary color: teal `#175A74`
- Domain: `reachaiapp.com`

## Local preview

This is a static GitHub Pages site. From the repo root:

```bash
python3 -m http.server 8080
```

Then open `http://127.0.0.1:8080/`.

The live booking widget on the homepage and demo page loads from `https://reachai-api.onrender.com/v1/widget/demo-salon.js`.

## GitHub Pages

1. Serve from the `main` branch / repo root.
2. Custom domain is set in `CNAME` (`reachaiapp.com`).
3. `404.html` is used automatically by GitHub Pages for missing paths.

## Early access

ReachAI is free while we validate demand with real businesses. No credit card is required. Early users will get advance notice before any paid plans are introduced.

© ReachAI 2026
