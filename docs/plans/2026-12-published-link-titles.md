# Plan: Published link titles

**Status:** done.
**Date:** 19 Dec 2026.
**Slug:** `published-link-titles`. **Size:** S. **Dev-server port if needed:** 3424.

## Problem

`loadSiteRenderContext` built each live page's title from `pages.title`. Every draft save writes the draft title onto that row, so a later publish of any other page could carry the unpublished title. The path was already the manifest path.

## Fix

The title comes from the version document the manifest points at. If that version is missing, or the id is the preview stand-in `ver_preview`, the title is the published path.

Checked and left as they are:

- The page's own title, description and social image come from the version being rendered.
- Menu, footer and button labels are the words stored on that link. The address of a page target comes from the manifest path.
- The sitemap reads version documents and skips noindex. It has no titles.
- There is no breadcrumb.
- A share link's banner still reads the pages row for the pinned page. That HTML is a preview, not a release.

## Test

Publish A linking to B. Edit B's title as a draft and do not publish it. Publish A again. The link label is B's published title, and the draft title is not in the release.
