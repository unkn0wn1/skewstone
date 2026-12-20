---
title: Company sign-in
---

# Company sign-in

Operators can save one or more OpenID Connect providers in **Global, Sign-in**. An enabled provider shows a **Sign in with …** button on the login page and on the invite page. Password sign-in stays available unless you require company sign-in for an email domain.

Skewstone is the relying party. The provider vouches for who the person is. Skewstone still decides their role on each site. The provider never grants a role, a membership, or the operator flag.

## Before you start

Set `SITEBUILDER_ORIGIN` to the builder origin, with no path. Register this callback URL at the issuer:

`https://<builder>/api/v1/auth/oidc/callback`

`SITEBUILDER_SECRET_KEY` must be set, or a provider cannot be saved. A private issuer in development needs `SITEBUILDER_OIDC_ALLOW_PRIVATE=1`. That switch is refused in demo mode.

Each provider needs at least one allowed email domain. Sign-in requires a verified email in that list. After the first link, later visits use the provider subject, even if the email at the provider changes.

**Allow this provider to create accounts** is off by default. When it is on, a verified email in an allowed domain that is not already a person creates an account with no sites. They land on the no-sites screen until an operator or a site admin adds them.

## Google Workspace

1. In Google Cloud, create an OAuth client of type Web application.
2. Add the callback URL above as an authorised redirect URI.
3. In **Global, Sign-in**, add a provider:
   - Issuer: `https://accounts.google.com`
   - Client id and client secret from the Google client
   - Allowed domains: your Workspace domain, for example `example.org`
4. Leave **Trust email** off. Google sign-in requires the `hd` claim, which is only set for Workspace accounts.

A personal Google account that happens to use a work address is refused.

## Microsoft Entra

Use a single-tenant issuer. Multi-tenant issuers (`/common`, `/organizations`, `/consumers`) are refused.

1. Register an app in the Entra tenant. Add a client secret. Add the callback URL above as a Web redirect URI.
2. Under Token configuration, add the optional `email` claim.
3. In **Global, Sign-in**, add a provider:
   - Issuer: `https://login.microsoftonline.com/<tenant>/v2.0`  
     `<tenant>` is the tenant id or the tenant's domain. If you type the domain, Microsoft returns the tenant-id issuer, and Skewstone saves that.
   - Client id and client secret from the app
   - Allowed domains: the email domains this tenant may vouch for
4. Leave **Trust email** off when the optional `email` claim is present. Turn it on only for a single-tenant issuer that cannot send `email_verified`. It never accepts an email outside the allowed domains, and it never treats `email_verified: false` as verified.

The ID token's `tid` must match the tenant in the issuer.

## Keycloak

1. Create a confidential client in the realm. Enable Standard flow. Add the callback URL above as a valid redirect URI.
2. In **Global, Sign-in**, add a provider:
   - Issuer: `https://<keycloak>/realms/<realm>`
   - Client id and client secret from the client
   - Allowed domains: the email domains of people in that realm

## Okta and Auth0

Use that product's issuer URL, a confidential client, and the callback URL above.

- Okta: `https://<org>.okta.com`, or a custom authorization server such as `https://<org>.okta.com/oauth2/default`
- Auth0: `https://<tenant>.auth0.com/` (Auth0's issuer ends with a slash; Skewstone accepts it)

The same shape works for Authentik and other issuers that publish an OpenID Connect discovery document.

## Required company sign-in

An operator may list domains that must use company sign-in. A person in those domains cannot sign in with a password, cannot accept an invite with a password, and cannot use password reset. Reset still answers the same way whether or not the account exists, and sends nothing.

Operators keep a password path, so a provider outage cannot lock the install. Keep at least one operator password that someone still knows. Saving a required-domain list is refused if it would leave no operator able to sign in with a password.

The login page still shows the password form, because it does not know who is an operator. The server refuses a non-operator in a required domain and tells them to use company sign-in.

## Invites

When a provider is enabled, the invite page offers those buttons as well as the password form. If the invited email's domain requires company sign-in, the password form is hidden. The invite email then tells the person to open the same `/invite#token=…` link and choose the **Sign in with …** button for that provider, and does not ask them to choose a password. A site invite and a Global invite use that mail. A site with no mailer of its own still sends it through the install mailer.

Starting from the invite stores the invite on the sign-in. The company email must match the invited email. A different email is refused and is not linked to the invite.

An admin can still invite someone first. The first company sign-in with a matching verified email activates that invited account, with no password.

## AI connectors

ChatGPT, claude.ai and Grok sign in on this builder, then show the consent page. That page uses the same builder session as password sign-in, so company sign-in works there with no extra setup. See [Connect an AI by MCP](/guide/connect-ai).
