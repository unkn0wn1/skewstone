---
title: Review and publish
---

# Review and publish

There are no approvers. If you can see and edit a page, a menu or any other part of the site, you can draft it and publish it, and Publish is the last step. That is the same for a person in the builder, the AI assistant and an AI agent with a token: they all go through the same checks, as the person they act for, and never with more access than that person. Every publish is in the audit log with who did it and how.

Because nothing stops a publish except access, responsibility sits with the person. The AI is told, as a suggestion, to show a preview and get a yes before a big change, several pages or a delete. It is not enforced. You can narrow an agent's token with deny rules, and undo a change to the site in one step. A change to who can sign in, a role, the operator flag, an invite or an agent token is audited and is not undone.

Publishing writes static HTML into a new release and points the live site at that release. The previous release stays, so an admin can roll back.

If a publish is already running, the next one waits and the screen says it is queued. When that wait ends, the waiting publishes go live as one rebuild. The screen then says Live. An agent token is not refused for publishing several times in an hour. If one token publishes more than its hourly threshold, admins get one alert, with Revoke.

An admin can also rebuild the live site from **Settings, Releases**. **Settings, Who can publish** explains that anyone who can edit can publish. The first start after an upgrade queues that rebuild for every site that already has a live release. It re-renders every live page from the version that is already public and writes a new release. It does not publish drafts. Roll back undoes it. When the upgrade rebuild has finished, the releases list shows a new Live release and Recent activity shows `site.rebuilt`.

nginx serves the live release. Caddy or Cloudflare can sit in front for HTTPS. When Cloudflare is in front, publish purges by cache tag. There is no second cache between Cloudflare and nginx.

Nothing reaches the public site without that publish step. An agent's drafts stay drafts until it (or a person) publishes them.

A publisher can also set a time. On the page, Schedule uses the site time zone (Settings, General; UTC until an admin sets one). The page stays editable, and the draft at that time is what goes live. Cancel is on the same control. A late server still publishes when it catches up. An agent can set the same time.

Next: [Install anywhere](/guide/hosting).
