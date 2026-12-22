---
title: Donation forms
---

# Donation forms

A **Donation form** section shows a form you registered under **Forms and embeds**. Skewstone does not take the payment. The provider does.

Two Virtuous products look similar in conversation and are different embeds:

- **Virtuous CRM donation forms** load `virtuous.embed.min.js`. Register the CRM form id (`data-vform`).
- **Virtuous Raise forms** load `https://cdn.virtuousraise.org/embed/embed.js`. Register the Raise form id (`data-rd`, a UUID) and the organisation id (`data-organizationId`). A Raise form is a **donation** form unless you mark it as a **lead** form.

Pick the provider that matches the product. A CRM id will not load a Raise form, and a Raise UUID will not load a CRM form.

## Register a Raise form

1. In Virtuous Raise, publish the form as **Embed on my website**.
2. Copy the form id and organisation id from the snippet.
3. In Raise, open **Settings › Domain Settings** and add every domain that will show the form, including the live site. Raise refuses to draw the form on an unregistered domain.
4. In Skewstone, open **Forms and embeds**, choose **Virtuous Raise forms**, save the two ids, and set **Kind** to Donation or Lead. Donation is the default, so an existing Raise embed stays a donation form.
5. Place a donation form with a **Donation form** section. Place a lead form, such as a newsletter signup, with an **Embed** section.

A donation form keeps the donation box and the Give once / Monthly preview. A lead form is an ordinary embed: no donation preview and no donation-box chrome. Both load `https://cdn.virtuousraise.org/embed/embed.js` with `data-rd`, `data-organizationId` and `data-type=form`.

The published page loads the Raise script only where that form is used, and adds only the origins that form needs. Query parameters on the page address, such as `projectCode`, `amount` and `frequency`, stay on the static page. Raise reads them from the address. A site-specific label such as `animalName` is not a Raise parameter: put that wording on the page itself.

If the form is set in Raise to redirect after a gift, that redirect is Raise’s. Otherwise the form shows its own confirmation.

You can change Kind later on the Forms and embeds list, or with `update_embed`.

## Other ways to take a gift

YouTube, maps and sign-up forms are other embed providers. To take a gift with your own Stripe Payment Links, use a **Stripe donation** section. See [Take donations with Stripe Payment Links](/guide/stripe-donations).
