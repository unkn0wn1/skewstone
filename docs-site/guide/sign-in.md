---
title: Company sign-in
---

# Company sign-in

Operators can save an OpenID Connect provider in **Global, Sign-in**. An enabled provider shows a **Sign in with …** button on the login page. Password sign-in stays available. The callback only finishes in the browser that started sign-in.

The full operator guide, with Google Workspace, Microsoft Entra and Keycloak examples, ships in the next change. Register this callback URL at the issuer:

`https://<builder>/api/v1/auth/oidc/callback`

`SITEBUILDER_ORIGIN` must be the builder origin. A private issuer in development needs `SITEBUILDER_OIDC_ALLOW_PRIVATE=1`. That switch is refused in demo mode.
